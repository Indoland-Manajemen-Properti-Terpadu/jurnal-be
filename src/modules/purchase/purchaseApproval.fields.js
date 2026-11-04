const mongoose = require('mongoose');

/**
 * Approval fields shared by PR, PO and payment voucher. Spread into the schema definition.
 * `approvalStage` is the level the document waits for (null when nothing is waiting).
 */
const approvalFields = {
  approvalFlow: [{ type: String }],
  approvalStage: { type: String, default: null },
  approvals: [
    {
      _id: false,
      level: { type: String, required: true },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
      at: { type: Date, default: Date.now },
      note: { type: String, trim: true },
    },
  ],
  submittedAt: { type: Date },
  rejectedAt: { type: Date },
  rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  rejectionReason: { type: String, trim: true },
};

module.exports = { approvalFields };
