/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const mongoose = require('mongoose');
// the migration runs as its own script: load the models it reads by name
require('../../modules/pettyCash/pettyCashCount.model');
require('../../modules/pettyCash/pettyCashReimbursement.model');
require('../../modules/pettyCash/pettyCashVoucher.model');
require('../../modules/pettyCash/pettyCashAdvance.model');
const { ApprovalRule } = require('../../modules/approval/approval.model');
const approvalService = require('../../modules/approval/approval.service');
const { convertLegacyFlow, convertWaiting } = require('../../modules/pettyCash/pettyCash.legacy');

const levelsOf = async (cache, site, key) => {
  const id = `${site}:${key}`;
  if (!cache.has(id)) {
    await approvalService.ensureRules(site);
    const rule = await ApprovalRule.findOne({ site, key }).lean();
    cache.set(id, rule ? (await approvalService.withRoleNamesOf(rule)).levels : []);
  }
  return cache.get(id);
};

/**
 * Move the petty cash documents that were approved with the old hardcoded levels to the approval plan of the site's
 * rule. Runs on the raw collections because the new schema no longer knows the old fields. Documents that were already
 * converted no longer match, so it can run again.
 */
const migrate = async () => {
  try {
    console.log('Start migration Petty Cash Approval Docs...');
    const cache = new Map();

    for (const { name, key } of [
      { name: 'PettyCashCount', key: 'PETTY_CASH_COUNT' },
      { name: 'PettyCashReimbursement', key: 'PETTY_CASH_REIMBURSEMENT' },
    ]) {
      const { collection } = mongoose.model(name);
      const legacy = await collection.find({ approvalFlow: { $exists: true } }).toArray();
      for (const doc of legacy) {
        const { set, unset } = convertLegacyFlow(doc, await levelsOf(cache, doc.site, key));
        await collection.updateOne(
          { _id: doc._id },
          { $set: set, $unset: Object.fromEntries(unset.map((field) => [field, ''])) }
        );
      }
      console.log(`  ${name}: ${legacy.length} document(s) converted`);
    }

    // waiting for the single approval step they had: now the first level of the rule
    const vouchers = mongoose.model('PettyCashVoucher').collection;
    const waitingVouchers = await vouchers.find({ status: 'PENDING_APPROVAL', approvalPlan: { $exists: false } }).toArray();
    for (const doc of waitingVouchers) {
      const waiting = convertWaiting(await levelsOf(cache, doc.site, 'PETTY_CASH_VOUCHER'));
      if (waiting) {
        await vouchers.updateOne(
          { _id: doc._id },
          { $set: { approvalPlan: waiting.plan, approvalStage: waiting.stage, approvals: [] } }
        );
      }
    }
    console.log(`  PettyCashVoucher: ${waitingVouchers.length} waiting document(s) converted`);

    const advances = mongoose.model('PettyCashAdvance').collection;
    const waitingAdvances = await advances.find({ status: 'PENDING_APPROVAL', approvalPlan: { $exists: false } }).toArray();
    for (const doc of waitingAdvances) {
      const waiting = convertWaiting(await levelsOf(cache, doc.site, 'PETTY_CASH_ADVANCE'));
      if (waiting) {
        await advances.updateOne(
          { _id: doc._id },
          { $set: { approvalPlan: waiting.plan, approvalStage: waiting.stage, approvals: [] } }
        );
      }
    }
    console.log(`  PettyCashAdvance (request): ${waitingAdvances.length} waiting document(s) converted`);

    const verifying = await advances.find({ status: 'CUSTODIAN_VERIFIED', verifyPlan: { $exists: false } }).toArray();
    for (const doc of verifying) {
      const waiting = convertWaiting(await levelsOf(cache, doc.site, 'PETTY_CASH_ADVANCE_VERIFY'));
      if (waiting) {
        await advances.updateOne(
          { _id: doc._id },
          { $set: { verifyPlan: waiting.plan, verifyStage: waiting.stage, verifications: [] } }
        );
      }
    }
    console.log(`  PettyCashAdvance (verification): ${verifying.length} waiting document(s) converted`);
    console.log('End migration Petty Cash Approval Docs');
  } catch (e) {
    console.error('Error migrating Petty Cash Approval Docs:', e);
  }
};

module.exports = { migrate };
