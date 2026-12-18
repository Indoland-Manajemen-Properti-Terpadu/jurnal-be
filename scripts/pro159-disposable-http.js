/* Optional test tools are installed in .pro159-tools; see docs/PRO-159.md. */
/* eslint-disable import/no-unresolved, import/no-extraneous-dependencies, no-continue, import/no-dynamic-require, no-nested-ternary */
/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax, global-require */
/** Run only against a fresh in-process replica set. No application .env or external books are used. */
const assert = require('assert/strict');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const fs = require('fs');
const path = require('path');

const id = () => new mongoose.Types.ObjectId();
const reports = [];
let repl;
let app;
let token;
let site;
let actor;
const date = '2026-12-01';
const amount = (value) => Math.round(value * 100) / 100 || 0;
const model = (name) => mongoose.model(name);
const http = async (method, url, body, status = 200, authToken = token) => {
  const response = await request(app)[method](url).set('Authorization', `Bearer ${authToken}`).send(body);
  assert.equal(response.status, status, `${method} ${url}: ${JSON.stringify(response.body)}`);
  return response.body.data;
};
const main = async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ ip: '127.0.0.1' }] });
  process.env.NODE_ENV = 'test';
  process.env.MONGODB_URL = repl.getUri('pro159_disposable');
  process.env.JWT_SECRET = 'pro159-local-disposable-secret';
  process.env.MIGRATION_VERSION = 'pro159-local';
  process.env.ENFORCE_POSTABLE_ACCOUNTS = 'true';
  assert.match(process.env.MONGODB_URL, /^mongodb:\/\/127\.0\.0\.1:/);
  await mongoose.connect(process.env.MONGODB_URL);
  await mongoose.connection.collection('migrations').createIndex({ version: 1 }, { unique: true });
  await mongoose.connection.collection('migrations').insertOne({ version: 'pro159-local', createdAt: new Date() });
  app = require('../src/app');
  // Register all model refs; no startup server or external integration is invoked.
  const modules = path.join(__dirname, '../src/modules');
  for (const dir of fs.readdirSync(modules)) {
    const root = path.join(modules, dir);
    if (!fs.statSync(root).isDirectory()) continue;
    for (const file of fs.readdirSync(root).filter((name) => name.endsWith('.model.js'))) require(path.join(root, file));
  }
  site = await model('Site').create({ name: 'PRO159 DISPOSABLE' });
  actor = await model('User').create({
    site: site._id,
    name: 'Local tester',
    email: 'pro159@example.invalid',
    password: 'localtest123',
    role: 'superadmin',
    isEmailVerified: true,
  });
  token = jwt.sign({ sub: String(actor._id), type: 'access' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const category = await model('CategoryAccount').create({ categoryID: 'PRO159', name: 'Disposable', isDebit: true });
  const accounts = {};
  for (const key of [
    'inventory',
    'purchase_cogs',
    'purchase_shipping',
    'purchase_unbilled_payable',
    'accounts_payable',
    'purchase_tax',
    'purchase_withholding_payable',
    'purchase_retention_payable',
    'purchase_advance_payment',
    'purchase_inventory_adjustment',
    'purchase_discount',
  ]) {
    accounts[key] = await model('Account').create({
      site: site._id,
      name: key,
      accountNumber: `PRO159-${key}`,
      category: category._id,
    });
    await model('AccountMapping').create({
      site: site._id,
      key,
      label: key,
      group: 'purchase',
      isDebit: true,
      account: accounts[key]._id,
    });
  }
  const vendor = await model('Contact').create({
    site: site._id,
    displayName: 'Disposable Vendor',
    contactType: ['Supplier'],
    mappingAccount: { apAccount: accounts.accounts_payable._id },
  });
  const warehouse = await model('Warehouse').create({ site: site._id, code: 'LOCAL', name: 'Disposable warehouse' });
  const goods = await model('Product').create({
    site: site._id,
    name: 'Kertas',
    sku: 'PRO159-P',
    productType: 'goods',
    inventoryInfo: { isTracked: true, inventoryAccount: accounts.inventory._id },
  });
  const nonstock = await model('Product').create({
    site: site._id,
    name: 'Peralatan',
    sku: 'PRO159-N',
    productType: 'goods',
    inventoryInfo: { isTracked: false },
    buyingInfo: { purchaseAccount: accounts.purchase_cogs._id },
  });
  const vat = await model('Tax').create({
    site: site._id,
    name: 'PPN snapshot',
    rate: 11,
    dppNumerator: 11,
    dppDenominator: 12,
    purchaseImpact: 'add',
    purchaseAccount: accounts.purchase_tax._id,
  });
  const pph = await model('Tax').create({
    site: site._id,
    name: 'PPh snapshot',
    rate: 2,
    purchaseImpact: 'deduct',
    purchaseAccount: accounts.purchase_withholding_payable._id,
  });
  const terms = {};
  for (const [key, fields] of Object.entries({
    simple: {},
    service: { appliesTo: 'service' },
    staged: { billingSplit: 'milestone', defaultInstallments: 3, dueBasis: 'receipt_date' },
    dp: {
      advanceType: 'partial',
      defaultAdvancePercent: 30,
      hasRetention: true,
      defaultRetentionPercent: 5,
      defaultMaintenanceMonths: 0,
    },
    cbd: { advanceType: 'full', defaultAdvancePercent: 100 },
  })) {
    terms[key] = await model('PaymentTerm').create({
      site: site._id,
      name: `PRO159 ${key}`,
      appliesTo: 'goods',
      advanceType: 'none',
      billingSplit: 'single',
      hasDueTerm: true,
      defaultDueDays: 30,
      isActive: true,
      ...fields,
    });
  }
  const fixture = async ({
    term = 'simple',
    kind = 'GOODS',
    quantity = 1,
    price = 320000,
    shipping = 0,
    mode = 'once',
    product = goods,
    taxes = [vat._id, pph._id],
    extra = [],
    extraPrices = [],
    discountType = null,
    discountValue = 0,
  } = {}) => {
    const doc = await model('PurchaseRequest').create({
      site: site._id,
      transactionNumber: `FPPBJ/${id()}`,
      transactionDate: date,
      status: 'VERIFIED',
      deliveryWarehouse: warehouse._id,
      createdBy: actor._id,
      items: [{ product: product._id, kind, quantity }, ...extra],
    });
    const quote = {
      vendor: String(vendor._id),
      paymentTerm: String(terms[term]._id),
      withReceipt: true,
      ...(discountType ? { discountType, discountValue } : {}),
      shippingAmount: shipping,
      shippingMode: mode,
      lines: doc.items.map((item, index) => ({
        requestItem: String(item._id),
        unitPrice: index ? extraPrices[index - 1] || 40000 : price,
        taxes: (index ? [vat._id] : taxes).map(String),
      })),
    };
    const updated = await http('put', `/v1/purchase-requests/${doc._id}/procurement`, {
      route: 'SINGLE',
      singleReason: 'Disposable test',
      quotes: [quote],
    });
    return { doc, quote, updated };
  };
  const orderOf = async (fixtureData) => {
    await model('PurchaseRequest').collection.updateOne(
      { _id: fixtureData.doc._id },
      { $set: { status: 'IN_PROCUREMENT', 'procurement.status': 'APPROVED' } }
    );
    await http('post', `/v1/purchase-requests/${fixtureData.doc._id}/procurement/orders`, {}, 201);
    return model('PurchaseOrder').findOne({ purchaseRequest: fixtureData.doc._id }).setOptions({ autopopulate: false });
  };
  const basic = await fixture();
  const stored = await model('PurchaseRequest').findById(basic.doc._id).setOptions({ autopopulate: false });
  const rules = require('../src/modules/purchaseRequest/procurement.rules');
  const totals = rules.quoteTotals(stored.items, stored.procurement.quotes[0]);
  const schedule = rules.quoteTermSchedule(stored.procurement.quotes[0], totals);
  assert.equal(schedule.amount, 320000);
  assert.equal(schedule.dpp, 320000);
  assert.equal(schedule.total, 345866.67);
  // Persisted snapshot survives edited/inactive masters, even on a quotation edit.
  await model('Tax').collection.updateOne(
    { _id: vat._id },
    { $set: { name: 'MUTATED', rate: 99, isActive: false, purchaseAccount: accounts.purchase_cogs._id } }
  );
  await http('put', `/v1/purchase-requests/${stored._id}/procurement`, {
    quotes: [{ ...basic.quote, id: String(stored.procurement.quotes[0]._id) }],
  });
  await model('Tax').collection.updateOne({ _id: vat._id }, { $set: { deleted: true } });
  await http('put', `/v1/purchase-requests/${stored._id}/procurement`, {
    quotes: [{ ...basic.quote, id: String(stored.procurement.quotes[0]._id) }],
  });
  const snapshotOrder = await orderOf(basic);
  assert.equal(snapshotOrder.items[0].taxDetails[0].rate, 11);
  assert.equal(snapshotOrder.items[0].taxDetails[0].name, 'PPN snapshot');
  assert.equal(String(snapshotOrder.items[0].taxDetails[0].account), String(accounts.purchase_tax._id));
  await model('Tax').collection.updateOne(
    { _id: vat._id },
    { $set: { name: 'PPN snapshot', rate: 11, isActive: true, deleted: false, purchaseAccount: accounts.purchase_tax._id } }
  );
  reports.push({ test: 'quotation HTTP/snapshot', dpp: schedule.dpp, net: schedule.total, source: String(stored._id) });
  // Stock and term/quantity guards through the same HTTP endpoint FE calls.
  const stockGuard = await fixture();
  await http(
    'put',
    `/v1/purchase-requests/${stockGuard.doc._id}/procurement`,
    { quotes: [{ ...stockGuard.quote, withReceipt: false }] },
    400
  );
  const small = await fixture({ quantity: 1 });
  await http(
    'put',
    `/v1/purchase-requests/${small.doc._id}/procurement`,
    { quotes: [{ ...small.quote, paymentTerm: String(terms.staged._id) }] },
    400
  );
  const direct = await fixture({ product: nonstock });
  await http('put', `/v1/purchase-requests/${direct.doc._id}/procurement`, {
    quotes: [{ ...direct.quote, withReceipt: false }],
  });
  const directOrder = await orderOf(direct);
  assert.equal(directOrder.termSnapshot.dueBasis, 'vendor_invoice_date');
  const directPreview = await http('post', '/v1/purchase-bills/preview', {
    source: 'ORDER',
    transactionDate: date,
    purchaseOrders: [String(directOrder._id)],
  });
  assert.equal(directPreview.dueDate.slice(0, 10), '2026-12-31');
  assert.equal(directPreview.freightAmount, 0);
  const mixedKinds = await fixture({ quantity: 2, extra: [{ product: nonstock._id, kind: 'SERVICE', quantity: 1 }] });
  await http(
    'put',
    `/v1/purchase-requests/${mixedKinds.doc._id}/procurement`,
    { quotes: [{ ...mixedKinds.quote, withReceipt: false }] },
    400
  );
  const mixedKindsOrder = await orderOf(mixedKinds);
  const receiveMixed = {
    purchaseOrder: String(mixedKindsOrder._id),
    transactionDate: date,
    deliveryNote: 'LOCAL-MIXED',
    items: mixedKindsOrder.items.map((item) => ({ purchaseOrderItem: String(item._id), receivedQty: item.quantity })),
  };
  await http('post', '/v1/goods-receipts', receiveMixed, 400);
  const serviceItem = mixedKindsOrder.items.find((item) => item.kind === 'SERVICE');
  // Selection must take the BAPP path and require its signed attachment.
  await http(
    'post',
    '/v1/goods-receipts',
    { ...receiveMixed, items: [{ purchaseOrderItem: String(serviceItem._id), receivedQty: 1 }] },
    400
  );
  reports.push({
    test: 'direct invoice due date and mixed FPB/BAPP guards HTTP',
    dueDate: directPreview.dueDate,
    mixedOrder: String(mixedKindsOrder._id),
  });
  const journalNet = async (journalId, account) => {
    const journal = await model('JournalTransaction').findById(journalId).setOptions({ autopopulate: false }).lean();
    const details = await model('JournalTransactionDetail')
      .find({ _id: { $in: journal.transactionDetail } })
      .lean();
    return amount(
      details
        .filter((line) => String(line.account) === String(account._id))
        .reduce((sum, line) => sum + line.debit - line.credit, 0)
    );
  };
  const verify = async (billId) => {
    await model('PurchaseBill').collection.updateOne(
      { _id: new mongoose.Types.ObjectId(billId) },
      {
        $set: {
          vendorInvoiceNumber: `INV-${billId}`,
          attachmentKinds: [
            { media: id(), kind: 'VENDOR_INVOICE' },
            { media: id(), kind: 'TAX_INVOICE' },
          ],
        },
      }
    );
    await http('post', `/v1/purchase-bills/${billId}/verify`, {});
    return model('PurchaseBill').findById(billId).setOptions({ autopopulate: false });
  };
  const spk = await fixture({ term: 'service', kind: 'SERVICE', product: nonstock, shipping: 12000, taxes: [] });
  await http('put', `/v1/purchase-requests/${spk.doc._id}/procurement`, { quotes: [{ ...spk.quote, withReceipt: false }] });
  const spkOrder = await orderOf(spk);
  const spkMade = await http(
    'post',
    '/v1/purchase-bills',
    { source: 'ORDER', transactionDate: date, purchaseOrders: [String(spkOrder._id)] },
    201
  );
  const spkPosted = await verify(spkMade.id);
  assert.equal(spkPosted.freightAmount, 12000);
  assert.equal(await journalNet(spkPosted.journalTransaction, accounts.purchase_shipping), 12000);
  assert.equal(await journalNet(spkPosted.journalTransaction, accounts.purchase_cogs), 320000);
  reports.push({
    test: 'direct SPK freight fallback GL HTTP',
    invoice: spkPosted.finalAmount,
    freightAccount: 'purchase_shipping',
  });
  for (const mode of ['once', 'split', 'perTerm']) {
    const data = await fixture({ term: 'staged', quantity: 5, price: 650000, shipping: 320000, mode, taxes: [] });
    const order = await orderOf(data);
    assert.equal(order.items.length, 1);
    assert.equal(order.items[0].quantity, 5);
    assert.equal(order.freightAmount, mode === 'perTerm' ? 960000 : 320000);
    const billIds = [];
    const ships = [];
    let netAccrual = 0;
    let inventoryPosted = 0;
    for (const quantity of [2, 2, 1]) {
      if (billIds.length === 2) {
        // Existing separate-freight FPBs predate the new ledger; residual fallback must retain the exact cents.
        await model('GoodsReceipt').collection.updateMany(
          { purchaseOrder: order._id },
          { $unset: { freightAllowance: 1, freightOrdinal: 1 } }
        );
      }
      const receipt = await http(
        'post',
        '/v1/goods-receipts',
        {
          purchaseOrder: String(order._id),
          transactionDate: date,
          deliveryNote: 'LOCAL-FPB',
          items: [{ purchaseOrderItem: String(order.items[0]._id), receivedQty: quantity }],
        },
        201
      );
      const gr = await model('GoodsReceipt').findById(receipt.id).setOptions({ autopopulate: false });
      assert.equal(String(gr.items[0].purchaseOrderItem), String(order.items[0]._id));
      netAccrual += await journalNet(gr.journalTransaction, accounts.purchase_unbilled_payable);
      inventoryPosted += await journalNet(gr.journalTransaction, accounts.inventory);
      const payload = { source: 'RECEIPT', transactionDate: date, goodsReceipts: [String(gr._id)] };
      if (!billIds.length) {
        const part = await http('post', '/v1/purchase-bills/preview', {
          source: 'RECEIPT',
          transactionDate: date,
          items: [{ goodsReceipt: String(gr._id), goodsReceiptItem: String(gr.items[0]._id), quantity: 1 }],
        });
        assert.equal(part.freightAmount, mode === 'once' ? 320000 : mode === 'split' ? 53333.34 : 160000);
      }
      const preview = await http('post', '/v1/purchase-bills/preview', payload);
      const made = await http('post', '/v1/purchase-bills', { ...payload, vendorInvoiceTotal: preview.grossTotal }, 201);
      const bill = await verify(made.id);
      assert.equal(String(bill.items[0].goodsReceiptItem), String(gr.items[0]._id));
      assert.equal(await journalNet(bill.journalTransaction, accounts.purchase_inventory_adjustment), 0);
      netAccrual += await journalNet(bill.journalTransaction, accounts.purchase_unbilled_payable);
      ships.push(bill.freightAmount);
      billIds.push(String(bill._id));
    }
    assert.equal(amount(netAccrual), 0);
    assert.equal(amount(inventoryPosted), mode === 'perTerm' ? 4210000 : 3570000);
    assert.deepEqual(
      ships,
      mode === 'once' ? [320000, 0, 0] : mode === 'split' ? [106666.67, 106666.67, 106666.66] : [320000, 320000, 320000]
    );
    const balance = await model('StockBalance').findOne({ site: site._id, product: goods._id, warehouse: warehouse._id });
    const movements = await model('StockMovement')
      .find({
        sourceId: { $in: (await model('GoodsReceipt').find({ purchaseOrder: order._id })).map((receipt) => receipt._id) },
      })
      .lean();
    assert.equal(
      movements.reduce((sum, move) => sum + move.quantity, 0),
      5
    );
    assert.equal(amount(movements.reduce((sum, move) => sum + move.value, 0)), mode === 'perTerm' ? 4210000 : 3570000);
    movements.forEach((move) => {
      assert.equal(String(move.product), String(goods._id));
      assert.equal(String(move.warehouse), String(warehouse._id));
    });
    assert.ok(balance.quantity >= 5);
    reports.push({
      test: `5 units 2/2/1 ${mode}`,
      order: String(order._id),
      bills: billIds,
      shipping: ships,
      accrual: amount(netAccrual),
      inventoryGl: amount(inventoryPosted),
      stock: amount(movements.reduce((sum, move) => sum + move.value, 0)),
    });
    // Void final invoice releases both quantity and freight reservation; reissue takes exact residual.
    await http('post', `/v1/purchase-bills/${billIds[2]}/void`, { reason: 'Disposable void/reissue' });
    const last = await model('PurchaseBill').findById(billIds[2]).setOptions({ autopopulate: false });
    const reissued = await http(
      'post',
      '/v1/purchase-bills',
      { source: 'RECEIPT', transactionDate: date, goodsReceipts: last.goodsReceipts.map(String) },
      201
    );
    const posted = await verify(reissued.id);
    assert.equal(posted.freightAmount, ships[2]);
    const reopenedOrder = await model('PurchaseOrder').findById(order._id).setOptions({ autopopulate: false });
    assert.equal(amount(reopenedOrder.items[0].accruedAmount - reopenedOrder.items[0].accrualClearedAmount), 0);
  }
  // CBD: DP invoice excludes freight; its physical receipt remains manually billable for freight.
  const cbdData = await fixture({ term: 'cbd', quantity: 5, price: 650000, shipping: 320000, taxes: [] });
  const cbdOrder = await orderOf(cbdData);
  const cbdDP = await http(
    'post',
    '/v1/purchase-bills',
    {
      source: 'ORDER',
      transactionDate: date,
      items: cbdOrder.items
        .filter((item) => item.billOnly)
        .map((item) => ({ purchaseOrder: String(cbdOrder._id), purchaseOrderItem: String(item._id) })),
    },
    201
  );
  const cbdDPPosted = await verify(cbdDP.id);
  assert.equal(cbdDPPosted.freightAmount, 0);
  assert.equal(cbdDPPosted.finalAmount, 3250000);
  await model('PurchaseBill').collection.updateOne(
    { _id: cbdDPPosted._id },
    { $set: { status: 'PAID', remainingAmount: 0, paidAmount: cbdDPPosted.finalAmount } }
  );
  const cbdReceipt = await http(
    'post',
    '/v1/goods-receipts',
    {
      purchaseOrder: String(cbdOrder._id),
      transactionDate: date,
      deliveryNote: 'CBD-FPB',
      items: cbdOrder.items
        .filter((item) => !item.billOnly)
        .map((item) => ({ purchaseOrderItem: String(item._id), receivedQty: item.quantity })),
    },
    201
  );
  assert.equal(await model('PurchaseBill').countDocuments({ purchaseOrders: cbdOrder._id }), 1);
  const cbdFinal = await http(
    'post',
    '/v1/purchase-bills',
    { source: 'RECEIPT', transactionDate: date, goodsReceipts: [cbdReceipt.id] },
    201
  );
  const cbdFinalPosted = await verify(cbdFinal.id);
  assert.equal(cbdFinalPosted.subtotal, 0);
  assert.equal(cbdFinalPosted.freightAmount, 320000);
  assert.equal(cbdFinalPosted.finalAmount, 320000);
  const cbdRefreshed = await model('PurchaseOrder').findById(cbdOrder._id).setOptions({ autopopulate: false });
  assert.equal(amount(cbdRefreshed.items.reduce((sum, item) => sum + item.accruedAmount - item.accrualClearedAmount, 0)), 0);
  reports.push({
    test: 'CBD manual freight after paid DP HTTP',
    DP: cbdDPPosted.finalAmount,
    freightInvoice: cbdFinalPosted.finalAmount,
  });
  // A legacy order retains its old proportional freight clearing, with no new shipping rows.
  const legacyData = await fixture({ quantity: 5, price: 650000, shipping: 320000, taxes: [] });
  const legacyOrder = await orderOf(legacyData);
  await model('PurchaseOrder').collection.updateOne(
    { _id: legacyOrder._id },
    { $unset: { freightSeparate: 1, shippingMode: 1, shippingStops: 1 } }
  );
  const legacyReceipt = await http(
    'post',
    '/v1/goods-receipts',
    {
      purchaseOrder: String(legacyOrder._id),
      transactionDate: date,
      deliveryNote: 'LEGACY-FPB',
      items: [{ purchaseOrderItem: String(legacyOrder.items[0]._id), receivedQty: 5 }],
    },
    201
  );
  const legacyMade = await http(
    'post',
    '/v1/purchase-bills',
    { source: 'RECEIPT', transactionDate: date, goodsReceipts: [legacyReceipt.id] },
    201
  );
  const legacyPosted = await verify(legacyMade.id);
  assert.equal(legacyPosted.freightSeparate, undefined);
  assert.equal(legacyPosted.shipping.length, 0);
  assert.equal(await journalNet(legacyPosted.journalTransaction, accounts.purchase_unbilled_payable), 3570000);
  reports.push({ test: 'legacy HTTP freight clearing', shippingRows: 0, accrualCleared: 3570000 });
  const fractionalData = await fixture({ term: 'staged', quantity: 3, price: 320000 / 3, taxes: [vat._id, pph._id] });
  const fractionalOrder = await orderOf(fractionalData);
  let cumulativeTax = 0;
  let cumulativeDpp = 0;
  for (let stage = 0; stage < 3; stage += 1) {
    const receiptPart = await http(
      'post',
      '/v1/goods-receipts',
      {
        purchaseOrder: String(fractionalOrder._id),
        transactionDate: date,
        deliveryNote: 'FRACTIONAL-FPB',
        items: [{ purchaseOrderItem: String(fractionalOrder.items[0]._id), receivedQty: 1 }],
      },
      201
    );
    const part = await http(
      'post',
      '/v1/purchase-bills',
      { source: 'RECEIPT', transactionDate: date, goodsReceipts: [receiptPart.id] },
      201
    );
    const billPart = await verify(part.id);
    cumulativeTax += billPart.taxAmount;
    cumulativeDpp += billPart.subtotal;
    assert.equal(await journalNet(billPart.journalTransaction, accounts.purchase_inventory_adjustment), 0);
  }
  assert.equal(amount(cumulativeTax), fractionalOrder.taxAmount);
  assert.equal(amount(cumulativeDpp), fractionalOrder.subtotal);
  reports.push({
    test: 'HTTP last-quantity tax residual',
    taxAmount: amount(cumulativeTax),
    sourceTax: fractionalOrder.taxAmount,
  });
  const mixed = await fixture({
    term: 'dp',
    quantity: 1,
    price: 280000,
    extra: [{ product: nonstock._id, kind: 'GOODS', quantity: 1 }],
  });
  const dpOrder = await orderOf(mixed);
  const dpLine = dpOrder.items.find((item) => item.schedule.kind === 'ADVANCE');
  const dpPreview = await http('post', '/v1/purchase-bills/preview', {
    source: 'ORDER',
    transactionDate: date,
    items: dpOrder.items
      .filter((item) => item.schedule.kind === 'ADVANCE')
      .map((item) => ({ purchaseOrder: String(dpOrder._id), purchaseOrderItem: String(item._id) })),
  });
  assert.equal(dpPreview.subtotal, 96000);
  assert.equal(dpPreview.retentionAmount, 0);
  assert.equal(dpPreview.grossTotal, 105680);
  assert.equal(dpPreview.finalAmount, 104000);
  assert.ok(dpLine);
  const dpPayload = {
    source: 'ORDER',
    transactionDate: date,
    items: dpOrder.items
      .filter((item) => item.schedule.kind === 'ADVANCE')
      .map((item) => ({ purchaseOrder: String(dpOrder._id), purchaseOrderItem: String(item._id) })),
  };
  const dpMade = await http('post', '/v1/purchase-bills', { ...dpPayload, vendorInvoiceTotal: dpPreview.grossTotal }, 201);
  const dpPosted = await verify(dpMade.id);
  assert.equal(await journalNet(dpPosted.journalTransaction, accounts.purchase_tax), 9680);
  assert.equal(await journalNet(dpPosted.journalTransaction, accounts.purchase_withholding_payable), -1680);
  // Payment state is a fixture: bank/payment workflows are outside this regression.
  await model('PurchaseBill').collection.updateOne(
    { _id: dpPosted._id },
    { $set: { status: 'PAID', remainingAmount: 0, paidAmount: dpPosted.finalAmount } }
  );
  const receipt = await http(
    'post',
    '/v1/goods-receipts',
    {
      purchaseOrder: String(dpOrder._id),
      transactionDate: date,
      deliveryNote: 'LOCAL-DP-FPB',
      items: dpOrder.items
        .filter((item) => !item.billOnly)
        .map((item) => ({ purchaseOrderItem: String(item._id), receivedQty: item.quantity })),
    },
    201
  );
  const settlement = { source: 'RECEIPT', transactionDate: date, goodsReceipts: [receipt.id] };
  const finalPreview = await http('post', '/v1/purchase-bills/preview', settlement);
  assert.equal(finalPreview.subtotal, 224000);
  assert.equal(finalPreview.retentionAmount, 16000);
  assert.equal(finalPreview.grossTotal, 246586.66);
  assert.equal(finalPreview.finalAmount, 226946.66);
  // Gross vendor comparator must accept before-PPh amount and reject net payable.
  await http('post', '/v1/purchase-bills', { ...settlement, vendorInvoiceTotal: finalPreview.finalAmount }, 409);
  const finalMade = await http(
    'post',
    '/v1/purchase-bills',
    { ...settlement, vendorInvoiceTotal: finalPreview.grossTotal },
    201
  );
  const finalPosted = await verify(finalMade.id);
  assert.equal(await journalNet(finalPosted.journalTransaction, accounts.purchase_tax), 22586.66);
  assert.equal(await journalNet(finalPosted.journalTransaction, accounts.purchase_withholding_payable), -3640);
  assert.equal(await journalNet(finalPosted.journalTransaction, accounts.purchase_retention_payable), -16000);
  await model('PurchaseBill').collection.updateOne(
    { _id: finalPosted._id },
    { $set: { status: 'PAID', remainingAmount: 0, paidAmount: finalPosted.finalAmount } }
  );
  await model('PurchaseOrder').collection.updateOne(
    { _id: dpOrder._id },
    { $set: { status: 'MAINTENANCE', 'retention.maintenanceFrom': new Date(date) } }
  );
  const releasePreview = await http('post', '/v1/purchase-bills/retention-releases/preview', {
    purchaseOrder: String(dpOrder._id),
  });
  assert.equal(releasePreview.withholdingAmount, 280);
  assert.equal(releasePreview.finalAmount, 15720);
  const release = await http(
    'post',
    '/v1/purchase-bills/retention-releases',
    { purchaseOrder: String(dpOrder._id), bastNumber: 'BAST-LOCAL', bastDate: date, releaseDate: date },
    201
  );
  const releaseBill = await model('PurchaseBill').findById(release.id).setOptions({ autopopulate: false });
  assert.equal(await journalNet(releaseBill.journalTransaction, accounts.purchase_tax), 0);
  assert.equal(await journalNet(releaseBill.journalTransaction, accounts.purchase_withholding_payable), -280);
  reports.push({
    test: 'mixed tax DP/settlement/retention HTTP and exact GL',
    DP: dpPosted.finalAmount,
    settlement: finalPosted.finalAmount,
    retention: releaseBill.finalAmount,
    PPN: 32266.66,
    PPh: 5600,
  });
  reports.push({
    test: 'mixed tax DP30 retention5 preview HTTP',
    order: String(dpOrder._id),
    preview: { dpp: dpPreview.subtotal, gross: dpPreview.grossTotal, net: dpPreview.finalAmount },
  });
  await require('./pro159-freight-http.scenarios')({
    http,
    fixture,
    orderOf,
    verify,
    model,
    journalNet,
    accounts,
    goods,
    site,
    actor,
    tokenOf: (user) => jwt.sign({ sub: String(user._id), type: 'access' }, process.env.JWT_SECRET, { expiresIn: '1h' }),
    reports,
    date,
  });
  const sourceBills = await model('PurchaseBill')
    .find({ freightSeparate: true, 'items.purchaseOrderItem': { $ne: null } })
    .setOptions({ autopopulate: false })
    .lean();
  let dppChecks = 0;
  sourceBills.forEach((row) =>
    row.items
      .filter((item) => item.purchaseOrderItem)
      .forEach((item) =>
        (item.taxDetails || []).forEach((tax) => {
          const retained = tax.impact === 'deduct' ? Number(item.retentionAmount || 0) : 0;
          assert.equal(
            tax.dppAmount,
            amount(
              (Math.max(0, item.amount - item.discountAmount - retained) * Number(tax.dppNumerator || 1)) /
                Number(tax.dppDenominator || 1)
            )
          );
          dppChecks += 1;
        })
      )
  );
  reports.push({
    test: 'every source bill tax DPP snapshot matches actual post-discount/retention line, freight excluded',
    dppChecks,
  });
  console.log(JSON.stringify({ result: 'PASS', reports }, null, 2));
};
main()
  .catch((error) => {
    console.error(error.stack);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
    if (repl) await repl.stop();
  });
