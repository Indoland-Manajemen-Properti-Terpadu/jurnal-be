const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const settingService = require('../setting/setting.service');
const companyProfileService = require('../companyProfile/companyProfile.service');
const requestService = require('../purchaseRequest/purchaseRequest.service');
const orderService = require('../purchaseOrder/purchaseOrder.service');
const receiptService = require('../goodsReceipt/goodsReceipt.service');
const billService = require('../purchaseBill/purchaseBill.service');
const paymentService = require('../purchasePayment/paymentRequest.service');
const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
const { buildPurchaseList, idOf } = require('./purchase.list.calc');
const builders = require('./purchase.list.export');

/** Warehouse-only access to orders does not confer access to their prices or vendor debt. */
const canReadPrices = (actor) =>
  menuAccess.can(actor, MENU.PURCHASE, ACCESS_METHOD.CREATE) ||
  menuAccess.can(actor, MENU.PURCHASE, ACCESS_METHOD.UPDATE) ||
  menuAccess.can(
    actor,
    [
      MENU.PURCHASE_APPROVAL_PROC,
      MENU.PURCHASE_APPROVAL_REORDER,
      MENU.PURCHASE_APPROVAL_PRICE,
      MENU.PURCHASE_PAYMENT_REQUEST,
      MENU.PURCHASE_PAYMENT,
      MENU.PURCHASE_REPORT,
    ],
    ACCESS_METHOD.READ
  );

/** Load vouchers once, including each PR allocation and the vendor, without expanding unrelated documents. */
const vouchersFor = async (requests, site) => {
  const ids = requests.map((request) => idOf(request));
  const linkedIds = requests
    .flatMap((request) => [
      request.paymentVoucher,
      ...(request.paymentVouchers || []),
      ...(request.items || []).map((item) => item.voucher),
    ])
    .filter(Boolean)
    .map(idOf);
  const vouchers = await PurchasePayment.find({
    site,
    $or: [{ paymentRequests: { $in: ids } }, { 'items.paymentRequest': { $in: ids } }, { _id: { $in: linkedIds } }],
  })
    .setOptions({ autopopulate: false })
    .select('transactionNumber vendor status totalAmount items paymentRequests')
    .populate({ path: 'vendor', select: 'displayName companyName' })
    .sort({ transactionNumber: 1, _id: 1 })
    .lean();
  return new Map(
    requests.map((request) => {
      const key = idOf(request);
      const linked = new Set(
        [request.paymentVoucher, ...(request.paymentVouchers || []), ...(request.items || []).map((item) => item.voucher)]
          .filter(Boolean)
          .map(idOf)
      );
      return [
        key,
        vouchers.filter(
          (voucher) =>
            linked.has(idOf(voucher)) ||
            (voucher.paymentRequests || []).some((id) => idOf(id) === key) ||
            (voucher.items || []).some((item) => idOf(item.paymentRequest) === key)
        ),
      ];
    })
  );
};

/** Export all documents matching the existing list filters and actor scope, independent of the current page. */
const exportPurchaseList = async (kind, site, query, actor) => {
  const { format = 'xlsx', page, limit, ...filters } = query;
  const precision = await settingService.getDecimalPrecision(site);
  const options = { all: true, precision };
  const readers = {
    requests: () => requestService.getPurchaseRequests(site, filters, actor, options),
    orders: () => orderService.getPurchaseOrders(site, filters, options),
    receipts: () => receiptService.getGoodsReceipts(site, filters, options),
    bills: () => billService.getPurchaseBills(site, filters, options),
    payments: () => paymentService.getPaymentRequests(site, filters, options),
  };
  const { results } = await readers[kind]();
  if (!results.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada dokumen sesuai filter untuk diekspor');
  const [company, vouchersByRequest] = await Promise.all([
    companyProfileService.getCompanyForDocuments(site),
    kind === 'payments' ? vouchersFor(results, site) : new Map(),
  ]);
  const report = buildPurchaseList(kind, results, { precision, prices: canReadPrices(actor), vouchersByRequest });
  const render = { xlsx: builders.toXlsx, csv: builders.toCsv, pdf: builders.toPdf }[format];
  const buffer = await render(report, company);
  return { buffer, filename: `${report.filename}.${format}`, precision };
};

module.exports = { exportPurchaseList, canReadPrices, vouchersFor };
