const moment = require('moment');
const { P_AND_L_CATEGORY_IDS } = require('../profitLoss/profitLoss.calc');
const { roundMoney, roundAll, DEFAULT_PRECISION } = require('../../utils/money');
const { CASH_ROLES, LINES, GROUPS, categoryOf, idOf, resolveMappings, mappingAccount } = require('./cashFlow.mapping');
const { isHeadAccount } = require('../account/account.hierarchy');

// Symbol keys preserve pre-rounding amounts for comparisons and do not enter JSON responses.
const RAW = Symbol('raw cash flow amounts');
const net = (line) => Number(line.debit || 0) - Number(line.credit || 0);
const sum = (rows, getter = net) => rows.reduce((total, row) => total + getter(row), 0);
const openingLine = (line) => line.isOpeningBalance || line.transactionType === 'OPENING_BALANCE';
const isOpening = (journal) => journal.transactionType === 'OPENING_BALANCE' || journal.transactionDetail.some(openingLine);
const isEffective = (journal) =>
  !journal.deleted &&
  journal.status !== 'DRAFT' &&
  !(journal.status === 'VOID' && !journal.reversedBy) &&
  !journal.cancelledPair;
const indirectDefinitions = [
  ['depreciation', 'Penyusutan aset tetap'],
  ['amortization', 'Amortisasi'],
  ['disposalLoss', 'Rugi / (Laba) Pelepasan Aset'],
  ['nonCash', 'Penyesuaian lainnya'],
  ['receivable', '(Kenaikan) / Penurunan Piutang'],
  ['inventory', '(Kenaikan) / Penurunan Persediaan'],
  ['otherCurrentAsset', '(Kenaikan) / Penurunan Aset Lancar Lainnya'],
  ['payable', 'Kenaikan / (Penurunan) Hutang Usaha'],
  ['accruedExpenses', 'Perubahan biaya yang masih harus dibayar'],
  ['tenantDeposits', 'Perubahan deposit tenant'],
  ['otherCurrentLiability', 'Kenaikan / (Penurunan) Kewajiban Operasi Lainnya'],
  ['otherChanges', 'Perubahan akun lainnya'],
  ['midtrans', 'Perubahan saldo Midtrans yang belum cair'],
  ['reclassification', 'Reklasifikasi sesuai pemetaan akun'],
  ['nonCashCorrection', 'Koreksi aset dan pendanaan nonkas'],
  ['assetPayable', 'Pembayaran aset melalui hutang usaha'],
  ['taxAccrual', 'Penyesuaian Akrual Pajak Penghasilan'],
  ['incomeTaxPaid', 'Pembayaran pajak penghasilan'],
  ['interestPaid', 'Pembayaran bunga'],
];
const workingCapitalKey = (category) =>
  ({
    AR: 'receivable',
    PSD: 'inventory',
    ALL: 'otherCurrentAsset',
    AP: 'payable',
    KLL: 'otherCurrentLiability',
  }[category]);

/**
 * Build a statement from posted journals, using their individual debit/credit legs (never a journal's net cash alone).
 * Source-purpose allocations replace the classification of AP/AR legs, but never create additional cash.
 * @param {Object} params plain accounts, openingById, journals with populated transactionDetail and mapping overrides
 * @returns {Object} report with the same rows and trace information used by all exports
 */
