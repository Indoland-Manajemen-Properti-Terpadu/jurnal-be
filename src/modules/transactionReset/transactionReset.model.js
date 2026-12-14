const mongoose = require('mongoose');
const { toJSON } = require('../../models/plugins');

// Reset receipts survive future resets, like RBAC audit logs. They contain counts, never deleted payloads.
const transactionResetLogSchema = new mongoose.Schema(
  {
    mode: { type: String, enum: ['TRANSACTIONS', 'SITE'], default: 'TRANSACTIONS' },
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    deletedCounts: { type: Map, of: Number, required: true },
    accountsReset: { type: Number, required: true },
    numberFormatsReset: { type: Number, required: true },
  },
  { timestamps: true }
);
transactionResetLogSchema.plugin(toJSON);
transactionResetLogSchema.index({ site: 1, createdAt: -1 });

const TransactionResetLog = mongoose.model('TransactionResetLog', transactionResetLogSchema);
module.exports = { TransactionResetLog };
