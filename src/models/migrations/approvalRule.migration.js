/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const { Site } = require('../site.model');
const { GeneralSetting } = require('../../modules/setting/setting.model');
const approvalService = require('../../modules/approval/approval.service');
const { FINANCE_ONLY_LEVELS } = require('../../modules/approval/approval.catalog');

// petty cash steps that Finance approved alone on a site with the old setting `isPropertyManagement = false`
const FINANCE_ONLY_KEYS = ['PETTY_CASH_COUNT', 'PETTY_CASH_REIMBURSEMENT'];

/**
 * Give every site the default approval rule of each step, with the rights it grants. Default roles no longer hold
 * the approval menus themselves: they come from these rules, so this must run for existing sites too.
 * Sites that were not property management (old setting `isPropertyManagement = false`) keep Finance alone as the
 * approver of petty cash counts and reimbursements.
 */
const migrate = async () => {
  try {
    console.log('Start migration Approval Rules...');
    // steps a flow no longer has (e.g. the old purchase request and purchase order approvals)
    await approvalService.pruneObsoleteRules();
    const sites = await Site.find();
    // the setting is gone from the schema: read it from the raw collection, then drop it once it is applied
    const { collection } = GeneralSetting;
    for (const site of sites) {
      const setting = await collection.findOne({ site: site._id }, { projection: { isPropertyManagement: 1 } });
      const overrides =
        setting && setting.isPropertyManagement === false
          ? Object.fromEntries(FINANCE_ONLY_KEYS.map((key) => [key, FINANCE_ONLY_LEVELS]))
          : {};
      await approvalService.ensureRules(site._id, overrides);
    }
    await collection.updateMany({ isPropertyManagement: { $exists: true } }, { $unset: { isPropertyManagement: '' } });
    console.log('End migration Approval Rules');
  } catch (e) {
    console.error('Error migrating Approval Rules:', e);
  }
};

module.exports = { migrate };
