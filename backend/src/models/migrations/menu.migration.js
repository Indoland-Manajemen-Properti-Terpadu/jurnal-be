const { Menu } = require('../index');

const data = [
  { menuId: 'JP-REPORT', name: 'REPORT' },
  { menuId: 'JP-REPORT-BGR', name: 'REPORT-BGR', parentMenuId: 'JP-REPORT' },
  { menuId: 'JP-REPORT-SALES', name: 'REPORT-SALES', parentMenuId: 'JP-REPORT' },
  { menuId: 'JP-REPORT-PURCHASE', name: 'REPORT-PURCHASE', parentMenuId: 'JP-REPORT' },
  { menuId: 'JP-REPORT-PRODUCT', name: 'REPORT-PRODUCT', parentMenuId: 'JP-REPORT' },
  { menuId: 'JP-REPORT-ASSET', name: 'REPORT-ASSET', parentMenuId: 'JP-REPORT' },
  { menuId: 'JP-REPORT-EXCHANGE', name: 'REPORT-EXCHANGE', parentMenuId: 'JP-REPORT' },
  { menuId: 'JP-REPORT-BANK', name: 'REPORT-BANK', parentMenuId: 'JP-REPORT' },
  { menuId: 'JP-REPORT-TAX', name: 'REPORT-TAX', parentMenuId: 'JP-REPORT' },
  { menuId: 'JP-BNC', name: 'BNC' },
  { menuId: 'JP-BUDGET', name: 'BUDGET' },
  { menuId: 'JP-PURCHASE', name: 'PURCHASE' },
  { menuId: 'JP-PURCHASE-SALE', name: 'PURCHASE-SALE', parentMenuId: 'JP-PURCHASE' },
  { menuId: 'JP-PURCHASE-PURCHASE', name: 'PURCHASE-PURCHASE', parentMenuId: 'JP-PURCHASE' },
  { menuId: 'JP-COST', name: 'COST' },
  { menuId: 'JP-CONTACT', name: 'CONTACT' },
  { menuId: 'JP-STOCK', name: 'STOCK' },
  { menuId: 'JP-STOCK-GOODS', name: 'STOCK-GOODS', parentMenuId: 'JP-STOCK' },
  { menuId: 'JP-STOCK-WAREHOUSE', name: 'STOCK-WAREHOUSE', parentMenuId: 'JP-STOCK' },
  { menuId: 'JP-STOCK-PRICE', name: 'STOCK-PRICE', parentMenuId: 'JP-STOCK' },
  { menuId: 'JP-PRODUCT', name: 'PRODUCT' },
  { menuId: 'JP-PRODUCT-BOM', name: 'PRODUCT-BOM', parentMenuId: 'JP-PRODUCT' },
  { menuId: 'JP-PRODUCT-WO', name: 'PRODUCT-WO', parentMenuId: 'JP-PRODUCT' },
  { menuId: 'JP-ASSET', name: 'ASSET' },
  { menuId: 'JP-GENLEDGER', name: 'GENLEDGER' },
  { menuId: 'JP-SETTING', name: 'SETTING' },
];

const migrate = async () => {
  await Menu.deleteMany({ menuId: { $in: data.map((d) => d.menuId) } });
  await Menu.create(data);
};

module.exports = { migrate, data };
