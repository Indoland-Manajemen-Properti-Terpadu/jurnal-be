const Joi = require('joi');
const { objectId } = require('../validations/custom.validation');

const query = {
  tagIds: Joi.alternatives().try(Joi.array().items(Joi.string().custom(objectId)), Joi.string().custom(objectId)),
  untagged: Joi.boolean().default(false),
};

const normalize = (tagIds, untagged = false) => ({
  ids: [...new Set((tagIds ? [].concat(tagIds) : []).map(String))],
  untagged: untagged === true || untagged === 'true',
});

const labels = async (site, selection) => {
  if (!selection.ids.length && !selection.untagged) return [];
  // eslint-disable-next-line global-require
  const { Tag } = require('../modules/tag/tag.model');
  const tags = await Tag.find({ site, _id: { $in: selection.ids } }, 'name')
    .setOptions({ autopopulate: false })
    .lean();
  return [...tags.map((tag) => tag.name), ...(selection.untagged ? ['Tanpa tag'] : [])];
};

/** Resolve journal tags once so every posting query uses the same selection. */
const resolve = async (site, tagIds, untagged = false) => {
  // Keep the query schema usable in pure report tests without loading Mongoose.
  // eslint-disable-next-line global-require
  const mongoose = require('mongoose');
  // eslint-disable-next-line global-require
  const { JournalTransaction } = require('../modules/journal/journal.model');
  const selection = normalize(tagIds, untagged);
  if (!selection.ids.length && !selection.untagged) return { match: {}, detailIds: [], labels: [], selected: false };
  const siteId = new mongoose.Types.ObjectId(site);
  const conditions = [];
  if (selection.ids.length) conditions.push({ tags: { $in: selection.ids.map((id) => new mongoose.Types.ObjectId(id)) } });
  if (selection.untagged) conditions.push({ tags: { $size: 0 } }, { tags: { $exists: false } }, { tags: null });
  const detailIds = await JournalTransaction.distinct('transactionDetail', {
    site: siteId,
    deleted: false,
    $or: conditions,
  });
  return {
    match: { $and: [{ _id: { $in: detailIds } }] },
    detailIds,
    labels: await labels(siteId, selection),
    selected: true,
  };
};

module.exports = { query, normalize, labels, resolve };
