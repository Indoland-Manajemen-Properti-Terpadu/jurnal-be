const mongoose = require('mongoose');
const { toJSON, mongooseDelete } = require('../../models/plugins');

/** Site-wide claim on a receipt or tax invoice number, shared with the Expenses module. */
const schema = new mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    kind: { type: String, enum: ['RECEIPT', 'TAX_INVOICE'], required: true },
    normalized: { type: String, required: true },
    ownerType: { type: String, enum: ['PETTY_CASH_VOUCHER', 'EXPENSE'], required: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, required: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

schema.index({ site: 1, kind: 1, normalized: 1 }, { unique: true, partialFilterExpression: { active: true } });
schema.index({ site: 1, ownerType: 1, ownerId: 1, active: 1 });
schema.plugin(toJSON);
schema.plugin(mongooseDelete, { deletedAt: true });

module.exports = { PettyCashEvidence: mongoose.model('PettyCashEvidence', schema) };
