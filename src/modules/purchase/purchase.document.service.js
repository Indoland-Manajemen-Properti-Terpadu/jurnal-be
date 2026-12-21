const settingService = require('../setting/setting.service');
const prepared = require('./purchase.print');
const { canReadPrices } = require('./purchase.access');
const { buildPurchaseDocument } = require('./purchase.document.calc');
const exporters = require('./purchase.document.export');

/** Load the same site-scoped, owner-checked data as print and export the complete document. */
const exportPurchaseDocument = async (kind, documentId, site, actor, format = 'xlsx') => {
  const precision = await settingService.getDecimalPrecision(site);
  const options = { precision, prices: canReadPrices(actor) };
  const readers = {
    requests: () => prepared.preparePurchaseRequest(documentId, site, actor, options),
    procurement: () => prepared.preparePurchaseProcurement(documentId, site, actor, options),
    orders: () => prepared.preparePurchaseOrder(documentId, site, options),
    receipts: () => prepared.prepareGoodsReceipt(documentId, site, options),
    bills: () => prepared.preparePurchaseBill(documentId, site, options),
    payments: () => prepared.preparePaymentRequest(documentId, site, actor, options),
    vouchers: () => prepared.preparePurchasePayment(documentId, site, options),
  };
  const loaded = await readers[kind]();
  const model = buildPurchaseDocument(kind, loaded.data);
  const render = { xlsx: exporters.toXlsx, csv: exporters.toCsv, pdf: exporters.toPdf }[format];
  return { buffer: await render(model), filename: loaded.filename.replace(/\.pdf$/, `.${format}`), precision };
};

module.exports = { exportPurchaseDocument };
