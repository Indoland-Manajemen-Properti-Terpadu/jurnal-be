const { roundMoney } = require('../../utils/money');
const { buildProfitLoss, P_AND_L_CATEGORY_IDS } = require('../profitLoss/profitLoss.calc');
const { fundPeriod } = require('../profitLoss/profitLoss.funds');
const { buildEquityChange } = require('./equityChange.calc');

const net = (v) => (v?.credit || 0) - (v?.debit || 0);
const sum = (values) => values.reduce((a, b) => a + b, 0);
const blank = () => [0, 0, 0, 0, 0];
const add = (a, b) => a.map((v, i) => v + b[i]);
const combine = (rows) => rows.reduce(add, blank());

// Opening equity, paid-in capital, reserves, retained earnings and other equity.
const component = (account, mappings) => {
  const id = String(account._id);
  if (mappings.opening_balance_equity ? id === mappings.opening_balance_equity : account.accountNumber === '3-10000')
    return 0;
  if (mappings.retained_earnings ? id === mappings.retained_earnings : account.accountNumber === '3-10002') return 3;
  if (account.accountNumber === '3-10001') return 2;
  if (account.accountNumber === '3-10003') return 1;
  return 4;
};

const reason = (line, group, index) => {
  if (line.opening) return 'initial';
  if (group.internal && group.reserve) return group.reserve > 0 ? 'allocation' : 'release';
  if (group.internal && group.initial) return 'reclass';
  if (group.internal) return 'transfer';
  if (index === 0) return 'initial';
  if (line.equityMovement === 'capital_contribution') return 'deposit';
  if (line.equityMovement === 'owner_distribution') return 'withdrawal';
  return 'unclassified';
};

