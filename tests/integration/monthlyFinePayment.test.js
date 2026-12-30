const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { Site } = require('../../src/models/site.model');
const { Account } = require('../../src/modules/account/account.model');
const { AccountMapping } = require('../../src/modules/setting/setting.model');
const { Contact } = require('../../src/modules/contact/contact.model');
const { Product } = require('../../src/modules/product/product.model');
const { Sale } = require('../../src/modules/sale/sale.model');
const { SalePayment } = require('../../src/modules/salePayment/salePayment.model');
const { PendingChange } = require('../../src/modules/pendingChange/pendingChange.model');
const { JournalTransaction } = require('../../src/modules/journal/journal.model');
const { CategoryAccount } = require('../../src/modules/categoryAccount/categoryAccount.model');
const { AccountingPeriod } = require('../../src/modules/accountingPeriod/accountingPeriod.model');
const payments = require('../../src/modules/salePayment/salePayment.service');
const pending = require('../../src/modules/pendingChange/pendingChange.service');
const sales = require('../../src/modules/sale/sale.service');
const receivables = require('../../src/modules/sale/sale.receivables');
const agingReport = require('../../src/modules/agingReport/agingReport.service');
const { getReceivableSummaryReport } = require('../../src/modules/agingReport/agingReport.today');
const journals = require('../../src/modules/journal/journal.service');
const { API_ACTOR } = require('../../src/constant/actor');

const modulesDir = path.join(__dirname, '../../src/modules');
fs.readdirSync(modulesDir).forEach((dir) => {
  const moduleDir = path.join(modulesDir, dir);
  if (!fs.statSync(moduleDir).isDirectory()) return;
  fs.readdirSync(moduleDir)
    .filter((file) => file.endsWith('.model.js'))
    .forEach((file) => {
      // eslint-disable-next-line global-require, import/no-dynamic-require
      require(path.join(moduleDir, file));
    });
});

