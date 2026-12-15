const mongoose = require('mongoose');
const { toJSON, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { ACCOUNT_ROLES, INDIRECT_TYPES, LINES } = require('./cashFlow.mapping');

const entrySchema = mongoose.Schema(
  {
    account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, autopopulate: false },
    role: { type: String, enum: ACCOUNT_ROLES },
    inflow: { type: String, enum: LINES.filter((line) => line.direction === 'in').map((line) => line.key) },
    outflow: {
      type: String,
      enum: LINES.filter((line) => line.direction === 'out').map((line) => line.key),
    },
    indirect: { type: String, enum: INDIRECT_TYPES },
  },
  { _id: false }
);

const cashFlowConfigSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    entries: { type: [entrySchema], default: [] },
  },
  { timestamps: true }
);
cashFlowConfigSchema.index({ site: 1 }, { unique: true });
cashFlowConfigSchema.plugin(toJSON);
cashFlowConfigSchema.plugin(autoPopulate);
cashFlowConfigSchema.plugin(mongooseDelete, { deletedAt: true });
['find', 'findOne'].forEach((hook) =>
  cashFlowConfigSchema.pre(hook, function () {
    this.where({ deleted: false });
  })
);

const CashFlowConfig = mongoose.model('CashFlowConfig', cashFlowConfigSchema);
module.exports = { CashFlowConfig, cashFlowConfigSchema };
