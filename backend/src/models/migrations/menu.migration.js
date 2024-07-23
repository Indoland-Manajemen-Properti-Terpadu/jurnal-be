const { Menu } = require('../index');

const data = [
  { menuId: 'JP-REPORT', name: 'REPORT' },
  { menuId: 'JP-REPORT-BGR', name: 'REPORT-BGR' },
  { menuId: 'JP-REPORT-SALES', name: 'REPORT-SALES' },
  { menuId: 'JP-REPORT-PURCHASE', name: 'REPORT-PURCHASE' },
  { menuId: 'JP-REPORT-PRODUCT', name: 'REPORT-PRODUCT' },
  { menuId: 'JP-REPORT-ASSET', name: 'REPORT-ASSET' },
  { menuId: 'JP-REPORT-EXCHANGE', name: 'REPORT-EXCHANGE' },
  { menuId: 'JP-REPORT-BANK', name: 'REPORT-BANK' },
  { menuId: 'JP-REPORT-TAX', name: 'REPORT-TAX' },
  { menuId: 'JP-BNC', name: 'BNC' },
  { menuId: 'JP-BUDGET', name: 'BUDGET' },
  { menuId: 'JP-PURCHASE', name: 'PURCHASE' },
  { menuId: 'JP-PURCHASE-SALE', name: 'PURCHASE-SALE' },
  { menuId: 'JP-PURCHASE-PURCHASE', name: 'PURCHASE-PURCHASE' },
  { menuId: 'JP-COST', name: 'COST' },
  { menuId: 'JP-CONTACT', name: 'CONTACT' },
  { menuId: 'JP-STOCK', name: 'STOCK' },
  { menuId: 'JP-STOCK-GOODS', name: 'STOCK-GOODS' },
  { menuId: 'JP-STOCK-WAREHOUSE', name: 'STOCK-WAREHOUSE' },
  { menuId: 'JP-STOCK-PRICE', name: 'STOCK-PRICE' },
  { menuId: 'JP-PRODUCT', name: 'PRODUCT' },
  { menuId: 'JP-PRODUCT-BOM', name: 'PRODUCT-BOM' },
  { menuId: 'JP-PRODUCK-WO', name: 'PRODUCK-WO' },
  { menuId: 'JP-ASSET', name: 'ASSET' },
  { menuId: 'JP-GENLEDGER', name: 'GENLEDGER' },
  { menuId: 'JP-SETTING', name: 'SETTING' },
];

const migrate = async () => {
  await Menu.deleteMany({ menuId: { $in: data.map((d) => d.menuId) } });
  await Menu.create(data);
};

module.exports = migrate;
