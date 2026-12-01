const mongoose = require('mongoose');
const { toJSON, autoPopulate, mongooseDelete } = require('../../models/plugins');

const lineSchema = new mongoose.Schema(
  {
    account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, autopopulate: false },
    month: { type: Number, required: true, min: 1, max: 12 },
    // Fixed four decimal places preserve the most precise site setting without floating point sums.
    amountUnits: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const revisionSchema = new mongoose.Schema(
  {
    revision: { type: Number, required: true },
    name: { type: String, required: true },
    lines: { type: [lineSchema], required: true },
    changedAt: { type: Date, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    note: { type: String, default: '' },
  },
  { _id: false }
);

const budgetSchema = new mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    lines: { type: [lineSchema], required: true },
    revision: { type: Number, required: true, default: 1 },
    history: { type: [revisionSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

budgetSchema.index({ site: 1, year: 1 }, { unique: true, partialFilterExpression: { deleted: false } });
budgetSchema.plugin(toJSON);
budgetSchema.plugin(autoPopulate);
budgetSchema.plugin(mongooseDelete, { deletedAt: true });

const Budget = mongoose.model('Budget', budgetSchema);
module.exports = { Budget, budgetSchema };
