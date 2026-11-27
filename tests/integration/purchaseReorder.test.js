const { randomUUID } = require('crypto');
const { performance } = require('perf_hooks');
const { Types } = require('mongoose');
const http = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const config = require('../../src/config/config');
const { Site } = require('../../src/models/site.model');
const { User } = require('../../src/models');
const setupTestDB = require('../utils/setupTestDB');
const { MENU } = require('../../src/constant/roles');
const { AccessRole } = require('../../src/models/roleMenus/accessRole.model');
const { ApprovalRule } = require('../../src/modules/approval/approval.model');
const { APPROVAL_STEPS } = require('../../src/modules/approval/approval.catalog');
const { Contact } = require('../../src/modules/contact/contact.model');
const { PurchaseOrder } = require('../../src/modules/purchaseOrder/purchaseOrder.model');
const { GoodsReceipt } = require('../../src/modules/goodsReceipt/goodsReceipt.model');
const { PurchasePaymentRequest } = require('../../src/modules/purchasePayment/paymentRequest.model');
const { PurchaseRequest } = require('../../src/modules/purchaseRequest/purchaseRequest.model');
const reorder = require('../../src/modules/purchaseOrder/purchaseOrder.reorder');
const orders = require('../../src/modules/purchaseOrder/purchaseOrder.service');
const requests = require('../../src/modules/purchaseRequest/purchaseRequest.service');
const dashboard = require('../../src/modules/purchaseDashboard/purchaseDashboard.service');
const { createGoodsReceipt } = require('../../src/modules/goodsReceipt/goodsReceipt.service');
const { previewPurchaseBill } = require('../../src/modules/purchaseBill/purchaseBill.service');
const { BILLING_SPLIT } = require('../../src/modules/paymentTerm/paymentTerm.constant');

jest.mock('../../src/models/migrations', () => ({}));

beforeAll(() => {
  global.performance = performance;
});
setupTestDB();

const oid = () => new Types.ObjectId();
const actorFor = (role) => ({
  id: String(oid()),
  accessRole: role ? [role] : [],
  mergedPermissions: role ? [{ menu: { menuId: MENU.PURCHASE_APPROVAL_REORDER }, update: true }] : [],
});

const fixture = async () => {
  const site = oid();
  const vendor = oid();
  const request = oid();
  const source = oid();
  const contract = oid();
  const item = oid();
  const item2 = oid();
  const roleA = oid();
  const roleB = oid();
  const created = actorFor();
  await AccessRole.collection.insertMany([
    { _id: roleA, site, name: 'Reviewer A' },
    { _id: roleB, site, name: 'Reviewer B' },
  ]);
  const levels = [
    { roles: [roleA], mode: 'ANY', name: 'Review pengadaan ulang', minAmount: 0 },
    { roles: [roleB], mode: 'ANY', name: 'Review nilai tinggi', minAmount: 1000 },
  ];
  await ApprovalRule.insertMany(
    Object.keys(APPROVAL_STEPS).map((key) => ({
      site,
      key,
      levels: key === 'PURCHASE_REORDER' ? levels : [],
    }))
  );
  await Contact.collection.insertOne({
    _id: vendor,
    site,
    displayName: 'Supplier tinta',
    contactType: ['Supplier'],
    deleted: false,
  });
  await PurchaseRequest.create({
    _id: request,
    site,
    transactionNumber: 'FPPBJ-LAMA',
    transactionDate: new Date(),
    status: 'COMPLETED',
    createdBy: created.id,
    purchaseOrders: [source],
    procurement: { status: 'APPROVED' },
  });
  const original = {
    site,
    vendor,
    purchaseRequest: request,
    status: 'COMPLETED',
    transactionDate: new Date(),
    total: 1200,
    finalAmount: 1200,
    withReceipt: true,
    items: [
      {
        _id: item,
        description: 'Tinta printer',
        quantity: 10,
        unitPrice: 100,
        amount: 1000,
        receivedQty: 10,
        billedQty: 10,
      },
      { _id: item2, description: 'Kertas A4', quantity: 2, unitPrice: 100, amount: 200, receivedQty: 2, billedQty: 2 },
    ],
  };
  await PurchaseOrder.create([
    { ...original, _id: source, transactionNumber: 'PO-LAMA' },
    {
      ...original,
      _id: contract,
      transactionNumber: 'SPK-TERMIN',
      isService: true,
      termSnapshot: { billingSplit: BILLING_SPLIT.MILESTONE },
    },
  ]);
  return {
    site,
    request,
    source,
    contract,
    item,
    item2,
    roleA,
    roleB,
    created,
    reviewerA: actorFor(roleA),
    reviewerB: actorFor(roleB),
  };
};

