/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const mongoose = require('mongoose');
// the migration runs as its own script: load the models it reads by name
require('../../modules/purchaseRequest/purchaseRequest.model');
require('../../modules/purchaseOrder/purchaseOrder.model');
require('../../modules/purchasePayment/purchasePayment.model');
const { ApprovalRule } = require('../../modules/approval/approval.model');
const approvalService = require('../../modules/approval/approval.service');
const { convertLegacyApproval } = require('../../modules/approval/approval.legacy');

// models whose documents went through the old approval (the model must be loaded: the app requires them)
const MODELS = [
  { name: 'PurchaseRequest', key: 'PURCHASE_REQUEST' },
  { name: 'PurchaseOrder', key: 'PURCHASE_ORDER' },
  { name: 'PurchasePayment', key: 'PURCHASE_PAYMENT' },
];

/**
 * Move the documents that were approved with the old level names (`approvalFlow`) to the approval plan of the site's
 * rule. Runs on the raw collection because the new schema no longer knows the old fields. Documents that were
 * already converted have no `approvalFlow` and are skipped, so it can run again.
 */
const migrate = async () => {
  try {
    console.log('Start migration Approval Docs...');
    for (const { name, key } of MODELS) {
      const { collection } = mongoose.model(name);
      const legacy = await collection.find({ approvalFlow: { $exists: true } }).toArray();
      const rules = new Map();

      for (const doc of legacy) {
        const site = String(doc.site);
        if (!rules.has(site)) {
          await approvalService.ensureRules(doc.site);
          const rule = await ApprovalRule.findOne({ site: doc.site, key }).lean();
          const view = await approvalService.withRoleNamesOf(rule);
          rules.set(site, view.levels);
        }
        const { set, unset } = convertLegacyApproval(doc, rules.get(site));
        await collection.updateOne(
          { _id: doc._id },
          { $set: set, $unset: Object.fromEntries(unset.map((field) => [field, ''])) }
        );
      }
      console.log(`  ${name}: ${legacy.length} document(s) converted`);
    }
    console.log('End migration Approval Docs');
  } catch (e) {
    console.error('Error migrating Approval Docs:', e);
  }
};

module.exports = { migrate };