const buildJournalCashFlow = ({
  accounts,
  openingById = new Map(),
  journals = [],
  mappings = [],
  method = 'direct',
  showZero = true,
  detail = 'summary',
  includeTransactions = detail === 'detailed',
  precision = DEFAULT_PRECISION,
  incomeTaxAccountNumbers,
  ledgerPeriodById,
}) => {
  const round = (value) => roundMoney(value, precision);
  const accountOf = new Map(accounts.map((account) => [idOf(account), account]));
  const mappingOf = resolveMappings(accounts, mappings, incomeTaxAccountNumbers);
  const cashIds = new Set(
    [...mappingOf.values()]
      .filter((entry) => CASH_ROLES.includes(entry.role) && !isHeadAccount(accountOf.get(entry.account)))
      .map((entry) => entry.account)
  );
  // Transit participates in internal transfer matching, but is excluded from available cash.
  const transitIds = new Set(
    [...mappingOf.values()]
      .filter((m) => m.role === 'transit' && !isHeadAccount(accountOf.get(m.account)))
      .map((m) => m.account)
  );
  const internalIds = new Set([...cashIds, ...transitIds]);
  const overrides = new Map(mappings.map((m) => [idOf(m.account), m]));
  const newLine = (line) => ({ ...line, amount: 0, transactions: [], accountAmounts: new Map(), transactionCount: 0 });
  const rows = new Map(LINES.map((line) => [line.key, newLine(line)]));
  const groups = new Map(GROUPS.map((group) => [group.key, newLine({ ...group, grouped: true })]));
  const indirect = new Map(indirectDefinitions.map(([key, label]) => [key, newLine({ key, label })]));
  const profitLine = newLine({ key: 'profitBeforeTax', label: 'Laba (rugi) sebelum pajak' });
  const nonCashTransactions = [];
  const gross = new Map([...cashIds].map((id) => [id, { cashIn: 0, cashOut: 0 }]));
  const balances = new Map(accounts.map((a) => [idOf(a), net(openingById.get(idOf(a)) || {})]));
  let receipts = 0;
  let payments = 0;
  let cashJournalCount = 0;
  let transitChange = 0;
  const transitTransactions = [];
  const warnings = [];
  let netProfit = 0;
  let profitBeforeTax = 0;
  let exchangeEffect = 0;
  const exchangeTransactions = [];

  const cashInitial = new Map([...cashIds].map((id) => [id, net(openingById.get(id) || {})]));
  const cashOpening = new Map(cashInitial);
  const cashMovement = new Map([...cashIds].map((id) => [id, 0]));
  const info = new Map(accounts.map((account) => [idOf(account), mappingAccount(account)]));
  const accountInfo = (id) => info.get(id) || { id };
  const midtrans = accounts.find((account) => account.accountNumber === '1-10005');
  const trace = (journal, amount, extra = {}) => ({
    journalId: idOf(journal),
    transactionNumber: journal.transactionNumber,
    referenceNumber: journal.referenceNumber || null,
    transactionDate: journal.transactionDate,
    description: journal.notes || '',
    sourceType: journal.sourceType || null,
    sourceId: idOf(journal.sourceId),
    documents: journal.documents || [],
    party: journal.party || null,
    cashAccounts: [
      ...new Set(journal.transactionDetail.map((line) => idOf(line.account)).filter((id) => cashIds.has(id))),
    ].map(accountInfo),
    amount,
    ...extra,
  });
  const record = (row, journal, amount, extra) => {
    if (!amount) return;
    // eslint-disable-next-line no-param-reassign
    row.amount += amount;
    // One journal can allocate several invoice items to the same line.
    if (row.lastJournal !== journal) {
      // eslint-disable-next-line no-param-reassign
      row.transactionCount += 1;
      // eslint-disable-next-line no-param-reassign
      row.lastJournal = journal;
    }
    if (detail === 'detailed' && extra?.account) {
      const { id } = extra.account;
      row.accountAmounts.set(id, (row.accountAmounts.get(id) || 0) + amount);
    }
    if (includeTransactions && !row.grouped) row.transactions.push(trace(journal, amount, extra));
  };
  const add = (row, journal, amount, extra) => {
    record(row, journal, amount, extra);
    if (row.group) record(groups.get(row.group), journal, amount, extra);
  };
  const classification = (line, direction) => {
    const mapping = mappingOf.get(idOf(line.account));
    return (
      mapping?.[direction === 'in' ? 'inflow' : 'outflow'] || (direction === 'in' ? 'reviewReceipts' : 'reviewPayments')
    );
  };
  const effectiveJournals = journals.filter(isEffective);

  effectiveJournals.forEach((journal) => {
    const all = journal.transactionDetail.filter((line) => !line.deleted);
    if (!ledgerPeriodById)
      all.forEach((line) => {
        const id = idOf(line.account);
        balances.set(id, (balances.get(id) || 0) + net(line));
      });
    const cash = all.filter((line) => cashIds.has(idOf(line.account)));
    cash.forEach((line) => cashMovement.set(idOf(line.account), cashMovement.get(idOf(line.account)) + net(line)));
    if (isOpening(journal)) {
      cash.forEach((line) => cashOpening.set(idOf(line.account), cashOpening.get(idOf(line.account)) + net(line)));
      cash.forEach((line) => cashMovement.set(idOf(line.account), cashMovement.get(idOf(line.account)) - net(line)));
      return;
    }
    if (journal.transactionType === 'CLOSING') {
      if (sum(cash)) warnings.push({ code: 'CASH_IN_CLOSING', journalId: idOf(journal) });
      return;
    }
    const lines = all.filter((line) => !openingLine(line) && line.transactionType !== 'CLOSING');
    lines
      .filter((line) => !accountOf.has(idOf(line.account)))
      .forEach((line) =>
        warnings.push({
          code: 'UNKNOWN_ACCOUNT',
          journalId: idOf(journal),
          accountId: idOf(line.account),
        })
      );
    if (Math.abs(sum(lines)) > 0.0000001)
      warnings.push({ code: 'UNBALANCED_JOURNAL', journalId: idOf(journal), amount: round(sum(lines)) });
    cash.forEach((line) => {
      const value = gross.get(idOf(line.account));
      value.cashIn += Number(line.debit || 0);
      value.cashOut -= Number(line.credit || 0);
    });
    const internal = lines.filter((line) => internalIds.has(idOf(line.account)));
    const transit = -sum(internal.filter((line) => transitIds.has(idOf(line.account))));
    transitChange += transit;
    if (includeTransactions && transit) transitTransactions.push(trace(journal, transit));
    const other = lines.filter((line) => !internalIds.has(idOf(line.account)));
    const pAndL = other.filter((line) => P_AND_L_CATEGORY_IDS.includes(categoryOf(accountOf.get(idOf(line.account)) || {})));
    const profit = -sum(pAndL);
    const taxExpense = sum(pAndL.filter((line) => mappingOf.get(idOf(line.account))?.indirect === 'incomeTaxExpense'));
    netProfit += profit;
    profitBeforeTax += profit + taxExpense;
    if (method === 'indirect')
      pAndL
        .filter((line) => mappingOf.get(idOf(line.account))?.indirect !== 'incomeTaxExpense')
        .forEach((line) => add(profitLine, journal, -net(line), { account: accountInfo(idOf(line.account)) }));

    if (cash.length && other.length && other.every((line) => mappingOf.get(idOf(line.account))?.indirect === 'exchange')) {
      const effect = -sum(other);
      exchangeEffect += effect;
      if (effect && includeTransactions) exchangeTransactions.push(trace(journal, effect));
      // Remove the FX profit from operating, independently of whether cash was revalued in this journal.
      add(indirect.get('nonCash'), journal, -profit - taxExpense);
      return;
    }
    const activity = { investing: 0, financing: 0, incomeTaxPaid: 0, interestPaid: 0 };
    const allocate = (key, amount, extra) => {
      const row = rows.get(key);
      if (row.section !== 'operating') activity[row.section] += amount;
      if (key === 'incomeTaxPaid' || key === 'interestPaid') activity[key] += amount;
      add(row, journal, amount, extra);
      if (key === 'incomeTaxPaid' || key === 'interestPaid') add(indirect.get(key), journal, amount, extra);
    };
    // A later-dated reversal corrects the original classification, including multi-line disposals and net settlements.
    const reversal = journal.status === 'REVERSAL';
    const originalSides = (list) =>
      reversal ? list.map((line) => ({ ...line, debit: line.credit, credit: line.debit })) : list;
    const directSign = reversal ? -1 : 1;
    const cashIn = sum(originalSides(internal), (line) => Number(line.debit || 0));
    const cashOut = sum(originalSides(internal), (line) => Number(line.credit || 0));
    const credits = originalSides(other).filter((line) => net(line) < 0);
    const debits = originalSides(other).filter((line) => net(line) > 0);
    const nonCashIn = -sum(credits);
    const nonCashOut = sum(debits);
    // Only explicitly identified fees may gross up a net receipt (e.g. bank 97 + fee 3 / clearing 100).
    const fees = debits.filter((line) => classification(line, 'out') === 'bankFees');
    const withheldFees = Math.min(sum(fees), Math.max(0, nonCashIn - cashIn), cashIn > 0 ? Infinity : 0);
    const amounts = { in: Math.min(cashIn + withheldFees, nonCashIn), out: Math.min(cashOut + withheldFees, nonCashOut) };
    if (amounts.in || amounts.out) cashJournalCount += 1;
    receipts += reversal ? amounts.out : amounts.in;
    payments += reversal ? amounts.in : amounts.out;
    const disposal =
      journal.sourceType === 'ASSET_DISPOSAL' ||
      credits.some((line) => categoryOf(accountOf.get(idOf(line.account)) || {}) === 'AT');
    if (!internal.length) {
      const relevant = other.filter(
        (line) =>
          ['AT', 'ALN', 'KJP', 'EKU'].includes(categoryOf(accountOf.get(idOf(line.account)) || {})) ||
          accountOf.get(idOf(line.account))?.accountNumber === '2-60002'
      );
      const debit = sum(relevant, (line) => Number(line.debit || 0));
      const credit = sum(relevant, (line) => Number(line.credit || 0));
      if (debit || credit)
        nonCashTransactions.push(
          trace(journal, round(Math.max(debit, credit)), {
            accounts: [...new Set(other.map((line) => idOf(line.account)))].map(accountInfo),
          })
        );
    }
    ['in', 'out'].forEach((direction) => {
      const amount = amounts[direction];
      if (!amount) return;
      const sign = direction === 'in' ? 1 : -1;
      if (disposal && direction === 'in') {
        const asset = credits.find((line) => categoryOf(accountOf.get(idOf(line.account)) || {}) === 'AT') || credits[0];
        allocate(overrides.get(idOf(asset.account))?.inflow || 'assetDisposal', directSign * amount, {
          account: accountInfo(idOf(asset.account)),
          allocation: 'disposalProceeds',
        });
        return;
      }
      let counterparts = direction === 'in' ? credits : debits;
      if (direction === 'out' && !cashOut && withheldFees) counterparts = fees;
      const purposes = counterparts.flatMap((line) => {
        const manual = overrides.get(idOf(line.account))?.[direction === 'in' ? 'inflow' : 'outflow'];
        const allocations = manual
          ? []
          : (journal.purposes || []).filter((purpose) => idOf(purpose.counterpart) === idOf(line.account));
        const weight = sum(allocations, (purpose) => purpose.amount);
        return weight > 0
          ? allocations.map((purpose) => ({
              ...purpose,
              weight: (Math.abs(net(line)) * purpose.amount) / weight,
            }))
          : [{ account: line.account, weight: Math.abs(net(line)) }];
      });
      const weight = sum(purposes, (purpose) => purpose.weight);
      purposes.forEach((purpose) => {
        const key = classification(purpose, direction);
        allocate(key, (directSign * sign * amount * purpose.weight) / weight, {
          account: accountInfo(idOf(purpose.account)),
          document: purpose.document || null,
          allocation: purposes.length > 1 ? 'proportional' : 'exact',
        });
      });
    });

    // Indirect method: identity of the journal's P&L and balance-sheet legs, with actual investing/financing removed.
    // The adjustment is derived from non-operating postings, NOT a plug to force agreement with the cash ledger.
    let nonOperatingNet = 0;
    let taxPayableNet = 0;
    let depreciation = 0;
    const workingCapital = [];
    other
      .filter((line) => !pAndL.includes(line))
      .forEach((line) => {
        const mapping = mappingOf.get(idOf(line.account));
        const category = categoryOf(accountOf.get(idOf(line.account)) || {});
        let key = workingCapitalKey(category);
        if (mapping?.role === 'clearing')
          key = accountOf.get(idOf(line.account))?.accountNumber === '1-10005' ? 'midtrans' : 'receivable';
        else if (['depositReceipts', 'fitOutDeposits', 'overpayment'].includes(mapping?.inflow)) key = 'tenantDeposits';
        else if (category === 'KLL' && ['electricityPayments', 'waterPayments', 'salary'].includes(mapping?.outflow))
          key = 'accruedExpenses';
        else if (category === 'KLL' && ['acquisitionReceipts', 'loanReceipts'].includes(mapping?.inflow)) key = undefined;
        else if (!key && !['AT', 'ALN', 'KJP', 'EKU', 'DA'].includes(category)) key = 'otherChanges';
        if (mapping?.indirect === 'incomeTaxPayable') taxPayableNet += net(line);
        else if (key) {
          workingCapital.push({ key, line, amount: -net(line) });
        } else nonOperatingNet += net(line);
      });
    // Use the expense once; fall back to DA movement for older generic depreciation accounts.
    const deprExpense = sum(pAndL.filter((line) => mappingOf.get(idOf(line.account))?.indirect === 'depreciation'));
    const amortExpense = sum(pAndL.filter((line) => mappingOf.get(idOf(line.account))?.indirect === 'amortization'));
    depreciation = deprExpense + amortExpense;
    if (!depreciation && !disposal && pAndL.length)
      depreciation = -sum(other.filter((line) => categoryOf(accountOf.get(idOf(line.account)) || {}) === 'DA'));
    const adjustExpense = (key, amount) => {
      const expenses = pAndL.filter((line) => mappingOf.get(idOf(line.account))?.indirect === key);
      if (expenses.length)
        expenses.forEach((line) => add(indirect.get(key), journal, net(line), { account: accountInfo(idOf(line.account)) }));
      else add(indirect.get(key), journal, amount);
    };
    adjustExpense('depreciation', depreciation - amortExpense);
    adjustExpense('amortization', amortExpense);
    const { incomeTaxPaid: taxPaid, interestPaid, investing, financing } = activity;

    add(indirect.get('nonCash'), journal, -interestPaid);

    const taxAccrual = -taxExpense - taxPayableNet - taxPaid;
    add(indirect.get('taxAccrual'), journal, taxAccrual);
    const explicitNonCash = sum(pAndL.filter((line) => mappingOf.get(idOf(line.account))?.indirect === 'nonCash'));
    let adjustment = -nonOperatingNet - investing - financing - depreciation - explicitNonCash;
    // Strip non-operating/noncash changes from working capital (asset AP, write-offs, reclassifications).
    // Allocate only against matching-sign working-capital legs; leave any remaining noncash adjustment visible.
    const candidates = workingCapital.filter((entry) => entry.amount * adjustment < 0);
    const available = sum(candidates, (entry) => Math.abs(entry.amount));
    const excluded = Math.min(Math.abs(adjustment), available);
    workingCapital.forEach((entry) => {
      const excludedAmount =
        available && candidates.includes(entry)
          ? (Math.sign(entry.amount) * excluded * Math.abs(entry.amount)) / available
          : 0;
      const extra = { account: accountInfo(idOf(entry.line.account)) };
      if (entry.key === 'payable' && excludedAmount) {
        add(indirect.get(entry.key), journal, entry.amount, extra);
        add(indirect.get(internal.length ? 'assetPayable' : 'nonCashCorrection'), journal, -excludedAmount, extra);
      } else add(indirect.get(entry.key), journal, entry.amount - excludedAmount, extra);
    });
    adjustment -= Math.sign(adjustment) * excluded;
    add(indirect.get('nonCash'), journal, explicitNonCash);
    const correction = internal.length ? 'reclassification' : 'nonCashCorrection';
    add(indirect.get(disposal ? 'disposalLoss' : correction), journal, adjustment);
  });

  const finishLine = (row) => ({
    key: row.key,
    label: row.label,
    ...(row.direction ? { direction: row.direction } : {}),
    [RAW]: row.amount,
    amount: round(row.amount),
    transactionCount: row.transactionCount,
    ...(row.group ? { group: row.group } : {}),
    ...(detail === 'detailed'
      ? {
          accounts: [...row.accountAmounts].map(([id, amount]) => ({
            ...accountInfo(id),
            [RAW]: amount,
            amount: round(amount),
          })),
        }
      : {}),
    ...(includeTransactions && !row.grouped
      ? { transactions: row.transactions.map((entry) => ({ ...entry, [RAW]: entry.amount, amount: round(entry.amount) })) }
      : {}),
  });
  const finishSection = (lineList, initial = 0) => {
    const visible = (line) =>
      showZero ||
      round(line.amount) !== 0 ||
      (detail === 'detailed' && [...line.accountAmounts.values()].some((value) => round(value) !== 0)) ||
      (includeTransactions && line.transactionCount);
    const selected = lineList.filter(visible);
    const grouped = lineList[0]?.group
      ? [...groups.values()].filter((group) => group.section === lineList[0].section && visible(group))
      : [];
    return {
      lines: selected.map(finishLine),
      ...(lineList[0]?.group ? { groups: grouped.map(finishLine) } : {}),
      total: round(initial + sum(lineList, (line) => line.amount)),
    };
  };
  const directSection = (section) => [...rows.values()].filter((row) => row.section === section);
  const operatingRaw = method === 'direct' ? directSection('operating') : [...indirect.values()];
  const operatingInitial = method === 'direct' ? 0 : profitBeforeTax;
  const totals = (section) => sum(directSection(section), (line) => line.amount);
  const operatingTotal = operatingInitial + sum(operatingRaw, (line) => line.amount);
  const directOperating = totals('operating');
  const indirectOperating = profitBeforeTax + sum([...indirect.values()], (line) => line.amount);
  const otherFlows = totals('investing') + totals('financing') + transitChange;
  const netChange = operatingTotal + otherFlows;
  const opening = sum([...cashOpening.values()], (value) => value);
  // The service supplies an independent detail-ledger aggregation, so missing headers/date mismatches remain visible.
  if (ledgerPeriodById)
    cashIds.forEach((id) =>
      cashMovement.set(id, net(ledgerPeriodById.get(id) || {}) - (cashOpening.get(id) - cashInitial.get(id)))
    );
  const ledgerMovement = sum([...cashMovement.values()], (value) => value);
  const cashAccounts = [...cashIds].map((id) => ({
    ...accountInfo(id),
    role: mappingOf.get(id).role,
    ...roundAll(gross.get(id), precision),
    opening: round(cashOpening.get(id)),
    movement: round(cashMovement.get(id)),
    closing: round(cashOpening.get(id) + cashMovement.get(id)),
  }));
  if (ledgerPeriodById) ledgerPeriodById.forEach((value, id) => balances.set(id, (balances.get(id) || 0) + net(value)));
  const bankAccounts = accounts.filter((a) => categoryOf(a) === 'KB' && !isHeadAccount(a));
  const bankBalance = sum(bankAccounts, (a) => balances.get(idOf(a)));
  const excluded = bankAccounts.filter((a) => !cashIds.has(idOf(a)));
  const midtransAdjustment = -sum(
    excluded.filter((a) => a.accountNumber === '1-10005'),
    (a) => balances.get(idOf(a))
  );
  const transitAdjustment = -sum(
    excluded.filter((a) => transitIds.has(idOf(a))),
    (a) => balances.get(idOf(a))
  );
  const ledgerClosing = opening + ledgerMovement;
  const directClosing = opening + directOperating + otherFlows + exchangeEffect;
  const indirectClosing = opening + indirectOperating + otherFlows + exchangeEffect;
  const closing = opening + netChange + exchangeEffect;
  const reconciliation = roundAll(
    {
      bankBalance,
      midtransAdjustment,
      transitAdjustment,
      otherAdjustment: ledgerClosing - bankBalance - midtransAdjustment - transitAdjustment,
      ledgerClosing,
      directClosing,
      indirectClosing,
      directDifference: ledgerClosing - directClosing,
      indirectDifference: ledgerClosing - indirectClosing,
      directOperating,
      indirectOperating,
      operatingDifference: directOperating - indirectOperating,
      reviewReceipts: rows.get('reviewReceipts').amount,
      reviewPayments: rows.get('reviewPayments').amount,
    },
    precision
  );
  reconciliation.matched =
    !reconciliation.directDifference && !reconciliation.indirectDifference && !reconciliation.operatingDifference;
  const beforeWorkingCapital =
    profitBeforeTax + sum(['depreciation', 'amortization', 'disposalLoss', 'nonCash'], (key) => indirect.get(key).amount);
  const generated = indirectOperating - indirect.get('incomeTaxPaid').amount - indirect.get('interestPaid').amount;
  const roundedEntries = (entries) =>
    entries.map((entry) => ({ ...entry, [RAW]: entry.amount, amount: round(entry.amount) }));
  const profitRow = finishLine(profitLine);
  return {
    [RAW]: {
      opening,
      netChange,
      closing,
      exchangeEffect,
      transitChange,
      profitBeforeTax,
      beforeWorkingCapital,
      generated,
      operating: operatingTotal,
      investing: totals('investing'),
      financing: totals('financing'),
    },
    includeTransactions,
    summary: {
      ...roundAll({ opening, cashIn: receipts, cashOut: payments, closing, change: closing - opening }, precision),
      cashJournalCount,
    },
    cashAccountTotals: roundAll(
      {
        opening,
        cashIn: sum([...gross.values()], (v) => v.cashIn),
        cashOut: sum([...gross.values()], (v) => v.cashOut),
        closing: ledgerClosing,
      },
      precision
    ),
    reconciliation,
    nonCashTransactions,
    transitChange: round(transitChange),
    ...(includeTransactions ? { transitTransactions: roundedEntries(transitTransactions) } : {}),
    method,
    detail,
    showZero,
    precision,
    cashPolicy: {
      midtrans: cashIds.has(idOf(midtrans)) ? 'providerReceipt' : 'bankSettlement',
      transit: 'separateFromAvailableCash',
      interest: 'operatingUnlessMappedOtherwise',
    },
    operating: {
      ...finishSection(operatingRaw, operatingInitial),
      ...(method === 'indirect'
        ? {
            netProfit: round(netProfit),
            profitBeforeTax: round(profitBeforeTax),
            beforeWorkingCapital: round(beforeWorkingCapital),
            generated: round(generated),
            ...(profitRow.accounts ? { profitAccounts: profitRow.accounts } : {}),
            ...(includeTransactions ? { profitTransactions: profitRow.transactions } : {}),
          }
        : {}),
    },
    investing: finishSection(directSection('investing')),
    financing: finishSection(directSection('financing')),
    opening: round(opening),
    netChange: round(netChange),
    exchangeEffect: round(exchangeEffect),
    ...(includeTransactions ? { exchangeTransactions: roundedEntries(exchangeTransactions) } : {}),
    closing: round(opening + netChange + exchangeEffect),
    ledgerClosing: round(opening + ledgerMovement),
    difference: round(ledgerMovement - netChange - exchangeEffect),
    cashAccounts,
    warnings,
  };
};

