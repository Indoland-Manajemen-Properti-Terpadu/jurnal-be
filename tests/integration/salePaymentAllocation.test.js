const fs = require('fs');
const path = require('path');
const setupTestDB = require('../utils/setupTestDB');
const { Site } = require('../../src/models/site.model');
const { Account } = require('../../src/modules/account/account.model');
const { AccountMapping } = require('../../src/modules/setting/setting.model');
const { PaymentMethod } = require('../../src/modules/paymentMethod/paymentMethod.model');
const { Contact } = require('../../src/modules/contact/contact.model');
const { Product } = require('../../src/modules/product/product.model');
const { Sale } = require('../../src/modules/sale/sale.model');
const { SalePayment } = require('../../src/modules/salePayment/salePayment.model');
const { PendingChange } = require('../../src/modules/pendingChange/pendingChange.model');
const { SALE_STATUS } = require('../../src/modules/sale/sale.constant');
const { PENDING_CHANGE_STATUS, PENDING_CHANGE_TYPE } = require('../../src/modules/pendingChange/pendingChange.constant');
const salePaymentService = require('../../src/modules/salePayment/salePayment.service');
const pendingChangeService = require('../../src/modules/pendingChange/pendingChange.service');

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

describe('Sale payment allocation (installment)', () => {
  let site;
  let bankAccount;
  let arAccount;
  let customer;
  let iplProduct;
  let waterProduct;

  const createSale = async (externalId, transactionDate, items, extra = {}) => {
    const total = items.reduce((acc, it) => acc + it.amount, 0);
    return Sale.create({
      site: site._id,
      customer: customer._id,
      externalId,
      transactionNumber: `INV-${externalId}`,
      transactionDate,
      dueDate: transactionDate,
      items: items.map((it) => ({
        product: it.product._id,
        quantity: 1,
        unitPrice: it.amount,
        amount: it.amount,
        accountReceivable: arAccount._id,
      })),
      subtotal: total,
      total,
      finalAmount: total,
      remainingAmount: total,
      status: SALE_STATUS.SENT,
      ...extra,
    });
  };

  const requestAllocation = (overrides = {}) =>
    salePaymentService.createExternalSaleAllocationPayment({
      site: site._id.toString(),
      sales: ['101', '102', '103'],
      amount: 250000,
      paymentMethod: '2',
      paymentDate: new Date('2026-10-20'),
      memo: 'Cicilan Rev 1',
      idempotencyKey: 'inst-alloc-200-1',
      ...overrides,
    });

  beforeEach(async () => {
    site = await Site.create({ name: 'Test Site' });
    bankAccount = await Account.create({ site: site._id, name: 'Bank BCA', accountNumber: '1-10004' });
    arAccount = await Account.create({ site: site._id, name: 'Piutang Usaha', accountNumber: '1-10101' });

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
        key: 'default_deposit_account',
        label: 'Kas',
        group: 'other',
        account: bankAccount._id,
        isDebit: true,
      },
    ]);

    await PaymentMethod.create({
      site: site._id,
      name: 'BCA Virtual Account (API)',
      external_id: '2',
      adminFee: 0,
      defaultAccount: bankAccount._id,
    });

    customer = await Contact.create({ site: site._id, displayName: 'Unit A-1', contactNumber: `C-${Date.now()}` });
    iplProduct = await Product.create({ site: site._id, name: 'IPL', external_code: 'ipl_sc' });
    waterProduct = await Product.create({ site: site._id, name: 'Air', external_code: 'water_utility' });

    // Three outstanding invoices (oldest first): 100k, 150k, 200k
    await createSale('101', new Date('2026-06-01'), [
      { product: iplProduct, amount: 60000 },
      { product: waterProduct, amount: 40000 },
    ]);
    await createSale('102', new Date('2026-07-01'), [
      { product: iplProduct, amount: 90000 },
      { product: waterProduct, amount: 60000 },
    ]);
    await createSale('103', new Date('2026-08-01'), [{ product: iplProduct, amount: 200000 }]);
  });

  test('allocates the installment amount to the oldest sales first', async () => {
    const pendingChange = await requestAllocation();
    expect(pendingChange.type).toBe(PENDING_CHANGE_TYPE.SALE_PAYMENT_ALLOCATION);

    const approved = await pendingChangeService.approvePendingChange(pendingChange._id, site._id);
    expect(approved.status).toBe(PENDING_CHANGE_STATUS.APPROVED);
    expect(approved.payload.unallocatedAmount).toBe(0);
    expect(approved.payload.allocations.map((a) => [a.externalId, a.amount])).toEqual([
      ['101', 100000],
      ['102', 150000],
    ]);

    const [sale101, sale102, sale103] = await Promise.all(
      ['101', '102', '103'].map((externalId) => Sale.findOne({ externalId, site: site._id }))
    );
    expect(sale101.status).toBe(SALE_STATUS.PAID);
    expect(sale102.status).toBe(SALE_STATUS.PAID);
    expect(sale103.status).toBe(SALE_STATUS.SENT);
    expect(sale103.remainingAmount).toBe(200000);

    const payments = await SalePayment.find({ site: site._id });
    expect(payments).toHaveLength(2);
    payments.forEach((p) => expect(p.paymentMethod._id || p.paymentMethod).toBeDefined());

    const bank = await Account.findById(bankAccount._id);
    expect(bank.amount).toBe(250000);
  });

  test('splits a partial allocation across the sale items without explicit items', async () => {
    const pendingChange = await requestAllocation({ amount: 150000, idempotencyKey: 'inst-alloc-200-2' });
    const approved = await pendingChangeService.approvePendingChange(pendingChange._id, site._id);

    expect(approved.payload.allocations.map((a) => [a.externalId, a.amount])).toEqual([
      ['101', 100000],
      ['102', 50000],
    ]);

    const sale102 = await Sale.findOne({ externalId: '102', site: site._id });
    expect(sale102.status).toBe(SALE_STATUS.PARTIAL_PAID);
    expect(sale102.remainingAmount).toBe(100000);
    // Water is paid before service charge
    expect(sale102.items.map((it) => it.paidAmount)).toEqual([0, 50000]);
  });

  test('pays items by priority: electricity, water, service charge, sinking fund, then late fee', async () => {
    const electricProduct = await Product.create({ site: site._id, name: 'Listrik', external_code: 'electric_utility' });
    const sinkingProduct = await Product.create({ site: site._id, name: 'Sinking Fund', external_code: 'ipl_sf' });
    await createSale(
      '104',
      new Date('2026-05-01'),
      [
        { product: sinkingProduct, amount: 20000 },
        { product: iplProduct, amount: 30000 },
        { product: waterProduct, amount: 40000 },
        { product: electricProduct, amount: 50000 },
      ],
      { lateFeeAmount: 10000, remainingAmount: 150000 }
    );

    // 50k electricity + 40k water + 25k service charge
    const pendingChange = await requestAllocation({
      sales: ['104'],
      amount: 115000,
      idempotencyKey: 'inst-alloc-200-5',
    });
    const approved = await pendingChangeService.approvePendingChange(pendingChange._id, site._id);
    expect(approved.payload.unallocatedAmount).toBe(0);

    const sale104 = await Sale.findOne({ externalId: '104', site: site._id });
    // items: [sinking fund, service charge, water, electricity]
    expect(sale104.items.map((it) => it.paidAmount)).toEqual([0, 25000, 40000, 50000]);
    expect(sale104.lateFeePaidAmount || 0).toBe(0);
  });

  test('records any amount left after all sales are paid as unallocated', async () => {
    const pendingChange = await requestAllocation({ amount: 500000, idempotencyKey: 'inst-alloc-200-3' });
    const approved = await pendingChangeService.approvePendingChange(pendingChange._id, site._id);

    expect(approved.payload.allocations).toHaveLength(3);
    expect(approved.payload.unallocatedAmount).toBe(50000);
  });

  test('returns the existing pending change for a repeated idempotency key', async () => {
    const first = await requestAllocation();
    const second = await requestAllocation();

    expect(second._id.toString()).toBe(first._id.toString());
    expect(await PendingChange.countDocuments({ type: PENDING_CHANGE_TYPE.SALE_PAYMENT_ALLOCATION })).toBe(1);
  });

  test('rejects unknown sales', async () => {
    await expect(requestAllocation({ sales: ['101', '999'] })).rejects.toThrow('Sale not found: 999');
  });
});
