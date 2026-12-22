const mongoose = require('mongoose');
const { toJSON, mongooseDelete } = require('../../models/plugins');

// Internal transaction cursor: concurrent imports for the same site/resource must not both pass uniqueness reads.
const schema = new mongoose.Schema({ _id: String, revision: { type: Number, default: 0 } }, { timestamps: true });
schema.plugin(toJSON);
schema.plugin(mongooseDelete, { deletedAt: true });
schema.pre('find', function () {
  this.where({ deleted: false });
});
schema.pre('findOne', function () {
  this.where({ deleted: false });
});
const SettingsImportLock = mongoose.model('SettingsImportLock', schema);

/** Write before validation so competing transactions cannot approve the same absent natural key. */
const acquire = (kind, site, session) =>
  SettingsImportLock.updateOne({ _id: `${site}:${kind}` }, { $inc: { revision: 1 } }, { upsert: true, session });

module.exports = { acquire };
