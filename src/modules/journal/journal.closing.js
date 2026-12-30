/**
 * Closing journals and their reversals are excluded from pre-closing reports together.
 * Historical reversals have CLOSING on the journal but DEFAULT (or no type) on their
 * details, so filtering the detail type alone inflates revenue after reopening.
 * The model is injected to keep this loader testable without mongoose.
 */

/**
 * Load closing detail IDs once per report, including ACTIVE, VOID and REVERSAL journals.
 * @param {Object} JournalTransaction journal model
 * @param {string|Object} site site ID
 * @returns {Promise<Array>} detail IDs to exclude alongside detail-level CLOSING filters
 */
const loadClosingDetailIds = async (JournalTransaction, site) => {
  const journals = await JournalTransaction.find({ site, deleted: false, transactionType: 'CLOSING' })
    .setOptions({ autopopulate: false })
    .select('transactionDetail')
    .lean();
  return journals.flatMap((journal) => journal.transactionDetail || []);
};

module.exports = { loadClosingDetailIds };
