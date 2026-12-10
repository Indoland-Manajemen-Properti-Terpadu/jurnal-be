const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../models/plugins');
const { APPROVAL_MODE, APPROVAL_STEPS } = require('./approval.catalog');

const levelSchema = mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    // ANY: one of the roles approves; ALL: every role approves
    mode: { type: String, enum: Object.values(APPROVAL_MODE), default: APPROVAL_MODE.ANY },
    roles: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AccessRole', autopopulate: false }],
    // the level only applies to documents of this amount or more (0: always)
    minAmount: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

/**
 * Who approves a step of a feature, per site: ordered levels, each with roles and a mode.
 * Documents copy the applicable levels when they are submitted, so changing a rule does not affect them.
 */
const approvalRuleSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    key: { type: String, enum: Object.keys(APPROVAL_STEPS), required: true },
    levels: { type: [levelSchema], default: [] },
    enabled: { type: Boolean, default: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

approvalRuleSchema.index({ site: 1, key: 1 }, { unique: true });

approvalRuleSchema.plugin(toJSON);
approvalRuleSchema.plugin(autoPopulate);

const ApprovalRule = mongoose.model('ApprovalRule', approvalRuleSchema);

module.exports = { ApprovalRule, approvalRuleSchema };
