/* eslint-disable no-lonely-if */
/* eslint-disable no-unused-vars */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-console */
/* eslint-disable no-restricted-syntax */
const config = require('../../config/config');
const { MENU } = require('../../constant/roles');
const { fieldMap } = require('../../utils/arrayMap');
const { Menu } = require('../index');

const data = [
  { menuId: MENU.REPORT, name: 'REPORT' },
  { menuId: MENU.REPORT_BGR, name: 'REPORT-BGR', parentMenuId: MENU.REPORT },
  { menuId: MENU.REPORT_SALES, name: 'REPORT-SALES', parentMenuId: MENU.REPORT },
  { menuId: MENU.REPORT_PURCHASE, name: 'REPORT-PURCHASE', parentMenuId: MENU.REPORT },
  { menuId: MENU.REPORT_PRODUCT, name: 'REPORT-PRODUCT', parentMenuId: MENU.REPORT },
  { menuId: MENU.REPORT_ASSET, name: 'REPORT-ASSET', parentMenuId: MENU.REPORT },
  { menuId: MENU.REPORT_EXCHANGE, name: 'REPORT-EXCHANGE', parentMenuId: MENU.REPORT },
  { menuId: MENU.REPORT_BANK, name: 'REPORT-BANK', parentMenuId: MENU.REPORT },
  { menuId: MENU.REPORT_TAX, name: 'REPORT-TAX', parentMenuId: MENU.REPORT },
  { menuId: MENU.BNC, name: 'BANK-N-CASH' },
  { menuId: MENU.TRF_MONEY, name: 'TRANSFER-MONEY', parentMenuId: MENU.BNC },
  { menuId: MENU.RCV_MONEY, name: 'RECEIVE-MONEY', parentMenuId: MENU.BNC },
  { menuId: MENU.SEND_MONEY, name: 'SEND-MONEY', parentMenuId: MENU.BNC },
  { menuId: MENU.BUDGET, name: 'BUDGET' },
  { menuId: MENU.BUDGET_IMB, name: 'BUDGET-IMB', parentMenuId: MENU.BUDGET },
  { menuId: MENU.BUDGET_ISB, name: 'BUDGET-ISB', parentMenuId: MENU.BUDGET },
  { menuId: MENU.PURCHASE, name: 'PURCHASE' },
  { menuId: MENU.PURCHASE_OFFER, name: 'PURCHASE-OFFER', parentMenuId: MENU.PURCHASE },
  { menuId: MENU.PURCHASE_ORDER, name: 'PURCHASE-ORDER', parentMenuId: MENU.PURCHASE },
  { menuId: MENU.PURCHASE_SHIP, name: 'PURCHASE-SHIP', parentMenuId: MENU.PURCHASE },
  { menuId: MENU.PURCHASE_BILL, name: 'PURCHASE-BILL', parentMenuId: MENU.PURCHASE },
  { menuId: MENU.PURCHASE_RTRN, name: 'PURCHASE-RTRN', parentMenuId: MENU.PURCHASE },
  { menuId: MENU.PURCHASE_RQST, name: 'PURCHASE-RQST', parentMenuId: MENU.PURCHASE },
  { menuId: MENU.PURCHASE_IF, name: 'PURCHASE-IF', parentMenuId: MENU.PURCHASE },
  { menuId: MENU.SALES, name: 'SALES' },
  { menuId: MENU.SALES_ORDER, name: 'SALES-ORDER', parentMenuId: MENU.SALES },
  { menuId: MENU.SALES_SHIP, name: 'SALES-SHIP', parentMenuId: MENU.SALES },
  { menuId: MENU.SALES_BILL, name: 'SALES-BILL', parentMenuId: MENU.SALES },
  { menuId: MENU.SALES_RTRN, name: 'SALES-RTRN', parentMenuId: MENU.SALES },
  { menuId: MENU.SALES_IF, name: 'SALES-IF', parentMenuId: MENU.SALES },
  { menuId: MENU.COST, name: 'COST' },
  { menuId: MENU.CONTACT, name: 'CONTACT' },
  { menuId: MENU.STOCK, name: 'STOCK' },
  { menuId: MENU.STOCK_GOODS, name: 'STOCK-GOODS', parentMenuId: MENU.STOCK },
  { menuId: MENU.STOCK_WAREHOUSE, name: 'STOCK-WAREHOUSE', parentMenuId: MENU.STOCK },
  { menuId: MENU.STOCK_PRICE, name: 'STOCK-PRICE', parentMenuId: MENU.STOCK },
  { menuId: MENU.PRODUCT, name: 'PRODUCT' },
  { menuId: MENU.PRODUCT_BOM, name: 'PRODUCT-BOM', parentMenuId: MENU.PRODUCT },
  { menuId: MENU.PRODUCT_WO, name: 'PRODUCT-WO', parentMenuId: MENU.PRODUCT },
  { menuId: MENU.ASSET, name: 'ASSET' },
  { menuId: MENU.GENLEDGER, name: 'GENLEDGER' },
  { menuId: MENU.SETTING, name: 'SETTING' },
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
