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
  // Co-group two sequential reads by detail ID instead of random lookups for every invoice.
  const pipeline = [
    { $match: compactMatch },
    { $limit: 100001 },
    {
      $project: {
        owner: {
          $cond: [
            { $and: [{ $in: ['$sourceType', ['SALE', 'SALE_ADJUSTMENT']] }, { $in: ['$sourceId', documentIds] }] },
            '$sourceId',
            { $arrayElemAt: [ownerIds, { $indexOfArray: [baseIds, '$_id'] }] },
          ],
        },
        reference: {
          $cond: [{ $in: ['$_id', documentJournalIds] }, { _id: '$_id', transactionDate: '$transactionDate' }, '$$REMOVE'],
        },
        transactionDetail: 1,
      },
    },
    { $unwind: { path: '$transactionDetail', includeArrayIndex: 'detailIndex', preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: { $ifNull: ['$transactionDetail', { $concat: ['missing:', { $toString: '$_id' }] }] },
        owner: 1,
        reference: 1,
        journalCount: { $cond: [{ $eq: [{ $ifNull: ['$detailIndex', 0] }, 0] }, 1, 0] },
      },
    },
    {
      $unionWith: {
        coll: detailCollection,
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
          { $limit: 100001 },
          {
            $project: {
              amount: { $subtract: [{ $ifNull: ['$debit', 0] }, { $ifNull: ['$credit', 0] }] },
              postingCount: { $literal: 1 },
            },
          },
        ],
      },
    },
    {
      $group: {
        _id: '$_id',
        owners: { $push: '$owner' },
        references: { $push: '$reference' },
        amount: { $sum: '$amount' },
        postingCount: { $sum: '$postingCount' },
        journalCount: { $sum: '$journalCount' },
      },
    },
    { $match: { 'owners.0': { $exists: true } } },
    {
      $group: {
        _id: { $arrayElemAt: ['$owners', -1] },
        amount: { $sum: '$amount' },
        postingCount: { $sum: '$postingCount' },
        journalCount: { $sum: '$journalCount' },
        references: { $push: '$references' },
      },
    },
    {
      $project: {
        amount: 1,
        postingCount: 1,
        journalCount: 1,
        references: { $reduce: { input: '$references', initialValue: [], in: { $concatArrays: ['$$value', '$$this'] } } },
      },
    },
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