const replicaSuite = process.env.MONTHLY_FINE_TEST_URL ? describe : describe.skip;
replicaSuite('monthly fine payment transactions', () => {
  let site;
  let product;
  let customer;
  let receivable;
  const payload = (key, amount, fine, items = []) => ({
    site: String(site._id),
    sale: '101',
    paymentDate: new Date('2026-12-21'),
    idempotencyKey: key,
    amount,
    lateFeeAmount: fine,
    items,
  });
  const invoice = async (overrides = {}) =>
    Sale.create({
      site: site._id,
      customer: customer._id,
      externalId: '101',
      transactionNumber: 'INV-101',
      transactionDate: new Date('2026-12-01'),
      dueDate: new Date('2026-12-10'),
      items: [{ product: product._id, quantity: 1, unitPrice: 1000000, amount: 1000000, accountReceivable: receivable._id }],
      subtotal: 1000000,
      total: 1000000,
      finalAmount: 1000000,
      paidAmount: 0,
      remainingAmount: 1000000,
      status: 'SENT',
      lateFeeRecognitionMode: 'ON_PAYMENT',
      ...overrides,
    });
  const submit = async (data) => {
    const change = await payments.createExternalSalePayment(data);
    await pending.approvePendingChange(change._id, site._id);
    return SalePayment.findOne({ site: site._id, idempotencyKey: data.idempotencyKey });
  };

  beforeAll(async () => {
    const uri = process.env.MONTHLY_FINE_TEST_URL;
    if (!uri.includes('/monthly_fine_test?')) throw new Error('Use a dedicated monthly_fine_test database');
    await mongoose.connect(uri);
    await SalePayment.init();
    await PendingChange.init();
  });
  beforeEach(async () => {
    await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
    site = await Site.create({ name: 'Monthly Fine Test' });
    const bank = await Account.create({ site: site._id, name: 'Bank', accountNumber: '1-10001' });
    receivable = await Account.create({ site: site._id, name: 'AR', accountNumber: '1-10101' });
    const feeAr = await Account.create({ site: site._id, name: 'Fine AR', accountNumber: '1-10102' });
    const revenue = await Account.create({ site: site._id, name: 'Fine Revenue', accountNumber: '4-10102' });
    await AccountMapping.create(
      [
        ['accounts_receivable', receivable, 'ar_ap'],
        ['default_deposit_account', bank, 'other'],
        ['late_fee_receivable', feeAr, 'ar_ap'],
        ['late_fee_revenue', revenue, 'sales'],
      ].map(([key, account, group]) => ({
        site: site._id,
        key,
        account: account._id,
        group,
        label: key,
        isDebit: key !== 'late_fee_revenue',
      }))
    );
    customer = await Contact.create({ site: site._id, displayName: 'Unit A', contactNumber: 'TEST-A' });
    product = await Product.create({ site: site._id, name: 'IPL', external_code: 'ipl_sc' });
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => mongoose.disconnect());

  test('pays the fine first, then principal, then settles the exact remaining components', async () => {
    await invoice();
    const first = await submit(payload('first', 50000, 50000));
    expect(first.recognizedLateFeeAmount).toBe(50000);
    expect(first.items).toHaveLength(0);
    await submit(payload('principal', 200000, 0, [{ productExternalCode: 'ipl_sc', amount: 200000 }]));
    await submit(payload('last', 850000, 50000, [{ productExternalCode: 'ipl_sc', amount: 800000 }]));
    const sale = await Sale.findOne({ site: site._id });
    expect(sale.lateFeeAmount).toBe(100000);
    expect(sale.lateFeePaidAmount).toBe(100000);
    expect(sale.remainingAmount).toBe(0);
    expect(sale.status).toBe('PAID');
    expect(await JournalTransaction.countDocuments({ site: site._id })).toBe(5);
  });

  test('keeps the receivables summary equal to the invoice balance after a fine is recognized on payment', async () => {
    // only accounts of the AR category are read from the ledger, as on a real site
    const category = await CategoryAccount.create({ name: 'Piutang', categoryID: 'AR', isDebit: true });
    await Account.updateMany({ site: site._id, name: { $in: ['AR', 'Fine AR'] } }, { category: category._id });
    const revenue = await Account.findOne({ site: site._id, name: 'Fine Revenue' });
    const issued = await invoice();
    await journals.createJournalTransaction(
      {
        site: site._id,
        transactionDate: new Date('2026-12-01'),
        sourceType: 'SALE',
        sourceId: issued._id,
        transactionDetail: [
          { account: receivable._id, debit: 1000000, credit: 0 },
          { account: revenue._id, debit: 0, credit: 1000000 },
        ],
      },
      null,
      API_ACTOR
    );
    await submit(payload('first', 50000, 50000));
    const sale = await Sale.findOne({ site: site._id });
    expect(sale.remainingAmount).toBe(1000000);
    const all = await sales.getReceivableSummary(site._id);
    expect(all.total).toEqual({ amount: 1000000, count: 1 });
    const december = await sales.getReceivableSummary(site._id, { startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(december.total).toEqual({ amount: 1000000, count: 1 });
    const november = await sales.getReceivableSummary(site._id, { startDate: '2026-11-01', endDate: '2026-11-30' });
    expect(november.total).toEqual({ amount: 0, count: 0 });
  });

  test('receivables cards follow the invoice balances when older data is not fully journaled', async () => {
    const category = await CategoryAccount.create({ name: 'Piutang', categoryID: 'AR', isDebit: true });
    await Account.updateMany({ site: site._id, name: { $in: ['AR', 'Fine AR'] } }, { category: category._id });
    const revenue = await Account.findOne({ site: site._id, name: 'Fine Revenue' });
    const issued = async (number, finalAmount, paidAmount, journaled) => {
      const sale = await invoice({
        externalId: number,
        transactionNumber: number,
        finalAmount,
        paidAmount,
        remainingAmount: finalAmount - paidAmount,
        status: finalAmount === paidAmount ? 'PAID' : 'SENT',
      });
      await journals.createJournalTransaction(
        {
          site: site._id,
          transactionDate: new Date('2026-12-01'),
          sourceType: 'SALE',
          sourceId: sale._id,
          transactionDetail: [
            { account: receivable._id, debit: journaled, credit: 0 },
            { account: revenue._id, debit: 0, credit: journaled },
          ],
        },
        null,
        API_ACTOR
      );
    };
    // a fine posted before journals carried their invoice: only the principal is linked
    await issued('LATE-FEE', 1100000, 0, 1000000);
    // imported with part of it already paid, without a payment record
    await issued('IMPORT-PART', 100000, 40000, 100000);
    await issued('IMPORT-PAID', 100000, 100000, 100000);

    const summary = await sales.getReceivableSummary(site._id);
    expect(summary.total).toEqual({ amount: 1160000, count: 2 });
    expect(summary.overdue).toMatchObject({ amount: 1160000, count: 2 });
    expect(summary.notDue).toEqual({ amount: 0, count: 0 });

    // the receivables page states the same position as the cards
    const overview = await receivables.getOverview(site._id);
    expect(overview.summary.total).toEqual({ amount: 1160000, count: 2 });
    const page = await receivables.getInvoices(site._id, { sortBy: 'remainingAmount', sortOrder: 'desc' });
    expect(page.data.map((row) => [row.transactionNumber, row.remainingAmount, row.paidAmount])).toEqual([
      ['LATE-FEE', 1100000, 0],
      ['IMPORT-PART', 60000, 40000],
    ]);
    expect((await receivables.getCustomers(site._id)).data[0]).toMatchObject({ total: 1160000, invoiceCount: 2 });
  });

  test('the aging report states the receivables total for older fines and imported paid amounts (PRO-192)', async () => {
    const category = await CategoryAccount.create({ name: 'Piutang', categoryID: 'AR', isDebit: true });
    await Account.updateMany({ site: site._id, name: { $in: ['AR', 'Fine AR'] } }, { category: category._id });
    const feeAr = await Account.findOne({ site: site._id, name: 'Fine AR' });
    const revenue = await Account.findOne({ site: site._id, name: 'Fine Revenue' });
    const post = (account, amount, transactionDate, description, source = {}) =>
      journals.createJournalTransaction(
        {
          site: site._id,
          transactionDate: new Date(transactionDate),
          ...source,
          transactionDetail: [
            { account: account._id, debit: amount, credit: 0, description },
            { account: revenue._id, debit: 0, credit: amount },
          ],
        },
        null,
        API_ACTOR
      );
    const fined = await invoice({
      transactionNumber: 'LATE-FEE',
      transactionDate: new Date('2026-07-11'),
      lateFeeAmount: 100000,
      finalAmount: 1100000,
      remainingAmount: 1100000,
    });
    await post(receivable, 1000000, '2026-07-11', 'Faktur', { sourceType: 'SALE', sourceId: fined._id });
    await post(feeAr, 100000, '2026-11-05', 'Penambahan Denda Keterlambatan Invoice LATE-FEE');
    const imported = (transactionNumber, paidAmount) =>
      invoice({
        externalId: transactionNumber,
        transactionNumber,
        transactionDate: new Date('2024-04-01'),
        isLegacy: true,
        initialPaidAmount: 40000,
        finalAmount: 100000,
        paidAmount,
        remainingAmount: 100000 - paidAmount,
        status: paidAmount === 100000 ? 'PAID' : 'SENT',
      });
    await imported('IMPORT-PART', 40000);
    const settled = await imported('IMPORT-PAID', 100000);
    await SalePayment.collection.insertOne({
      site: site._id,
      sale: settled._id,
      amount: 60000,
      paymentDate: new Date('2026-12-01'),
      deleted: false,
    });

    const siteId = String(site._id);
    const balances = (report) =>
      Object.fromEntries(
        report.rows.flatMap((row) => row.invoices).map((row) => [row.transactionNumber, row.remainingAmount])
      );
    const today = { 'LATE-FEE': 1100000, 'IMPORT-PART': 60000 };
    const full = await agingReport.getReport(siteId, 'receivable');
    const page = await getReceivableSummaryReport(siteId);
    expect(balances(full)).toEqual(today);
    expect(balances(page)).toEqual(today);
    expect(page.summary).toEqual(full.summary);
    expect(page.totals).toEqual(full.totals);
    expect(page.reconciliation).toMatchObject({ ledgerBalance: 1100000, difference: 60000 });
    expect(full.reconciliation).toMatchObject(page.reconciliation);
    expect((await receivables.getOverview(site._id)).summary.total).toEqual({ amount: 1160000, count: 2 });
    // before the fine and before the receipt
    expect(balances(await getReceivableSummaryReport(siteId, { asOf: '2026-10-31' }))).toEqual({
      'LATE-FEE': 1000000,
      'IMPORT-PART': 60000,
      'IMPORT-PAID': 60000,
    });
  });

  test('consumes legacy fine AR before recognizing new revenue', async () => {
    await invoice({
      lateFeeAmount: 100000,
      lateFeePaidAmount: 70000,
      finalAmount: 1100000,
      paidAmount: 70000,
      remainingAmount: 1030000,
    });
    const payment = await submit(payload('legacy', 50000, 50000));
    expect(payment.recognizedLateFeeAmount).toBe(20000);
    expect((await Sale.findOne({ site: site._id })).remainingAmount).toBe(1000000);
  });

  test('accepts a later fine payment after principal has been settled', async () => {
    await invoice({ status: 'PAID', paidAmount: 1000000, remainingAmount: 0 });
    const payment = await submit(payload('later', 50000, 50000));
    expect(payment.overpaymentAmount).toBe(0);
    expect((await Sale.findOne({ site: site._id })).remainingAmount).toBe(0);
  });

  test('deduplicates concurrent requests and rejects a changed snapshot', async () => {
    await invoice();
    const data = payload('retry', 50000, 50000);
    const [one, two] = await Promise.all([
      payments.createExternalSalePayment(data),
      payments.createExternalSalePayment(data),
    ]);
    expect(String(one._id)).toBe(String(two._id));
    await Promise.all([pending.approvePendingChange(one._id, site._id), pending.approvePendingChange(two._id, site._id)]);
    expect(await SalePayment.countDocuments({ site: site._id })).toBe(1);
    expect(await JournalTransaction.countDocuments({ site: site._id })).toBe(2);
    await expect(payments.createExternalSalePayment({ ...data, amount: 60000, lateFeeAmount: 60000 })).rejects.toMatchObject(
      { statusCode: 409 }
    );
  });

  test('cancels both linked journals without resurrecting the payment on retry', async () => {
    await invoice();
    const data = payload('cancelled', 50000, 50000);
    const payment = await submit(data);
    await payments.deleteSalePayment(payment._id, site._id, API_ACTOR, 'Payment cancelled in test');
    const sale = await Sale.findOne({ site: site._id });
    expect(sale.lateFeeAmount).toBe(0);
    expect(sale.lateFeePaidAmount).toBe(0);
    expect(sale.finalAmount).toBe(1000000);
    await payments.createExternalSalePayment(data);
    expect(await SalePayment.find({ site: site._id })).toHaveLength(0);
    expect(await SalePayment.collection.countDocuments({ site: site._id })).toBe(1);
  });

  test('rolls back recognition when the receipt journal fails', async () => {
    await invoice();
    const original = journals.createJournalTransaction;
    let calls = 0;
    jest.spyOn(journals, 'createJournalTransaction').mockImplementation((...args) => {
      calls += 1;
      if (calls === 2) throw new Error('receipt failed');
      return original(...args);
    });
    await expect(payments.createSalePayment(payload('failure', 50000, 50000), API_ACTOR)).rejects.toThrow('receipt failed');
    expect(await JournalTransaction.countDocuments({ site: site._id })).toBe(0);
    expect(await SalePayment.countDocuments({ site: site._id })).toBe(0);
    expect((await Sale.findOne({ site: site._id })).lateFeeAmount).toBe(0);
  });

  test('blocks payments in a locked period and stale daily fine approvals', async () => {
    const sale = await invoice();
    await AccountingPeriod.collection.insertOne({
      site: site._id,
      deleted: false,
      isActive: true,
      type: 'LOCK',
      name: 'Locked',
      startDate: new Date('2026-12-01'),
      endDate: new Date('2026-12-31'),
    });
    await expect(payments.createSalePayment(payload('locked', 50000, 50000), API_ACTOR)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect((await sales.syncLateFee('101', 100000, site._id)).noChange).toBe(true);
    const change = await PendingChange.create({
      site: site._id,
      type: 'FINE',
      referenceModel: 'Sale',
      referenceId: sale._id,
      payload: { newLateFeeAmount: 100000 },
    });
    await expect(pending.approvePendingChange(change._id, site._id)).rejects.toMatchObject({ statusCode: 409 });
  });

  test('a multi-invoice request rolls back every payment when one allocation is invalid', async () => {
    await invoice();
    await invoice({ externalId: '102', transactionNumber: 'INV-102' });
    const change = await payments.createExternalSaleAllocationPayment({
      site: String(site._id),
      amount: 100000,
      paymentDate: new Date('2026-12-21'),
      idempotencyKey: 'batch',
      allocations: [
        { sale: '101', amount: 50000, lateFeeAmount: 50000, items: [] },
        { sale: '102', amount: 50000, lateFeeAmount: 0, items: [{ productExternalCode: 'unknown', amount: 50000 }] },
      ],
    });
    await expect(pending.approvePendingChange(change._id, site._id)).rejects.toThrow('tidak ditemukan');
    expect(await JournalTransaction.countDocuments({ site: site._id })).toBe(0);
    expect(await SalePayment.countDocuments({ site: site._id })).toBe(0);
  });

  test('fine removal reverses only the remaining legacy receivable', async () => {
    await invoice({
      lateFeeAmount: 100000,
      lateFeePaidAmount: 70000,
      finalAmount: 1100000,
      paidAmount: 70000,
      remainingAmount: 1030000,
    });
    const change = await sales.syncSaleAdjustment(
      '101',
      {
        type: 'DECREASE',
        amount: 50000,
        idempotencyKey: 'remove-1',
        items: [{ productExternalCode: 'late_fine', amount: 50000 }],
      },
      site._id
    );
    await pending.approvePendingChange(change._id, site._id);
    const sale = await Sale.findOne({ site: site._id });
    expect(sale.lateFeeAmount).toBe(70000);
    expect(sale.finalAmount).toBe(1070000);
    expect(await JournalTransaction.countDocuments({ site: site._id })).toBe(1);
  });
  test('requires an earlier source payment to be approved before consuming the same legacy balance', async () => {
    await invoice();
    const later = { ...payload('later-sequence', 50000, 50000), previousPaymentKey: 'earlier' };
    await expect(payments.createSalePayment(later, API_ACTOR)).rejects.toMatchObject({ statusCode: 409 });
    await payments.createSalePayment(payload('earlier', 50000, 50000), API_ACTOR);
    await payments.createSalePayment(later, API_ACTOR);
    expect(await SalePayment.countDocuments({ site: site._id })).toBe(2);
  });

  test('cutover dry run preserves values and apply creates a recoverable receipt without posting journals', async () => {
    const sale = await invoice({ lateFeeRecognitionMode: 'ACCRUAL' });
    const change = await PendingChange.create({
      site: site._id,
      type: 'FINE',
      referenceModel: 'Sale',
      referenceId: sale._id,
      payload: { newLateFeeAmount: 100000 },
    });
    // eslint-disable-next-line global-require
    const { spawnSync } = require('child_process');
    // eslint-disable-next-line global-require
    const os = require('os');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monthly-cutover-test-'));
    const manifestPath = path.join(directory, 'manifest.json');
    const receiptPath = path.join(directory, 'receipt.json');
    const manifest = {
      site: String(site._id),
      invoices: [
        {
          externalId: '101',
          components: { service_charge: 1000000, late_fine: 100000 },
          finePaidRecorded: 0,
          coveredByInstallment: false,
          settled: false,
        },
      ],
    };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const run = (args) =>
      spawnSync(
        process.execPath,
        [path.join(__dirname, '../../scripts/enable-monthly-fine-on-payment.js'), manifestPath, ...args],
        { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'test', MONGODB_URL: process.env.MONTHLY_FINE_TEST_URL } }
      );
    try {
      const dryRun = run([]);
      expect(dryRun.stderr).toBe('');
      expect(dryRun.status).toBe(0);
      expect((await Sale.findById(sale._id)).lateFeeRecognitionMode).toBe('ACCRUAL');
      const apply = run(['--apply', `--receipt=${receiptPath}`]);
      expect(apply.stderr).toBe('');
      expect(apply.status).toBe(0);
      expect(JSON.parse(fs.readFileSync(receiptPath, 'utf8')).manifest).toEqual(manifest);
      const activated = await Sale.findById(sale._id);
      expect(activated.lateFeeRecognitionMode).toBe('ON_PAYMENT');
      expect(activated.finalAmount).toBe(1000000);
      expect(activated.lateFeeAmount).toBe(0);
      expect(await JournalTransaction.countDocuments({ site: site._id })).toBe(0);
      expect((await PendingChange.collection.findOne({ _id: change._id })).deleted).toBe(true);
      const recoveredPath = path.join(directory, 'recovered.json');
      expect(run(['--apply', `--receipt=${recoveredPath}`]).status).toBe(0);
      expect(JSON.parse(fs.readFileSync(recoveredPath, 'utf8')).manifest).toEqual(manifest);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
