const mongoose = require('mongoose');

/**
 * Approval fields of a document that goes through the approval engine. Spread into the schema definition.
 * `approvalPlan` is the copy of the rule's levels taken when the document is submitted; `approvalStage` is the
 * index of the level that waits (null when nothing waits).
 */
const approvalFields = {
  approvalPlan: [
    {
      _id: false,
      name: { type: String, trim: true },
      mode: { type: String },
      roles: [
        {
          _id: false,
          role: { type: mongoose.Schema.Types.ObjectId, ref: 'AccessRole', autopopulate: false },
          name: { type: String },
        },
      ],
    },
  ],
  approvalStage: { type: Number, default: null },
  approvals: [
    {
      _id: false,
      level: { type: Number, required: true },
      // the role of the level that this approval fills
      role: { type: mongoose.Schema.Types.ObjectId, ref: 'AccessRole', autopopulate: false },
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
