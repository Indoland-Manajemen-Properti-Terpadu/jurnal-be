const countWhen = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });

const countStatus = (status, field = '$status') => countWhen({ $eq: [field, status] });

const listSummaryStages = (metrics) => [{ $group: { _id: null, total: { $sum: 1 }, ...metrics } }, { $project: { _id: 0 } }];

const emptyListSummary = (metrics) => Object.fromEntries(['total', ...Object.keys(metrics)].map((key) => [key, 0]));

/** The cards use the visible scope and common filters, before status filters and pagination. */
const summarizePurchaseList = async (Model, scope, metrics) => {
  // Aggregation does not cast input or run the find/count soft-delete middleware.
  const match = Model.find({ ...scope, deleted: false }).cast(Model);
  const [summary] = await Model.aggregate([{ $match: match }, ...listSummaryStages(metrics)]);
  return summary || emptyListSummary(metrics);
};

module.exports = { countWhen, countStatus, listSummaryStages, emptyListSummary, summarizePurchaseList };