/** Calendar columns, clipping the first/last month or year to the actual selected range. */
const buildPeriodColumns = (params, startDate, endDate, unit = 'month') => {
  const format = unit === 'month' ? 'YYYY-MM' : 'YYYY';
  const byPeriod = new Map();
  params.journals.forEach((journal) => {
    const key = moment(journal.transactionDate).format(format);
    if (!byPeriod.has(key)) byPeriod.set(key, []);
    byPeriod.get(key).push(journal);
  });
  const columns = [];
  let start = moment(startDate).startOf('day');
  const end = moment(endDate).endOf('day');
  const openingById = new Map([...(params.openingById || [])].map(([id, value]) => [id, { ...value }]));
  while (start.isSameOrBefore(end)) {
    const from = start.clone();
    const stop = moment.min(start.clone().endOf(unit), end);
    const journals = (byPeriod.get(start.format(format)) || []).filter((journal) =>
      moment(journal.transactionDate).isBetween(from, stop, undefined, '[]')
    );
    const columnLedger = params.ledgerColumns ? params.ledgerColumns.get(start.format(format)) || new Map() : undefined;
    const report = buildJournalCashFlow({ ...params, openingById, journals, ledgerPeriodById: columnLedger });
    columns.push({
      key: start.format(format),
      label:
        unit === 'month'
          ? start.toDate().toLocaleDateString('id-ID', { month: 'short', year: 'numeric' })
          : start.format('YYYY'),
      startDate: start.format('YYYY-MM-DD'),
      endDate: stop.format('YYYY-MM-DD'),
      ...report,
      summary: { ...report.summary, openingAsOf: from.clone().subtract(1, 'day').format('YYYY-MM-DD') },
    });
    if (columnLedger) {
      columnLedger.forEach((totals, id) => {
        const value = openingById.get(id) || { debit: 0, credit: 0 };
        openingById.set(id, { debit: value.debit + totals.debit, credit: value.credit + totals.credit });
      });
    } else
      journals.filter(isEffective).forEach((journal) =>
        journal.transactionDetail
          .filter((line) => !line.deleted)
          .forEach((line) => {
            const id = idOf(line.account);
            const value = openingById.get(id) || { debit: 0, credit: 0 };
            openingById.set(id, {
              debit: value.debit + Number(line.debit || 0),
              credit: value.credit + Number(line.credit || 0),
            });
          })
      );
    start = stop.clone().add(1, 'day').startOf('day');
  }
  return columns;
};

module.exports = {
  RAW,
  buildJournalCashFlow,
  buildPeriodColumns,
  buildMonthlyCashFlow: buildPeriodColumns,
  indirectDefinitions,
};
