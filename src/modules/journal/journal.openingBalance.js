/**
 * Superseded opening balances and their internal reversals remain in the audit trail,
 * but neither side represents report activity. Ordinary void/reversal pairs stay intact.
 * The model is injected so these rules can be tested without loading mongoose.
 */
const loadSupersededOpeningBalance = async (JournalTransaction, site, session = null) => {
  const journals = await JournalTransaction.find({
    site,
    deleted: false,
    transactionType: 'OPENING_BALANCE',
    status: { $in: ['VOID', 'REVERSAL'] },
  })
    .setOptions({ autopopulate: false })
    .select('_id transactionDetail')
    .session(session)
    .lean();
  return {
    journalIds: journals.map((journal) => journal._id),
    detailIds: journals.flatMap((journal) => journal.transactionDetail || []),
  };
};

const postingFilter = (detailIds) => (detailIds.length ? { _id: { $nin: detailIds } } : {});

module.exports = { loadSupersededOpeningBalance, postingFilter };