test('uses the configured amount and roles, atomically links the order, and enables it after the last decision', async () => {
  const { site, request, source, item, reviewerA, reviewerB, created, roleA } = await fixture();
  const data = {
    items: [{ sourceItemId: String(item), quantity: 10, unitPrice: 120 }],
    note: 'Harga tinta naik',
    idempotencyKey: randomUUID(),
  };
  const preview = await reorder.preview(source, data, site);
  expect(preview).toMatchObject({
    sourceTotal: 1200,
    total: 1200,
    requiresReason: true,
    priceIncreased: true,
    totalIncreased: false,
  });
  expect(preview.approvalPlan.map((level) => level.name)).toEqual(['Review pengadaan ulang', 'Review nilai tinggi']);
  await expect(reorder.submit(source, { ...data, note: '' }, site, created)).rejects.toMatchObject({ statusCode: 400 });

  const [one, two] = await Promise.all([
    reorder.submit(source, data, site, created),
    reorder.submit(source, data, site, created),
  ]);
  expect(two.id).toBe(one.id);
  expect(one).toMatchObject({ status: 'PENDING_APPROVAL', approvalStage: 0, total: 1200 });
  expect(one.items).toHaveLength(1);
  expect(one.items[0]).toMatchObject({ receivedQty: 0, billedQty: 0, previousUnitPrice: 100 });
  await expect(reorder.submit(source, { ...data, note: 'Berbeda' }, site, created)).rejects.toMatchObject({
    statusCode: 409,
  });

  const requestList = (status) => requests.getPurchaseRequests(site, { status }, { ...created, role: 'superadmin' });
  expect(await requestList('COMPLETED')).toMatchObject({ totalResults: 0 });
  const inProcurement = await requestList('IN_PROCUREMENT');
  expect(inProcurement.summary.inProcurement).toBe(1);
  expect(inProcurement.results[0]).toMatchObject({ id: String(request), status: 'IN_PROCUREMENT', readyForOrder: false });
  expect(inProcurement.results[0].purchaseOrderRefs.map((order) => order.id)).toEqual([String(source), one.id]);

  const view = await orders.toView(await orders.getPurchaseOrderById(one._id, site), site, reviewerA);
  expect(view).toMatchObject({ canDecide: true, reorderSourceRef: { id: String(source) } });
  expect(view.reorder).not.toHaveProperty('idempotencyKey');
  const ownActions = await dashboard.getActions(site, reviewerA);
  expect(ownActions.items).toContainEqual(
    expect.objectContaining({ title: 'Setujui pesan ulang, harga naik', target: { type: 'purchaseOrder', id: one.id } })
  );
  expect((await reorder.preview(source, data, site)).activeReorders).toHaveLength(1);

  await expect(orders.sendPurchaseOrder(one._id, { sendEmail: false }, site, created.id)).rejects.toMatchObject({
    statusCode: 400,
  });
  await expect(createGoodsReceipt({ purchaseOrder: one._id }, site, created.id)).rejects.toMatchObject({ statusCode: 400 });
  await expect(
    previewPurchaseBill(
      {
        source: 'ORDER',
        vendor: String(one.vendor),
        items: [{ purchaseOrder: one.id, purchaseOrderItem: String(one.items[0]._id) }],
      },
      site
    )
  ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('belum berlaku') });
  await expect(reorder.decide(one._id, { approvalStage: 0 }, site, reviewerB)).rejects.toMatchObject({ statusCode: 403 });

  await ApprovalRule.updateOne(
    { site, key: 'PURCHASE_REORDER' },
    { levels: [{ roles: [roleA], mode: 'ANY', name: 'Aturan baru' }] }
  );
  const first = await reorder.decide(one._id, { approvalStage: 0 }, site, reviewerA);
  expect(first).toMatchObject({ status: 'PENDING_APPROVAL', approvalStage: 1 });
  await expect(reorder.decide(one._id, { approvalStage: 0 }, site, reviewerA)).rejects.toMatchObject({ statusCode: 409 });
  expect(await reorder.decide(one._id, { approvalStage: 1 }, site, reviewerB)).toMatchObject({
    status: 'WAITING_RECEIPT',
    approvalStage: null,
  });
  expect(await orders.sendPurchaseOrder(one._id, { sendEmail: false }, site, created.id)).toHaveProperty('sentAt');
});

