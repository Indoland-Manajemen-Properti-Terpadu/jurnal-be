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
  objectId = (value) => value,
}) => {
  const settlementIds = [
    ...payments.map((row) => row.journalTransaction),
    ...returns.flatMap((row) => [
      row.journalTransaction,
      row.refundJournal,
      ...(row.applications || []).map((item) => item.journalTransaction),
    ]),
  ]
    .filter(Boolean)
    .map((id) => objectId(idOf(id)));
  const owners = new Map();
  documents.forEach((doc) =>
    [doc.journalTransaction, ...(doc.items || []).map((item) => item.journalTransaction)].filter(Boolean).forEach((id) => {
      if (!owners.has(idOf(id))) owners.set(idOf(id), doc._id);
    })
  );
  const baseIds = [...owners.keys()].map(objectId);
  const ownerIds = [...owners.values()];
  const documentIds = documents.map((doc) => doc._id);
  const documentJournalIds = documents
    .map((doc) => doc.journalTransaction)
    .filter(Boolean)
    .map((id) => objectId(idOf(id)));
  const sourced = { sourceType: { $in: ['SALE', 'SALE_ADJUSTMENT'] }, sourceId: { $in: documentIds } };
  const compactMatch = {
    site,
    $or: [sourced, { _id: { $in: baseIds } }],
    _id: { $nin: settlementIds },
    reversedBy: null,
    reverses: null,
    transactionDate: { $type: 'date', $lte: end },
  };
  const pipeline = [
    { $match: compactMatch },
    { $limit: 100001 },
    {
      $group: {
        _id: {
          $cond: [
            { $and: [{ $in: ['$sourceType', ['SALE', 'SALE_ADJUSTMENT']] }, { $in: ['$sourceId', documentIds] }] },
            '$sourceId',
            { $arrayElemAt: [ownerIds, { $indexOfArray: [baseIds, '$_id'] }] },
          ],
        },
        detailArrays: { $push: '$transactionDetail' },
        references: {
          $push: {
            $cond: [{ $in: ['$_id', documentJournalIds] }, { _id: '$_id', transactionDate: '$transactionDate' }, '$$REMOVE'],
          },
        },
        journalCount: { $sum: 1 },
      },
    },
    {
      $project: {
        journalCount: 1,
        references: 1,
        details: {
          $reduce: {
            input: '$detailArrays',
            initialValue: [],
            in: { $concatArrays: ['$$value', { $ifNull: ['$$this', []] }] },
          },
        },
      },
    },
    {
      $lookup: {
        from: detailCollection,
        localField: 'details',
        foreignField: '_id',
        as: 'control',
      },
    },
    {
      $project: {
        journalCount: 1,
        references: 1,
        control: {
          $map: {
            input: {
              $filter: {
                input: '$control',
                as: 'row',
                cond: {
                  $and: [
                    { $eq: ['$$row.site', site] },
                    { $in: ['$$row.account', accountIds] },
                    { $ne: [{ $ifNull: ['$$row.deleted', false] }, true] },
                    { $eq: [{ $type: '$$row.transactionDate' }, 'date'] },
                    { $lte: ['$$row.transactionDate', end] },
                    { $not: [{ $in: ['$$row._id', excludedDetailIds] }] },
                  ],
                },
              },
            },
            as: 'row',
            in: { $subtract: [{ $ifNull: ['$$row.debit', 0] }, { $ifNull: ['$$row.credit', 0] }] },
          },
        },
      },
    },
    { $project: { journalCount: 1, references: 1, amount: { $sum: '$control' }, postingCount: { $size: '$control' } } },
  ];
  return { compactMatch, pipeline };
};

/** Adapt aggregated raw sums to the existing invoice reconstruction without rounding or persisted synthetic journals. */
const compactJournalRows = (groups, account, end) => {
  const journals = [];
  const postings = [];
  groups.forEach((group) => journals.push(...(group.references || [])));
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
