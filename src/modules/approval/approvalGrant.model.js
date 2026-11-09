const mongoose = require('mongoose');
const { toJSON } = require('../../models/plugins');

/**
 * A right that an approval rule gives to a role in a site. It is kept apart from the role's own permissions:
 * default roles are shared by every site and are reset by migrations, so the rights are added to a user's
 * permissions at request time instead (`mergeApprovalGrants`). Keeping where each right came from lets a rule
 * take back exactly what it gave, and nothing an admin granted by hand.
 */
const approvalGrantSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    ruleKey: { type: String, required: true },
    role: { type: mongoose.Schema.Types.ObjectId, ref: 'AccessRole', required: true },
    menuId: { type: String, required: true },
    read: { type: Boolean, default: false },
    update: { type: Boolean, default: false },
  },
  { timestamps: true }
);

approvalGrantSchema.index({ site: 1, ruleKey: 1, role: 1, menuId: 1 }, { unique: true });
approvalGrantSchema.index({ site: 1, role: 1 });

approvalGrantSchema.plugin(toJSON);

const ApprovalGrant = mongoose.model('ApprovalGrant', approvalGrantSchema);

module.exports = { ApprovalGrant, approvalGrantSchema };
