jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn(async () => 4) }));
jest.mock('../../../src/modules/purchase/purchase.print', () => ({
  preparePurchaseRequest: jest.fn(),
  preparePurchaseProcurement: jest.fn(),
  preparePurchaseOrder: jest.fn(),
  prepareGoodsReceipt: jest.fn(),
  preparePurchaseBill: jest.fn(),
  preparePaymentRequest: jest.fn(),
  preparePurchasePayment: jest.fn(),
}));
jest.mock('../../../src/modules/purchase/purchase.document.export', () => ({
  toXlsx: jest.fn(async () => Buffer.from('xlsx')),
  toCsv: jest.fn(async () => Buffer.from('csv')),
  toPdf: jest.fn(async () => Buffer.from('pdf')),
}));
const settings = require('../../../src/modules/setting/setting.service');
const prepared = require('../../../src/modules/purchase/purchase.print');
const renderers = require('../../../src/modules/purchase/purchase.document.export');
const { exportPurchaseDocument } = require('../../../src/modules/purchase/purchase.document.service');
const { fixtures } = require('./purchaseDocument.fixtures');

const readers = [
  ['requests', 'preparePurchaseRequest', true],
  ['procurement', 'preparePurchaseProcurement', true],
  ['orders', 'preparePurchaseOrder', false],
  ['receipts', 'prepareGoodsReceipt', false],
  ['bills', 'preparePurchaseBill', false],
  ['payments', 'preparePaymentRequest', true],
  ['vouchers', 'preparePurchasePayment', false],
];
const actor = { mergedPermissions: [] };
beforeEach(() => {
  jest.clearAllMocks();
  readers.forEach(([kind, method]) =>
    prepared[method].mockImplementation(async (...args) => ({
      data: { ...fixtures[kind], ...args[args.length - 1] },
      filename: 'document.pdf',
    }))
  );
});
test.each(readers)(
  '%s forwards document/site/actor scope, hides price without permission and reads precision once',
  async (kind, method, hasActor) => {
    const args = ['doc-id', 'site-a'];
    if (hasActor) args.push(actor);
    args.push({ precision: 4, prices: false });
    const result = await exportPurchaseDocument(kind, 'doc-id', 'site-a', actor, 'csv');
    expect(prepared[method]).toHaveBeenCalledWith(...args);
    expect(settings.getDecimalPrecision).toHaveBeenCalledTimes(1);
    expect(settings.getDecimalPrecision).toHaveBeenCalledWith('site-a');
    expect(renderers.toCsv).toHaveBeenCalledWith(expect.objectContaining({ precision: 4 }));
    expect(result).toEqual({ buffer: Buffer.from('csv'), filename: 'document.csv', precision: 4 });
  }
);
test.each(['xlsx', 'csv', 'pdf'])('serves %s as its real attachment format', async (format) => {
  const result = await exportPurchaseDocument('requests', 'doc-id', 'site-a', actor, format);
  expect(result.filename).toBe(`document.${format}`);
  expect(result.buffer.toString()).toBe(format);
});
test('refuses to render when the shared owner/site loader rejects access', async () => {
  prepared.preparePurchaseRequest.mockRejectedValueOnce(new Error('Tidak diizinkan'));
  await expect(exportPurchaseDocument('requests', 'other-document', 'site-a', actor, 'pdf')).rejects.toThrow(
    'Tidak diizinkan'
  );
  expect(renderers.toPdf).not.toHaveBeenCalled();
});
