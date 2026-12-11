const fs = require('fs');
const path = require('path');
const setupTestDB = require('../utils/setupTestDB');
const { Site } = require('../../src/models/site.model');
const { Account } = require('../../src/modules/account/account.model');
const { AccountMapping } = require('../../src/modules/setting/setting.model');
const { Contact } = require('../../src/modules/contact/contact.model');
const { Product } = require('../../src/modules/product/product.model');
const { Sale } = require('../../src/modules/sale/sale.model');
const { JournalTransaction } = require('../../src/modules/journal/journal.model');
const saleService = require('../../src/modules/sale/sale.service');
const journalService = require('../../src/modules/journal/journal.service');
const { API_ACTOR } = require('../../src/constant/actor');

// Register every module model so autopopulate refs resolve
const modulesDir = path.join(__dirname, '../../src/modules');
fs.readdirSync(modulesDir).forEach((dir) => {
  const moduleDir = path.join(modulesDir, dir);
  if (!fs.statSync(moduleDir).isDirectory()) return;
  fs.readdirSync(moduleDir)
    .filter((file) => file.endsWith('.model.js'))
    // eslint-disable-next-line global-require, import/no-dynamic-require
    .forEach((file) => require(path.join(moduleDir, file)));
});

setupTestDB();

describe('Sale create with externalId (external system sync)', () => {
  let site;
  let customer;
  let product;

  const payload = (overrides = {}) => ({
    site: site._id.toString(),
    externalId: '9001',
    customer: customer._id.toString(),
    transactionNumber: 'LEASE/2026/000001',
    transactionDate: new Date('2026-10-01'),
    dueDate: new Date('2026-10-15'),
    items: [{ product: product._id.toString(), quantity: 1, unitPrice: 1000000 }],
    ...overrides,
  });

  beforeAll(async () => {
    await Sale.init();
  });

  beforeEach(async () => {
    site = await Site.create({ name: 'Test Site' });
    const arAccount = await Account.create({ site: site._id, name: 'Piutang Usaha', accountNumber: '1-10101' });
    const revenueAccount = await Account.create({ site: site._id, name: 'Pendapatan Sewa', accountNumber: '4-10101' });
    await AccountMapping.create([
      {
        site: site._id,
        key: 'accounts_receivable',
        label: 'Piutang Usaha',
        group: 'ar_ap',
        account: arAccount._id,
        isDebit: true,
      },
      {
        site: site._id,
        key: 'sales_revenue',
        label: 'Pendapatan',
        group: 'sales',
        account: revenueAccount._id,
        isDebit: false,
      },
    ]);
    customer = await Contact.create({ site: site._id, displayName: 'Unit A-1', contactNumber: `C-${Date.now()}` });
    product = await Product.create({ site: site._id, name: 'Sewa', external_code: 'lease_rent' });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('creates the sale together with its journal', async () => {
    const sale = await saleService.createSale(payload(), API_ACTOR);

    expect(sale.externalId).toBe('9001');
    expect(sale.items[0].journalTransaction).toBeTruthy();
    expect(await JournalTransaction.countDocuments({ site: site._id })).toBe(1);
  });

  test('is idempotent: the same externalId returns the existing sale without a second journal', async () => {
    const first = await saleService.createSale(payload(), API_ACTOR);
    const second = await saleService.createSale(payload({ transactionNumber: 'LEASE/2026/000002' }), API_ACTOR);

    expect(second._id.toString()).toBe(first._id.toString());
    expect(await Sale.countDocuments({ site: site._id })).toBe(1);
    expect(await JournalTransaction.countDocuments({ site: site._id })).toBe(1);
  });

  test('rolls the sale back when the journal cannot be created', async () => {
    jest.spyOn(journalService, 'createJournalTransaction').mockRejectedValue(new Error('journal failed'));

    await expect(saleService.createSale(payload(), API_ACTOR)).rejects.toThrow('journal failed');
    expect(await Sale.countDocuments({ site: site._id })).toBe(0);
  });

  test('unique index rejects a second sale with the same externalId on the same site', async () => {
    const base = {
      site: site._id,
      customer: customer._id,
      externalId: '9001',
      transactionDate: new Date(),
      dueDate: new Date(),
    };
    const item = { product: product._id, quantity: 1, unitPrice: 1, amount: 1 };
    await Sale.create({ ...base, transactionNumber: 'A', items: [item], finalAmount: 1, remainingAmount: 1 });

    await expect(
      Sale.create({ ...base, transactionNumber: 'B', items: [item], finalAmount: 1, remainingAmount: 1 })
    ).rejects.toMatchObject({ code: 11000 });
  });
});
