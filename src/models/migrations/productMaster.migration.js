/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const { Site } = require('../site.model');
const { Product } = require('../../modules/product/product.model');
const { ProductCategory } = require('../../modules/productCategory/productCategory.model');
const { Unit } = require('../../modules/unit/unit.model');
const { AccountMapping } = require('../../modules/setting/setting.model');
const { Account } = require('../../modules/account/account.model');
const { Tax } = require('../../modules/tax/tax.model');

const defaultProducts = [
  {
    name: 'Air',
    categoryName: 'Utility',
    external_code: 'water_utility',
    unitName: 'm3',
    salesAccountNumber: '4-10003',
    purchaseAccountNumber: '5-10002',
    accountReceivableNumber: '1-10103',
    accountPayableNumber: '2-20200',
  },
  {
    name: 'Listrik',
    categoryName: 'Utility',
    external_code: 'electric_utility',
    unitName: 'kWh',
    salesAccountNumber: '4-10002',
    purchaseAccountNumber: '5-10001',
    accountReceivableNumber: '1-10104',
    accountPayableNumber: '2-20200',
  },
  {
    name: 'Service charge',
    categoryName: 'IPL',
    external_code: 'ipl_sc',
    unitName: 'Bulan',
    salesAccountNumber: '4-10001',
    purchaseAccountNumber: null,
    accountReceivableNumber: '1-10101',
    accountPayableNumber: null,
  },
  {
    name: 'Sinking Fund',
    categoryName: 'IPL',
    external_code: 'ipl_sf',
    unitName: 'Bulan',
    salesAccountNumber: '2-30000',
    purchaseAccountNumber: null,
    accountReceivableNumber: '1-10102',
    accountPayableNumber: null,
  },
  {
    name: 'Installment',
    categoryName: 'Other',
    external_code: 'installment',
    unitName: 'Bulan',
    salesAccountNumber: null,
    purchaseAccountNumber: null,
    accountReceivableNumber: null,
    accountPayableNumber: null,
  },
];

const migrate = async () => {
  try {
    console.log('Start migration Product Master...');
    const sites = await Site.find();

    for (const site of sites) {
      console.log(`Processing site: ${site.name} (${site._id})`);

      const salesTaxMapping = await AccountMapping.findOne({
        key: 'sales_tax_payable',
        site: site._id,
      });
      const purchaseTaxMapping = await AccountMapping.findOne({
        key: 'purchase_tax',
        site: site._id,
      });

      // Coba cari Tax berdasarkan mapped account, atau biarkan null jika tidak ada
      let salesTaxId = null;
      if (salesTaxMapping && salesTaxMapping.account) {
        const tax = await Tax.findOne({
          site: site._id,
          salesAccount: salesTaxMapping.account,
        });
        if (tax) salesTaxId = tax._id;
      }

      let purchaseTaxId = null;
      if (purchaseTaxMapping && purchaseTaxMapping.account) {
        const tax = await Tax.findOne({
          site: site._id,
          purchaseAccount: purchaseTaxMapping.account,
        });
        if (tax) purchaseTaxId = tax._id;
      }

      for (const prodDef of defaultProducts) {
        // 2. Buat atau temukan Category
        let category = await ProductCategory.findOne({
          name: prodDef.categoryName,
          site: site._id,
        });
        if (!category) {
          category = await ProductCategory.create({
            site: site._id,
            name: prodDef.categoryName,
            description: `Kategori untuk ${prodDef.categoryName}`,
            isActive: true,
          });
          console.log(`  Created Category "${category.name}"`);
        }

        // Cari specific accounts
        let specificSalesAccount = null;
        if (prodDef.salesAccountNumber) {
          const acc = await Account.findOne({
            accountNumber: prodDef.salesAccountNumber,
            site: site._id,
          });
          if (acc) specificSalesAccount = acc._id;
        }

        let specificPurchaseAccount = null;
        if (prodDef.purchaseAccountNumber) {
          const acc = await Account.findOne({
            accountNumber: prodDef.purchaseAccountNumber,
            site: site._id,
          });
          if (acc) specificPurchaseAccount = acc._id;
        }

        let specificAccountReceivable = null;
        if (prodDef.accountReceivableNumber) {
          const acc = await Account.findOne({
            accountNumber: prodDef.accountReceivableNumber,
            site: site._id,
          });
          if (acc) specificAccountReceivable = acc._id;
        }

        let specificAccountPayable = null;
        if (prodDef.accountPayableNumber) {
          const acc = await Account.findOne({
            accountNumber: prodDef.accountPayableNumber,
            site: site._id,
          });
          if (acc) specificAccountPayable = acc._id;
        }

        let unitDoc = null;
        if (prodDef.unitName) {
          unitDoc = await Unit.findOne({ site: site._id, name: prodDef.unitName });
          if (!unitDoc) {
            unitDoc = await Unit.create({
              site: site._id,
              name: prodDef.unitName,
              description: prodDef.unitName,
            });
            console.log(`  Created Unit "${prodDef.unitName}"`);
          }
        }

        // 3. Buat atau temukan Product
        const existingProduct = await Product.findOne({
          name: prodDef.name,
          site: site._id,
        });
        if (!existingProduct) {
          await Product.create({
            site: site._id,
            productCategory: category._id,
            unit: unitDoc ? unitDoc._id : null,
            name: prodDef.name,
            external_code: prodDef.external_code,
            productType: 'service', // produk bawaan (utilitas, IPL, cicilan) adalah jasa
            buyingInfo: {
              isPurchased: true,
              unitPrice: 0,
              purchaseAccount: specificPurchaseAccount,
              purchaseTax: purchaseTaxId,
              accountPayable: specificAccountPayable,
            },
            sellingInfo: {
              isSold: true,
              unitPrice: 0,
              salesAccount: specificSalesAccount,
              salesTax: salesTaxId,
              accountReceivable: specificAccountReceivable,
            },
            inventoryInfo: {
              isTracked: false,
              inventoryAccount: null,
              minStock: 0,
            },
          });
          console.log(`  Created Product "${prodDef.name}" (Category: ${category.name})`);
        } else {
          let updated = false;
          if (!existingProduct.external_code) {
            existingProduct.external_code = prodDef.external_code;
            updated = true;
          }
          if (!existingProduct.unit && unitDoc) {
            existingProduct.unit = unitDoc._id;
            updated = true;
          }
          if (updated) {
            await existingProduct.save();
            console.log(`  Updated Product "${prodDef.name}" with external_code / unit`);
          } else {
            console.log(`  Product "${prodDef.name}" already exists, skipping...`);
          }
        }
      }
    }

    console.log('End migration Product Master');
  } catch (e) {
    console.error('Error migrating product master:', e);
  }
};

module.exports = {
  migrate,
};
