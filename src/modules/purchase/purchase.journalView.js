/**
 * Pure view of the journals a purchase document posted (no mongoose, unit tested), for the "Jurnal" section of the
 * FPB/BAPP, faktur and payment voucher details: number, date, status and the lines with their accounts. A voided
 * journal names its reversal.
 */
const { roundMoney } = require('../../utils/money');

const key = (value) => String((value && value._id) || value || '');

const JOURNAL_STATUS_LABEL = {
  ACTIVE: 'Terposting',
  VOID: 'Dibatalkan',
  REVERSAL: 'Jurnal balik',
};

/**
 * @param {Object} journal - `{ _id, transactionNumber, referenceNumber, transactionDate, status, notes, reversedBy,
 *   transactionDetail: [detailId] }`
 * @param {Map<string, Object>} details - by id: `{ account, description, debit, credit }`
 * @param {Map<string, Object>} accounts - by id: `{ accountNumber, name }`
 * @param {Object} [meta] - `{ role, label }`: what the journal is for on the document ("Akrual penerimaan")
 * @param {number} [precision=2]
 */
const journalViewOf = (journal, details, accounts, { role = null, label = '' } = {}, precision = 2) => {
  const lines = (journal.transactionDetail || [])
    .map((id) => details.get(key(id)))
    .filter(Boolean)
    .map((d) => {
      const account = accounts.get(key(d.account)) || {};
      return {
        account: key(d.account) || null,
        accountNumber: account.accountNumber || null,
        accountName: account.name || null,
        description: d.description || '',
        debit: roundMoney(d.debit || 0, precision),
        credit: roundMoney(d.credit || 0, precision),
      };
    })
    // debits first, as a journal is read
    .sort((a, b) => Number(b.debit > 0) - Number(a.debit > 0));
  const total = (field) =>
    roundMoney(
      (journal.transactionDetail || [])
        .map((id) => details.get(key(id)))
        .filter(Boolean)
        .reduce((sum, d) => sum + (d[field] || 0), 0),
      precision
    );
  return {
    id: key(journal),
    role,
    label,
    transactionNumber: journal.transactionNumber ?? null,
    referenceNumber: journal.referenceNumber || null,
    transactionDate: journal.transactionDate || null,
    status: journal.status,
    statusLabel: JOURNAL_STATUS_LABEL[journal.status] || journal.status,
    notes: journal.notes || '',
    reversedBy: journal.reversedBy ? key(journal.reversedBy) : null,
    lines,
    totalDebit: total('debit'),
    totalCredit: total('credit'),
  };
};

module.exports = { journalViewOf, JOURNAL_STATUS_LABEL };
