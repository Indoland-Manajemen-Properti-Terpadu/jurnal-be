/* eslint-disable no-lonely-if */
/* eslint-disable no-unused-vars */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-console */
/* eslint-disable no-restricted-syntax */
const config = require('../../config/config');
const { MENU } = require('../../constant/roles');
const { fieldMap } = require('../../utils/arrayMap');
const { Menu } = require('../index');

const allEnabled = ['c', 'r', 'u', 'd'];

const data = [
  { menuId: MENU.REPORT, name: 'REPORT', enabled: ['r'] },
  { menuId: MENU.REPORT_BGR, name: 'REPORT-BGR', parentMenuId: MENU.REPORT, enabled: ['r'] },
  { menuId: MENU.REPORT_SALES, name: 'REPORT-SALES', parentMenuId: MENU.REPORT, enabled: ['r'] },
  { menuId: MENU.REPORT_PURCHASE, name: 'REPORT-PURCHASE', parentMenuId: MENU.REPORT, enabled: ['r'] },
  { menuId: MENU.REPORT_PRODUCT, name: 'REPORT-PRODUCT', parentMenuId: MENU.REPORT, enabled: ['r'] },
  { menuId: MENU.REPORT_ASSET, name: 'REPORT-ASSET', parentMenuId: MENU.REPORT, enabled: ['r'] },
  { menuId: MENU.REPORT_EXCHANGE, name: 'REPORT-EXCHANGE', parentMenuId: MENU.REPORT, enabled: ['r'] },
  { menuId: MENU.REPORT_BANK, name: 'REPORT-BANK', parentMenuId: MENU.REPORT, enabled: ['r'] },
  { menuId: MENU.REPORT_TAX, name: 'REPORT-TAX', parentMenuId: MENU.REPORT, enabled: ['r'] },
  { menuId: MENU.BNC, name: 'BANK-N-CASH', enabled: allEnabled },
  { menuId: MENU.TRF_MONEY, name: 'TRANSFER-MONEY', parentMenuId: MENU.BNC, enabled: allEnabled },
  { menuId: MENU.RCV_MONEY, name: 'RECEIVE-MONEY', parentMenuId: MENU.BNC, enabled: allEnabled },
  { menuId: MENU.SEND_MONEY, name: 'SEND-MONEY', parentMenuId: MENU.BNC, enabled: allEnabled },
  { menuId: MENU.BUDGET, name: 'BUDGET', enabled: ['c', 'r'] },
  { menuId: MENU.BUDGET_IMB, name: 'BUDGET-IMB', parentMenuId: MENU.BUDGET, enabled: ['c', 'r'] },
  { menuId: MENU.BUDGET_ISB, name: 'BUDGET-ISB', parentMenuId: MENU.BUDGET, enabled: ['c', 'r'] },
  { menuId: MENU.PURCHASE, name: 'PURCHASE', enabled: allEnabled },
  { menuId: MENU.PURCHASE_OFFER, name: 'PURCHASE-OFFER', parentMenuId: MENU.PURCHASE, enabled: allEnabled },
  { menuId: MENU.PURCHASE_ORDER, name: 'PURCHASE-ORDER', parentMenuId: MENU.PURCHASE, enabled: allEnabled },
  { menuId: MENU.PURCHASE_SHIP, name: 'PURCHASE-SHIP', parentMenuId: MENU.PURCHASE, enabled: allEnabled },
  { menuId: MENU.PURCHASE_BILL, name: 'PURCHASE-BILL', parentMenuId: MENU.PURCHASE, enabled: allEnabled },
  { menuId: MENU.PURCHASE_RTRN, name: 'PURCHASE-RTRN', parentMenuId: MENU.PURCHASE, enabled: allEnabled },
  { menuId: MENU.PURCHASE_RQST, name: 'PURCHASE-RQST', parentMenuId: MENU.PURCHASE, enabled: allEnabled },
  { menuId: MENU.PURCHASE_IF, name: 'PURCHASE-IF', parentMenuId: MENU.PURCHASE, enabled: ['c'] },
  { menuId: MENU.SALES, name: 'SALES', enabled: allEnabled },
  { menuId: MENU.SALES_ORDER, name: 'SALES-ORDER', parentMenuId: MENU.SALES, enabled: allEnabled },
  { menuId: MENU.SALES_SHIP, name: 'SALES-SHIP', parentMenuId: MENU.SALES, enabled: allEnabled },
  { menuId: MENU.SALES_BILL, name: 'SALES-BILL', parentMenuId: MENU.SALES, enabled: allEnabled },
  { menuId: MENU.SALES_RTRN, name: 'SALES-RTRN', parentMenuId: MENU.SALES, enabled: allEnabled },
  { menuId: MENU.SALES_IF, name: 'SALES-IF', parentMenuId: MENU.SALES, enabled: ['c'] },
  { menuId: MENU.COST, name: 'COST', enabled: allEnabled },
  { menuId: MENU.COST_CB, name: 'COST-CB', parentMenuId: MENU.COST, enabled: allEnabled },
  { menuId: MENU.COST_PB, name: 'COST-PB', parentMenuId: MENU.COST, enabled: ['c', 'r'] },
  { menuId: MENU.CONTACT, name: 'CONTACT', enabled: allEnabled },
  { menuId: MENU.PRODUCT, name: 'PRODUCT', enabled: allEnabled },
  { menuId: MENU.PRODUCT_STOCK_ADJST, name: 'PRODUCT-STOCK-ADJST', parentMenuId: MENU.PRODUCT, enabled: allEnabled },
  { menuId: MENU.PRODUCT_CONVERSION, name: 'PRODUCT-CONVERSION', parentMenuId: MENU.PRODUCT, enabled: allEnabled },
  { menuId: MENU.PRODUCT_WAREHOUSE_TF, name: 'PRODUCT-WAREHOUSE-TF', parentMenuId: MENU.PRODUCT, enabled: allEnabled },
  { menuId: MENU.PRDCTN, name: 'PRODUCTION', enabled: allEnabled },
  { menuId: MENU.PRDCTN_BOM, name: 'PRODUCTION-BOM', parentMenuId: MENU.PRDCTN, enabled: allEnabled },
  { menuId: MENU.PRDCTN_WO, name: 'PRODUCTION-WO', parentMenuId: MENU.PRDCTN, enabled: allEnabled },
  { menuId: MENU.ASSET_MGMT, name: 'ASSET-MANAGEMENT', enabled: allEnabled },
  { menuId: MENU.ASSET_MGMT_DFRD, name: 'ASSET-MANAGEMENT-DEFFERED', parentMenuId: MENU.ASSET_MGMT, enabled: allEnabled },
  { menuId: MENU.ASSET_MGMT_ACT, name: 'ASSET-MANAGEMENT-ACTIVE', parentMenuId: MENU.ASSET_MGMT, enabled: allEnabled },
  { menuId: MENU.ASSET_MGMT_SD, name: 'ASSET-MANAGEMENT-SD', parentMenuId: MENU.ASSET_MGMT, enabled: allEnabled },
  { menuId: MENU.ASSET_MGMT_DPR, name: 'ASSET-MANAGEMENT-DEFERRED', parentMenuId: MENU.ASSET_MGMT, enabled: allEnabled },
  { menuId: MENU.GENLEDGER, name: 'GENLEDGER', enabled: allEnabled },
  { menuId: MENU.GENLEDGER_JA, name: 'GENLEDGER-JA', parentMenuId: MENU.GENLEDGER, enabled: allEnabled },
  { menuId: MENU.GENLEDGER_JT, name: 'GENLEDGER-JT', parentMenuId: MENU.GENLEDGER, enabled: allEnabled },
  { menuId: MENU.GENLEDGER_BB, name: 'GENLEDGER-BB', parentMenuId: MENU.GENLEDGER, enabled: allEnabled },
  { menuId: MENU.GENLEDGER_PL, name: 'GENLEDGER-PL', parentMenuId: MENU.GENLEDGER, enabled: allEnabled },
  { menuId: MENU.GENLEDGER_CB, name: 'GENLEDGER-CB', parentMenuId: MENU.GENLEDGER, enabled: allEnabled },
  { menuId: MENU.SETTING, name: 'SETTING', enabled: allEnabled },
  { menuId: MENU.SETTING_USER, name: 'SETTING-USER', parentMenuId: MENU.SETTING, enabled: allEnabled },
  { menuId: MENU.SETTING_COMPANY, name: 'SETTING-ROLE', parentMenuId: MENU.SETTING, enabled: allEnabled },
  { menuId: MENU.SETTING_APPROVAL, name: 'SETTING-APPROVAL', parentMenuId: MENU.SETTING, enabled: allEnabled },
];

