/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const { Site } = require('../site.model');
const approvalService = require('../../modules/approval/approval.service');

/**
 * Give every site the default approval rule of each step, with the rights it grants. Default roles no longer hold
 * the approval menus themselves: they come from these rules, so this must run for existing sites too.
 */
const migrate = async () => {
  try {
    console.log('Start migration Approval Rules...');
    const sites = await Site.find();
    for (const site of sites) {
      await approvalService.ensureRules(site._id);
    }
    console.log('End migration Approval Rules');
  } catch (e) {
    console.error('Error migrating Approval Rules:', e);
  }
};

module.exports = { migrate };
