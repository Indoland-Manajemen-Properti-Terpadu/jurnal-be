jest.mock('mongoose', () => ({ models: {}, Types: { ObjectId: { isValid: () => true } } }));

const mongoose = require('mongoose');
const { paymentStatusLabelOf, isPayableVoucher } = require('../../../src/modules/purchasePayment/purchasePayment.constant');
const { buildPurchaseList } = require('../../../src/modules/purchase/purchase.list.calc');
const { buildPurchaseDocument } = require('../../../src/modules/purchase/purchase.document.calc');
const { advanceStateOf } = require('../../../src/modules/purchaseOrder/purchaseOrder.advance');
const { refsOf } = require('../../../src/modules/purchase/purchase.refs');
const { statusOf, signatureDocumentStatus } = require('../../../src/modules/purchase/purchase.signatureStatus');
const { fixtures } = require('../purchase/purchaseDocument.fixtures');

const draftCases = [
  [true, 'Draf', false],
  [false, 'Belum dibayar', true],
  [undefined, 'Belum dibayar', true],
];

test.each(draftCases)(
  'PV draft approvalRequired=%p has consistent labels and payment eligibility',
  (approvalRequired, label, payable) => {
    const voucher = { ...fixtures.vouchers.payment, _id: 'pv-a', status: 'DRAFT', approvalRequired };
    expect(paymentStatusLabelOf(voucher)).toBe(label);
    expect(isPayableVoucher(voucher)).toBe(payable);
    expect(statusOf('PurchasePayment', voucher).documentStatusLabel).toBe(label);
    expect(buildPurchaseDocument('vouchers', { ...fixtures.vouchers, payment: voucher }).status).toBe(label);

    const report = buildPurchaseList('payments', [{ id: 'pr-a', amount: 20000.2468 }], {
      precision: 3,
      vouchersByRequest: new Map([['pr-a', [voucher]]]),
    });
    expect(report.rows[0][6]).toContain(` · ${label} · Rp 20.000,247`);

    const advance = advanceStateOf(
      { _id: 'order-a', advanceAmount: 100, items: [] },
      { requests: [{ _id: 'pr-a', purchaseOrder: 'order-a', kind: 'DP', paymentVoucher: 'pv-a' }], vouchers: [voucher] },
      3
    );
    expect(advance.paymentVouchers[0].statusLabel).toBe(label);
    expect(voucher.status).toBe('DRAFT');
  }
);

test.each([
  ['PENDING_APPROVAL', 'Menunggu persetujuan'],
  ['APPROVED', 'Disetujui'],
  ['ISSUED', 'Diterbitkan'],
  ['REJECTED', 'Ditolak'],
  ['PAID', 'Dibayar'],
  ['VOID', 'Dibatalkan'],
])('PV %s keeps its distinct label', (status, label) => {
  expect(paymentStatusLabelOf({ status, approvalRequired: true })).toBe(label);
});

test('linked PR voucher references and QR lookups load approvalRequired for context-sensitive labels', async () => {
  const drafts = draftCases.map(([approvalRequired], index) => ({ _id: `pv-${index}`, status: 'DRAFT', approvalRequired }));
  const query = {
    setOptions: jest.fn(() => query),
    select: jest.fn(() => query),
    limit: jest.fn(() => query),
    lean: jest.fn(async () => drafts),
  };
  const find = jest.fn(() => query);
  mongoose.models.PurchasePayment = { find, findOne: jest.fn(() => query) };
  try {
    const refs = await refsOf(
      'PurchasePayment',
      drafts.map((draft) => draft._id),
      'site-a'
    );
    expect([...refs.values()].map((ref) => ref.statusLabel)).toEqual(['Draf', 'Belum dibayar', 'Belum dibayar']);
    expect(find).toHaveBeenCalledWith({ _id: { $in: ['pv-0', 'pv-1', 'pv-2'] }, site: 'site-a' });
    expect(query.select).toHaveBeenLastCalledWith(expect.stringContaining('approvalRequired'));
    query.lean.mockResolvedValueOnce(drafts[0]);
    expect(await signatureDocumentStatus({ model: 'PurchasePayment', id: 'pv-0' }, 'PV/1')).toMatchObject({
      documentStatusLabel: 'Draf',
    });
    expect(query.select).toHaveBeenLastCalledWith(expect.stringContaining('approvalRequired'));
    query.lean.mockResolvedValueOnce([drafts[0]]);
    expect(await signatureDocumentStatus(null, 'PV/1')).toMatchObject({ documentStatusLabel: 'Draf' });
    expect(query.select).toHaveBeenLastCalledWith(expect.stringContaining('approvalRequired'));
  } finally {
    delete mongoose.models.PurchasePayment;
  }
});