const migrate = async () => {
  console.log('Start migration `menu`');
  try {
    // Collect all menuId values from the data array
    // ------------------------------------------------------------------
    const menuIdsInData = data.map(fieldMap('menuId'));
    // ------------------------------------------------------------------
    // Update or insert documents based on the provided data
    // ------------------------------------------------------------------
    for (const dt of data) {
      const f = { menuId: dt.menuId };
      const eMenu = await Menu.findOne(f);

      // ------------------------------------------------------------------
      if (eMenu) {
        await Menu.updateOne(f, dt);
        if (config.migration.log) console.log('Update menu:', eMenu.menuId);
      } else {
        const nMenu = new Menu(dt);
        await nMenu.save();
        if (config.migration.log) console.log('New menu:', nMenu.menuId);
      }
      // ------------------------------------------------------------------
    }
    // ------------------------------------------------------------------
    // Find and remove documents that are not in the provided data
    // ------------------------------------------------------------------
    const deleteResult = await Menu.deleteMany({ menuId: { $nin: menuIdsInData } });
    // ------------------------------------------------------------------
    if (deleteResult.deletedCount > 0) {
      if (config.migration.log) console.log('Removed menus not in data:', deleteResult.deletedCount);
    } else {
      if (config.migration.log) console.log('No menus to remove; all menus are up-to-date with the provided data.');
    }
    // ------------------------------------------------------------------
  } catch (e) {
    if (config.migration.log) console.error('Error migrating `menu`:', e);
  }
  console.log('End migration `menu`');
};
module.exports = { migrate, data };
