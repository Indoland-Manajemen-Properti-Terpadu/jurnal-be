/**
 * Pure builders of the general journal report (Laporan > Jurnal Umum): the journals of a period in chronological
 * order, each with its debit lines first and then its credit lines, and a total per journal. No mongoose, so they can
 * be unit tested. The input is the result of `journalService.attachJournalDetails`:
 * [{ id, transactionNumber, referenceNumber, transactionDate, status, sourceType, notes,
 *    transactionDetail: [{ account: { id, accountNumber, name } | null, description, debit, credit }] }]
 */
const { roundMoney, DEFAULT_PRECISION } = require('../../utils/money');
const { getModule, MODULE_GROUPS, journalSourceType } = require('./journal.source');

const sum = (items, key) => items.reduce((total, item) => total + (item[key] || 0), 0);

/** Date and journal number define the display order; `_id` keeps page boundaries stable when old numbers repeat. */
const generalJournalSort = (order = 'asc') => `transactionDate:${order},transactionNumber:${order},_id:${order}`;

/** Append stable tie breakers to a journal list sort, including client supplied single-field sorts. */
const stableJournalSort = (sortBy = 'transactionDate:desc') => {
  const keys = sortBy
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const firstDirection = (keys[0] || '').split(':')[1] === 'asc' ? 'asc' : 'desc';
  const fields = new Set(keys.map((part) => part.split(':')[0]));
  if (!fields.has('transactionNumber')) keys.push(`transactionNumber:${firstDirection}`);
  if (!fields.has('_id')) keys.push(`_id:${firstDirection}`);
  return keys.join(',');
};

/**
 * Debit lines first, then credit lines; the order of the lines inside each group is kept.
 * @param {Array<Object>} lines
 * @returns {Array<Object>}
 */
const sortLines = (lines) => {
  const isDebit = (line) => (line.debit || 0) > 0 || (line.credit || 0) === 0;
  return [...lines.filter(isDebit), ...lines.filter((line) => !isDebit(line))];
};

/**
 * One journal of the report. Amounts are rounded to the precision of the site, the totals of the journal add up the
 * raw amounts of its lines first.
 * @param {Object} journal
 * @param {number} [precision]
 */
const toReportJournal = (journal, precision = DEFAULT_PRECISION) => {
  const lines = sortLines(journal.transactionDetail || []);
  const source = getModule(journalSourceType(journal));
  return {
    id: journal.id,
    transactionNumber: journal.transactionNumber,
    referenceNumber: journal.referenceNumber || null,
    transactionDate: journal.transactionDate,
    status: journal.status,
    description: journal.notes || null,
    sourceType: journalSourceType(journal),
    module: source.key,
    moduleLabel: source.label,
    lines: lines.map((line) => ({
      account: line.account
        ? { id: line.account.id, accountNumber: line.account.accountNumber, name: line.account.name }
        : null,
      description: line.description || null,
      debit: roundMoney(line.debit, precision),
      credit: roundMoney(line.credit, precision),
    })),
    totalDebit: roundMoney(sum(lines, 'debit'), precision),
    totalCredit: roundMoney(sum(lines, 'credit'), precision),
  };
};

/**
 * Journals per module for the module filter.
 * @param {Array<{_id: string|null, count: number}>} rows journal count per `sourceType`
 * @returns {Array<{key: string, label: string, count: number}>} modules with journals, in the order of the filter
 */
const buildModuleCounts = (rows) => {
  const byKey = new Map();
  rows.forEach((row) => {
    const { key, label } = getModule(row._id);
    const current = byKey.get(key) || { key, label: key === 'other' ? 'Lainnya' : label, count: 0 };
    current.count += row.count;
    byKey.set(key, current);
  });
  const order = [...MODULE_GROUPS.map((group) => group.key), 'manual', 'other'];
  return [...byKey.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
};

/**
 * Totals of every journal that matches the filters (not only the page that is shown).
 * Balanced when the debit and credit are the same at the precision of the site.
 * @param {{journalCount: number, debit: number, credit: number}} raw
 * @param {number} [precision]
 */
const buildSummary = ({ journalCount, debit, credit }, precision = DEFAULT_PRECISION) => {
  const totalDebit = roundMoney(debit, precision);
  const totalCredit = roundMoney(credit, precision);
  const difference = roundMoney(debit - credit, precision);
  return { journalCount, totalDebit, totalCredit, difference, balanced: difference === 0 };
};

module.exports = { sortLines, toReportJournal, buildModuleCounts, buildSummary, generalJournalSort, stableJournalSort };
