const ApiError = require('../../utils/ApiError');

/** Check a new master name in the same snapshot as its creation, excluding soft-deleted records. */
const assertUniqueName = async (Model, site, name, session = null) => {
  const existing = await Model.findOne({ site, name: String(name).trim(), deleted: { $ne: true } })
    .collation({ locale: 'en', strength: 2 })
    .session(session);
  if (existing) throw new ApiError(409, `Nama "${name}" sudah dipakai.`);
};

module.exports = { assertUniqueName };