test('finds source orders by vendor and item, blocks ineligible lines, and keeps rejection out of reorder history', async () => {
  const { site, source, contract, item, item2, created, reviewerA } = await fixture();
  const found = await reorder.listSources(site, { search: 'Supplier tinta' });
  expect(found.results).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: String(source), canReorder: true }),
      expect.objectContaining({ id: String(contract), canReorder: false }),
    ])
  );
  expect(await reorder.listSources(site, { search: 'Kertas A4' })).toMatchObject({ totalResults: 2 });
  const data = {
    items: [
      { sourceItemId: String(item), quantity: 1, unitPrice: 100 },
      { sourceItemId: String(item2), quantity: 0, unitPrice: 100 },
    ],
    idempotencyKey: randomUUID(),
  };
  await expect(reorder.preview(contract, data, site)).rejects.toMatchObject({ statusCode: 400 });
  await expect(
    reorder.preview(source, { items: [{ ...data.items[0], sourceItemId: String(oid()) }] }, site)
  ).rejects.toMatchObject({
    statusCode: 400,
  });
  await expect(reorder.preview(source, { items: [data.items[0], data.items[0]] }, site)).rejects.toMatchObject({
    statusCode: 400,
  });
  await expect(reorder.preview(source, data, oid())).rejects.toMatchObject({ statusCode: 404 });
  const pending = await reorder.submit(source, data, site, created);
  expect(pending.approvalPlan).toHaveLength(1);
  expect(pending.items).toHaveLength(1);
  const rejected = await reorder.decide(pending._id, { approvalStage: 0, reason: 'Sudah cukup' }, site, reviewerA, true);
  expect(rejected).toMatchObject({ status: 'REJECTED', approvalStage: null, rejectionReason: 'Sudah cukup' });
  expect(await reorder.relatedReorders(source, site)).toEqual({ activeReorders: [], reorderedOrders: [] });
  const list = await requests.getPurchaseRequests(site, {}, { ...created, role: 'superadmin' });
  expect(list.results[0]).toMatchObject({ status: 'COMPLETED' });
  expect(list.results[0].purchaseOrderRefs).toContainEqual(expect.objectContaining({ id: pending.id, status: 'REJECTED' }));
});

