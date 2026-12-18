/**
 * Reversal journal lines (void). Pure functions without mongoose so they can be unit tested.
 *
 * A reversal line keeps the line type (`transactionType`) of the line it reverses. Reports filter on that type
 * (the trial balance and profit & loss leave out CLOSING lines), so the voided line and its reversal must be
 * counted or left out together. Otherwise every reopen of a closed period adds the revenue/expense once more.
 */

const idOf = (value) => String((value && value._id) || value);

/**
 * @param {Array<Object>} details lines of the journal being voided ({ account, description, debit, credit, transactionType })
 * @param {number|string} transactionNumber number of the journal being voided
 * @returns {Array<Object>} lines of the reversal journal
 */
const buildReversalDetails = (details, transactionNumber) =>
  details.map((jd) => ({
    account: (jd.account && jd.account._id) || jd.account,
    transactionType: jd.transactionType || 'DEFAULT',
    ...(jd.equityMovement ? { equityMovement: jd.equityMovement } : {}),
    ...(jd.isRestricted ? { isRestricted: true } : {}),
    description: `Pembalik jurnal #${transactionNumber} - ${jd.description}`,
    debit: jd.credit || 0,
    credit: jd.debit || 0,
  }));

/**
 * Line types a stored reversal should have, for reversals posted before the type was carried over.
 * Each reversal line is paired with an unused original line on the same account with debit and credit swapped.
 * @param {Array<Object>} originalDetails lines of the voided journal
 * @param {Array<Object>} reversalDetails lines of its reversal ({ _id, account, debit, credit, transactionType })
 * @returns {Array<{id: string, from: string, to: string}>} reversal lines whose type must change
 */
const reversalTypeFixes = (originalDetails, reversalDetails) => {
  const unused = [...originalDetails];
  const fixes = [];
  reversalDetails.forEach((rev) => {
    const index = unused.findIndex(
      (orig) =>
        idOf(orig.account) === idOf(rev.account) &&
        (orig.debit || 0) === (rev.credit || 0) &&
        (orig.credit || 0) === (rev.debit || 0)
    );
    if (index === -1) return;
    const [orig] = unused.splice(index, 1);
    const from = rev.transactionType || 'DEFAULT';
    const to = orig.transactionType || 'DEFAULT';
    if (from !== to) fixes.push({ id: idOf(rev._id), from, to });
  });
  return fixes;
};

module.exports = { buildReversalDetails, reversalTypeFixes };