/** Classify direct equity entries before netting. Internal transfers retain both legs. */
const buildStatement = ({
  accounts,
  mappings,
  openingById,
  periodById,
  entries,
  closingById,
  priorFunds,
  initialResult = 0,
  precision,
  nonprofit,
  lang,
  startDate,
  endDate,
  sheet,
}) => {
  const money = (n) => roundMoney(n, precision);
  const en = lang === 'en';
  const tr = (id, eng) => (en ? eng : id);
  const legacy = buildEquityChange({ accounts, openingById, periodById, precision });
  const equity = accounts
    .filter((a) => a.category?.categoryID === 'EKU')
    .sort((a, b) => String(a.accountNumber).localeCompare(String(b.accountNumber)));
  const nominal = accounts.filter((a) => P_AND_L_CATEGORY_IDS.includes(a.category?.categoryID));
  const profit = buildProfitLoss({ accounts: nominal, totalsById: periodById });
  const prior = buildProfitLoss({ accounts: nominal, totalsById: openingById });
  const result = profit.summary.profitAfterTax;
  const periods = fundPeriod(profit, periodById, precision);
  // Closing a nominal account into retained earnings does not remove the fund restriction.
  const previousRestricted = priorFunds
    ? fundPeriod(buildProfitLoss({ accounts: nominal, totalsById: priorFunds }), priorFunds, precision).result.restricted
    : 0;
  const transferred = sum(Array.from(closingById.values(), net));
  const columns = new Map(equity.map((a) => [String(a._id), component(a, mappings)]));
  const opening = blank();
  const movement = {};
  const groups = new Map();
  const sources = [];
  const details = [];
  const totalDetail = [0, 0, 0, 0];
  const detail = (code, label, id, begin, debit, credit) => {
    const values = [begin, debit, credit, begin + credit - debit];
    values.forEach((v, i) => {
      totalDetail[i] += v;
    });
    details.push({ code, label, id, values: values.map(money) });
  };
  equity.forEach((a) => {
    const id = String(a._id);
    const begin = net(openingById.get(id));
    const posted = periodById.get(id);
    const closed = closingById.get(id);
    if (a.subAccount?.length && !begin && !posted && !closed) return;
    opening[columns.get(id)] += begin;
    detail(
      a.accountNumber,
      a.name,
      id,
      begin,
      (posted?.debit || 0) + (closed?.debit || 0),
      (posted?.credit || 0) + (closed?.credit || 0)
    );
  });
  opening[3] += prior.summary.profitAfterTax;
  if (initialResult) movement.initial = [0, 0, 0, initialResult, 0];
  detail(
    '–',
    tr('Laba rugi belum ditutup', 'Unclosed earnings'),
    null,
    prior.summary.profitAfterTax,
    Math.max(-result, 0) + Math.max(-initialResult, 0) + Math.max(transferred, 0),
    Math.max(result, 0) + Math.max(initialResult, 0) + Math.max(-transferred, 0)
  );
  entries.forEach((line) => {
    const group = groups.get(line.group || line.journal) || [];
    group.push(line);
    groups.set(line.group || line.journal, group);
  });
  groups.forEach((lines) => {
    const legs = blank();
    lines.forEach((line) => {
      legs[columns.get(String(line.account))] += net(line);
    });
    const group = {
      internal: lines.length > 1 && Math.abs(sum(legs)) < 1e-7 && legs.some(Boolean),
      reserve: legs[2],
      initial: legs[0],
    };
    lines.forEach((line) => {
      const index = columns.get(String(line.account));
      const key = reason(line, group, index);
      const account = equity.find((a) => String(a._id) === String(line.account));
      sources.push({
        journalId: line.journal,
        journalNumber: line.journalNumber,
        date: line.transactionDate,
        code: account.accountNumber,
        account: account.name,
        memo: line.memo || '',
        debit: money(line.debit || 0),
        credit: money(line.credit || 0),
        classification: key,
      });
      if (!movement[key]) movement[key] = blank();
      movement[key][index] += net(line);
    });
  });
  const get = (key) => movement[key] || blank();
  const value = (key) => sum(get(key));
  const owner = value('deposit') + value('withdrawal');
  const hasOwner = Boolean(movement.deposit || movement.withdrawal);
  const totalLabel = tr(nonprofit ? 'Total aset neto' : 'Total ekuitas', nonprofit ? 'Total net assets' : 'Total equity');
  details.push({ label: totalLabel, code: '', kind: 'grand', values: totalDetail.map(money) });
  movement.profit = [0, 0, 0, result, 0];
  const delta = combine(Object.values(movement));
  const closing = add(opening, delta);
  const labels = {
    opening: tr('Saldo awal', 'Opening balance'),
    closing: tr('Saldo akhir', 'Closing balance'),
    initial: tr('Penyesuaian saldo awal', 'Opening adjustments'),
    reclass: tr('Reklasifikasi saldo awal', 'Opening reclassification'),
    profit: tr(
      result < 0 ? 'Rugi periode berjalan' : 'Laba periode berjalan',
      result < 0 ? 'Loss for the period' : 'Profit for the period'
    ),
    deposit: tr('Setoran modal', 'Capital contributions'),
    withdrawal: tr('Prive / dividen', 'Drawings / dividends'),
    allocation: tr('Pembentukan cadangan', 'Reserve allocation'),
    release: tr('Penggunaan cadangan', 'Reserve use'),
    transfer: tr('Pemindahan internal', 'Internal transfer'),
    other: tr('Penyesuaian lain', 'Other adjustments'),
    unclassified: tr('Perubahan ekuitas belum diklasifikasikan', 'Unclassified equity movements'),
  };
  const description = tr('Uraian', 'Description');
  const row = (label, values, kind = 'normal', key = '') => ({ label, values: values.map(money), kind, key });
  const single = (label, v, kind, key) => row(label, [v], kind, key);
  const summary = [
    single(tr('Ekuitas awal periode', 'Opening equity'), sum(opening), 'total'),
    single(tr('Dana cadangan dalam saldo awal', 'Reserve included in opening equity'), opening[2], 'info'),
    single(tr('Setoran modal tambahan', 'Additional capital'), value('deposit')),
    single(tr('Laba (rugi) periode berjalan', 'Profit (loss) for the period'), result, 'normal', 'profit'),
    single(labels.withdrawal, value('withdrawal')),
    single(labels.initial, value('initial')),
    single(labels.other, value('other')),
    ...(movement.unclassified ? [single(labels.unclassified, value('unclassified'), 'review', 'unclassified')] : []),
    single(tr('Ekuitas akhir periode', 'Closing equity'), sum(closing), 'grand'),
  ];
  const names = [
    tr('Ekuitas saldo awal', 'Opening equity'),
    tr('Modal disetor', 'Paid-in capital'),
    tr('Dicadangkan', 'Reserved'),
    tr('Belum dicadangkan', 'Unreserved'),
    tr('Ekuitas lainnya', 'Other equity'),
  ];
  const visible = names
    .map((_, i) => i)
    .filter((i) => opening[i] || Object.values(movement).some((v) => v[i]) || [1, 2, 3].includes(i));
  const matrix = [
    'opening',
    'initial',
    'reclass',
    'profit',
    'deposit',
    'withdrawal',
    'allocation',
    'release',
    'transfer',
    'other',
    'unclassified',
    'closing',
  ]
    .filter((k) => !['initial', 'reclass', 'transfer', 'unclassified'].includes(k) || movement[k])
    .map((k) => {
      const v = { opening, closing }[k] || get(k);
      return row(labels[k], [...visible.map((i) => v[i]), sum(v)], { opening: 'total', closing: 'grand' }[k] || 'normal', k);
    });
  const restrictedStart = opening[2] + previousRestricted;
  const restrictedChange = delta[2] + periods.result.restricted;
  const fundRow = (label, total, restricted, kind, key) =>
    row(label, [money(total) - money(restricted), restricted, total], kind, key);
  const hasReserve = Boolean(opening[2] || Object.values(movement).some((v) => v[2]));
  const funds = [
    fundRow(labels.opening, sum(opening), restrictedStart, 'total', 'opening'),
    fundRow(
      tr('Surplus (defisit) periode berjalan', 'Surplus (deficit) for the period'),
      result,
      periods.result.restricted,
      'normal',
      'profit'
    ),
  ];
  if (hasReserve)
    funds.push(
      fundRow(tr('Alokasi ke sinking fund', 'Allocation to sinking fund'), 0, get('allocation')[2]),
      fundRow(tr('Penggunaan sinking fund', 'Use of sinking fund'), 0, get('release')[2])
    );
  if (hasOwner)
    funds.push(
      fundRow(
        tr('Transaksi pemilik yang perlu ditinjau', 'Owner transactions requiring review'),
        owner,
        get('deposit')[2] + get('withdrawal')[2],
        'review'
      )
    );
  if (movement.unclassified)
    funds.push(fundRow(labels.unclassified, value('unclassified'), get('unclassified')[2], 'review', 'unclassified'));
  const adjustments = combine(['initial', 'other', 'transfer', 'reclass'].map(get));
  if (adjustments.some(Boolean))
    funds.push(
      fundRow(tr('Penyesuaian saldo awal dan lainnya', 'Opening and other adjustments'), sum(adjustments), adjustments[2])
    );
  funds.push(
    fundRow(
      tr('Kenaikan (penurunan) aset neto', 'Increase (decrease) in net assets'),
      sum(delta),
      restrictedChange,
      'total'
    ),
    fundRow(labels.closing, sum(closing), restrictedStart + restrictedChange, 'grand', 'closing')
  );
  const tables = {
    ...(nonprofit
      ? {
          summary: {
            headers: [
              description,
              tr('Tanpa pembatasan', 'Without restrictions'),
              tr('Dengan pembatasan', 'With restrictions'),
              totalLabel,
            ],
            rows: funds,
          },
        }
      : {
          summary: { headers: [description, `${startDate} – ${endDate}`], rows: summary },
          matrix: {
            headers: [description, ...visible.map((i) => names[i]), totalLabel],
            hints: [
              '',
              ...visible.map((i) =>
                equity
                  .filter((a) => columns.get(String(a._id)) === i)
                  .map((a) => a.accountNumber)
                  .join(', ')
              ),
              '',
            ],
            rows: matrix,
          },
        }),
    accounts: {
      headers: [
        tr('Kode', 'Code'),
        tr('Akun', 'Account'),
        labels.opening,
        tr('Debit', 'Debit'),
        tr('Kredit', 'Credit'),
        labels.closing,
      ],
      rows: details,
    },
  };
  return {
    ...legacy,
    startDate,
    endDate,
    nonprofit,
    precision,
    tables,
    profit: money(result),
    closing: money(sum(closing)),
    owner: money(owner),
    hasOwner,
    unclassifiedCount: sources.filter((s) => s.classification === 'unclassified').length,
    sources: sources.map((s) => ({ ...s, classificationLabel: labels[s.classification] })),
    hasReserve,
    reserve: money(restrictedStart + restrictedChange),
    change: money(sum(delta)),
    title: nonprofit
      ? tr('Laporan Perubahan Aset Neto', 'Statement of Changes in Net Assets')
      : tr('Laporan Perubahan Modal', 'Statement of Changes in Equity'),
    checks: {
      opening: money(sum(opening) - sheet.totals.equity.compareBalance),
      closing: money(sum(closing) - sheet.totalEquity),
      profit: money(legacy.profit - money(result)),
      details: money(totalDetail[3] - sum(closing)),
    },
  };
};
module.exports = { buildStatement };