test('the new PO chain starts without receipts or payment requests from its source PO', async () => {
  const { site, request, source, item, created } = await fixture();
  await GoodsReceipt.collection.insertOne({
    site,
    purchaseOrder: source,
    transactionNumber: 'FPB-LAMA',
    status: 'POSTED',
  });
  await PurchasePaymentRequest.collection.insertOne({
    site,
    purchaseOrder: source,
    transactionNumber: 'PR-LAMA',
    kind: 'DP',
    status: 'APPROVED',
    amount: 100,
  });
  const fresh = await reorder.submit(
    source,
    { items: [{ sourceItemId: String(item), quantity: 1, unitPrice: 100 }], idempotencyKey: randomUUID() },
    site,
    created
  );

  const ownChain = await dashboard.getChain(site, { type: 'purchaseOrder', id: fresh._id });
  expect(ownChain.purchaseRequests.map((doc) => doc.id)).toEqual([String(request)]);
  expect(ownChain.purchaseOrders.map((doc) => doc.id)).toEqual([fresh.id]);
  expect(ownChain.goodsReceipts).toEqual([]);
  expect(ownChain.paymentRequests).toEqual([]);

  const sourceChain = await dashboard.getChain(site, { type: 'purchaseOrder', id: source });
  expect(sourceChain.purchaseOrders.map((doc) => doc.id)).toEqual([String(source)]);
  expect(sourceChain.goodsReceipts).toContainEqual(expect.objectContaining({ transactionNumber: 'FPB-LAMA' }));
  expect(sourceChain.paymentRequests).toContainEqual(expect.objectContaining({ transactionNumber: 'PR-LAMA' }));

  const requestChain = await dashboard.getChain(site, { type: 'purchaseRequest', id: request });
  expect(requestChain.purchaseOrders.map((doc) => doc.id)).toEqual(expect.arrayContaining([String(source), fresh.id]));
  expect(requestChain.goodsReceipts).toContainEqual(expect.objectContaining({ transactionNumber: 'FPB-LAMA' }));
  expect(requestChain.paymentRequests).toContainEqual(expect.objectContaining({ transactionNumber: 'PR-LAMA' }));
});

test('serves the reorder lifecycle through authenticated HTTP routes', async () => {
  const { site, source, item } = await fixture();
  const userId = oid();
  await Site.collection.insertOne({ _id: site, name: 'Site pengujian' });
  await User.collection.insertOne({
    _id: userId,
    email: 'pesan-ulang@example.test',
    role: 'superadmin',
    site,
    isActive: true,
  });
  const auth = `Bearer ${jwt.sign({ sub: String(userId), type: 'access' }, config.jwt.secret)}`;
  const settings = await http(app).get('/v1/approval-rules?feature=PURCHASE').set('Authorization', auth).expect(200);
  expect(settings.body.data).toContainEqual(
    expect.objectContaining({
      step: expect.objectContaining({ key: 'PURCHASE_REORDER', supportsAmount: true }),
    })
  );
  const path = '/v1/purchase-orders';
  const input = { items: [{ sourceItemId: String(item), quantity: 1, unitPrice: 100 }] };
  const picker = await http(app).get(`${path}/reorder-sources`).set('Authorization', auth).expect(200);
  expect(picker.body.data.results).toEqual(expect.arrayContaining([expect.objectContaining({ id: String(source) })]));

  await http(app).post(`${path}/${source}/reorder`).set('Authorization', auth).send(input).expect(400);
  const preview = await http(app)
    .post(`${path}/${source}/reorder/preview`)
    .set('Authorization', auth)
    .send(input)
    .expect(200);
  expect(preview.body.data).toMatchObject({ total: 100, requiresReason: false, approvalConfigurationError: null });

  const submit = await http(app)
    .post(`${path}/${source}/reorder`)
    .set('Authorization', auth)
    .send({ ...input, idempotencyKey: randomUUID() })
    .expect(201);
  const doc = submit.body.data;
  expect(doc).toMatchObject({ status: 'PENDING_APPROVAL', approvalStage: 0, vendor: { displayName: 'Supplier tinta' } });
  await http(app).get(`${path}/${doc.id}/print`).set('Authorization', auth).expect(400);
  await http(app).post(`${path}/${doc.id}/reorder/reject`).set('Authorization', auth).send({ approvalStage: 0 }).expect(400);
  const decision = await http(app)
    .post(`${path}/${doc.id}/reorder/reject`)
    .set('Authorization', auth)
    .send({ approvalStage: 0, reason: 'Perlu ditinjau ulang' })
    .expect(200);
  expect(decision.body.data).toMatchObject({ status: 'REJECTED', rejectionReason: 'Perlu ditinjau ulang' });
});
