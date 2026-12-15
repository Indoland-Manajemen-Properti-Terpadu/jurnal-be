const { computeBalance } = require('../account/account.hierarchy');
const { roundMoney } = require('../../utils/money');
const { idOf, number } = require('./agingReport.calc');

/** Attribute the complete invoice-minus-ledger difference, including linked documents with incomplete postings. */
const buildReconciliation = ({
  contributions,
  tradeRows,
  journals,
  accounts,
  precision,
  isAr,
  invoiceBalance,
  ledgerBalance,
}) => {
  const round = (value) => roundMoney(value, precision);
  const byId = new Map(journals.map((journal) => [idOf(journal), journal]));
  const rootOf = new Map();
  journals.forEach((journal) => {
    if (journal.reversedBy) rootOf.set(idOf(journal.reversedBy), idOf(journal));
    if (journal.reverses) rootOf.set(idOf(journal), idOf(journal.reverses));
  });
  const root = (id) => rootOf.get(idOf(id)) || idOf(id);
  const accountById = new Map(accounts.map((account) => [idOf(account), account]));
  const entries = new Map();
  const entryOf = (key, journalId) => {
    if (!entries.has(key))
      entries.set(key, {
        journalId: journalId || null,
        invoiceAmount: 0,
        amount: 0,
        invoiceIds: new Set(),
        accounts: new Map(),
      });
    return entries.get(key);
  };
  contributions.forEach((row) => {
    const journalId = root(row.journalId);
    const entry = entryOf(journalId || `document:${row.invoiceId}`, journalId);
    entry.invoiceAmount += row.amount;
    entry.invoiceIds.add(row.invoiceId);
  });
  tradeRows.forEach((row) => {
    const journalId = root(row.journalId);
    const entry = entryOf(journalId || `orphan:${idOf(row)}`, journalId);
    entry.transactionDate = row.transactionDate;
    entry.amount += computeBalance(number(row.debit), number(row.credit), { category: { isDebit: isAr } });
    const key = idOf(row.account);
    const account = entry.accounts.get(key) || {
      id: key,
      accountNumber: accountById.get(key)?.accountNumber || '',
      name: accountById.get(key)?.name || '',
      debit: 0,
      credit: 0,
    };
    account.debit += number(row.debit);
    account.credit += number(row.credit);
    entry.accounts.set(key, account);
  });
  const output = [...entries.values()]
    .map((entry) => {
      const journal = byId.get(entry.journalId);
      return {
        journalId: entry.journalId,
        transactionNumber: journal?.transactionNumber || null,
        referenceNumber: journal?.referenceNumber || null,
        transactionDate: journal?.transactionDate || entry.transactionDate || null,
        sourceType: journal?.sourceType || null,
        invoiceIds: [...entry.invoiceIds],
        invoiceAmount: round(entry.invoiceAmount),
        amount: round(entry.amount),
        differenceAmount: round(entry.invoiceAmount - entry.amount),
        accounts: [...entry.accounts.values()].map((account) => ({
          ...account,
          debit: round(account.debit),
          credit: round(account.credit),
        })),
        reason: entry.invoiceIds.size
          ? 'Perbedaan nilai faktur/pelunasan teridentifikasi dengan mutasi akun kontrol'
          : 'Mutasi akun kontrol tanpa alokasi faktur teridentifikasi',
        url: entry.journalId ? `/v1/journal/detail/${entry.journalId}` : null,
      };
    })
    .filter((entry) => entry.differenceAmount !== 0);
  const rawDifference =
    contributions.reduce((sum, row) => sum + row.amount, 0) -
    [...entries.values()].reduce((sum, entry) => sum + entry.amount, 0);
  const displayedDifference = output.reduce((sum, row) => sum + row.differenceAmount, 0);
  const rounding = round(round(rawDifference) - displayedDifference);
  const adjustments = output.filter((entry) => !entry.journalId);
  if (rounding)
    adjustments.push({
      code: 'DISPLAY_ROUNDING',
      journalId: null,
      invoiceIds: [],
      accounts: [],
      amount: 0,
      differenceAmount: rounding,
      reason: 'Selisih pembulatan rincian terhadap total mentah pada presisi site',
    });
  return {
    journals: output.filter((entry) => entry.journalId),
    adjustments,
    explainedDifference: round(displayedDifference + rounding),
    unexplainedDifference: round(invoiceBalance - ledgerBalance - displayedDifference - rounding),
  };
};
module.exports = { buildReconciliation };
