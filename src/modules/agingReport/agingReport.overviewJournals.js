const { idOf } = require('./agingReport.calc');

/** Compact only independent, dated invoice-source journals. Settlements and reversals retain their identities. */
const overviewJournalPlan = ({
  site,
  documents,
  payments,
  returns,
  accountIds,
  end,
  excludedDetailIds,
  detailCollection,
}) => {
  const settlementIds = [
    ...payments.map((row) => row.journalTransaction),
    ...returns.flatMap((row) => [
      row.journalTransaction,
      row.refundJournal,
      ...(row.applications || []).map((item) => item.journalTransaction),
    ]),
  ].filter(Boolean);
  const compactMatch = {
    site,
    sourceType: { $in: ['SALE', 'SALE_ADJUSTMENT'] },
    sourceId: { $in: documents.map((doc) => doc._id) },
    _id: { $nin: settlementIds },
    reversedBy: null,
    reverses: null,
    transactionDate: { $type: 'date', $lte: end },
  };
  const pipeline = [
    { $match: compactMatch },
    {
      $lookup: {
        from: detailCollection,
        localField: 'transactionDetail',
        foreignField: '_id',
        as: 'control',
        pipeline: [
          {
            $match: {
              site,
              account: { $in: accountIds },
              deleted: { $ne: true },
              transactionDate: { $lte: end },
              _id: { $nin: excludedDetailIds },
            },
          },
          { $project: { amount: { $subtract: [{ $ifNull: ['$debit', 0] }, { $ifNull: ['$credit', 0] }] } } },
        ],
      },
    },
    {
      $group: {
        _id: '$sourceId',
        amount: { $sum: { $sum: '$control.amount' } },
        postingCount: { $sum: { $size: '$control' } },
        journalCount: { $sum: 1 },
      },
    },
  ];
  return { compactMatch, pipeline };
};

/** Adapt aggregated raw sums to the existing invoice reconstruction without rounding or persisted synthetic journals. */
const compactJournalRows = (groups, account, end) => {
  const journals = [];
  const postings = [];
  groups
    .filter((group) => group.postingCount > 0)
    .forEach((group) => {
      const key = `overview:${idOf(group)}`;
      journals.push({ _id: key, sourceId: group._id, sourceType: 'SALE', transactionDate: end, transactionDetail: [key] });
      postings.push({ _id: key, journalId: key, account, debit: group.amount, credit: 0, transactionDate: end });
    });
  return { journals, postings };
};
module.exports = { overviewJournalPlan, compactJournalRows };
