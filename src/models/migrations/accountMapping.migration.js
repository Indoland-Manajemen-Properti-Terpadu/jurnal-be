/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const { AccountMapping } = require('../../modules/setting/setting.model');
const { Account } = require('../../modules/account/account.model');
const { Site } = require('../site.model');

const defaultMappings = [
  // Penjualan
  { key: 'sales_revenue', label: 'Pendapatan Penjualan', group: 'sales', isDebit: false, accountNumber: '4-10000' },
  { key: 'sales_discount', label: 'Diskon Penjualan', group: 'sales', isDebit: true, accountNumber: '4-30000' },
  { key: 'sales_return', label: 'Retur Penjualan', group: 'sales', isDebit: true, accountNumber: '4-30001' },
  { key: 'sales_shipping', label: 'Pengiriman Penjualan', group: 'sales', isDebit: true, accountNumber: '5-10005' },
  { key: 'sales_advance_payment', label: 'Pembayaran di Muka', group: 'sales', isDebit: false, accountNumber: '2-20000' },
  {
    key: 'sales_unbilled_revenue',
    label: 'Penjualan Belum Ditagih',
    group: 'sales',
    isDebit: false,
    accountNumber: '2-30006',
  },
  {
    key: 'sales_unbilled_receivable',
    label: 'Piutang Belum Ditagih',
    group: 'sales',
    isDebit: true,
    accountNumber: '1-10200',
  },
  { key: 'sales_tax_payable', label: 'Hutang Pajak Penjualan', group: 'sales', isDebit: false, accountNumber: '2-50006' },
  // Pembelian
  { key: 'purchase_cogs', label: 'Pembelian (COGS)', group: 'purchase', isDebit: true, accountNumber: '5-10000' },
  { key: 'purchase_shipping', label: 'Pengiriman Pembelian', group: 'purchase', isDebit: true, accountNumber: '5-10005' },
  {
    key: 'purchase_advance_payment',
    label: 'Uang Muka Pembelian',
    group: 'purchase',
    isDebit: true,
    accountNumber: '1-10403',
  },
  {
    key: 'purchase_unbilled_payable',
    label: 'Hutang Belum Ditagih',
    group: 'purchase',
    isDebit: false,
    accountNumber: '2-40000',
  },
  { key: 'purchase_tax', label: 'Pajak Pembelian', group: 'purchase', isDebit: true, accountNumber: '1-10407' },
  // AR/AP
  { key: 'accounts_receivable', label: 'Piutang Usaha', group: 'ar_ap', isDebit: true, accountNumber: '1-10100' },
  { key: 'accounts_payable', label: 'Hutang Usaha', group: 'ar_ap', isDebit: false, accountNumber: '2-10000' },
  // Persediaan
  { key: 'inventory', label: 'Persediaan', group: 'inventory', isDebit: true, accountNumber: '1-10300' },
  { key: 'inventory_general', label: 'Persediaan Umum', group: 'inventory', isDebit: true, accountNumber: '1-10300' },
  { key: 'inventory_damaged', label: 'Persediaan Rusak', group: 'inventory', isDebit: true, accountNumber: '8-10001' },
  { key: 'inventory_production', label: 'Persediaan Produksi', group: 'inventory', isDebit: true, accountNumber: '1-10300' },
  // Lainnya
  { key: 'default_deposit_account', label: 'Kas Utama', group: 'other', isDebit: true, accountNumber: '1-10001' },
  { key: 'opening_balance_equity', label: 'Ekuitas Saldo Awal', group: 'other', isDebit: false, accountNumber: '3-10000' },
  { key: 'retained_earnings', label: 'Laba Ditahan', group: 'other', isDebit: false, accountNumber: '3-10002' },
  { key: 'fixed_asset', label: 'Aset Tetap', group: 'other', isDebit: true, accountNumber: '1-20000' },
];

const migrate = async () => {
  try {
    console.log('Start migration Account Mappings...');
    const sites = await Site.find();

    for (const site of sites) {
      for (const mapping of defaultMappings) {
        const existing = await AccountMapping.findOne({ key: mapping.key, site: site._id });
        if (!existing) {
          const account = await Account.findOne({ accountNumber: mapping.accountNumber, site: site._id });
          await AccountMapping.create({
            site: site._id,
            key: mapping.key,
            label: mapping.label,
            group: mapping.group,
            isDebit: mapping.isDebit,
            account: account ? account._id : null,
          });
          console.log(`  Account mapping "${mapping.label}" -> ${account ? account.name : 'null'} (site: ${site.name})`);
        }
      }
    }

    console.log('End migration Account Mappings');
  } catch (e) {
    console.error('Error migrating account mappings:', e);
  }
};

module.exports = { migrate };
