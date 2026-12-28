const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const saleService = require('./sale.service');
const recurringService = require('./saleRecurring.service');
const report = require('./sale.report');
const saleOverview = require('./saleOverview.service');
const { getCreditApplicationsForSale } = require('../saleReturn/saleReturn.service');
const { API_ACTOR } = require('../../constant/actor');
const { SALE_STATUS } = require('./sale.constant');

module.exports.createSale = catchAsync(async (req, res) => {
  const payload = {
    ...req.body,
    site: req.site.id,
    attachments: req.files || [],
    isApiToken: req.user?.isApiToken,
  };
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const sale = await saleService.createSale(payload, performedBy);

  // "Save & Send": the sale is already saved, so a mail problem is reported next to it instead of failing the request
  if (req.body.sendEmail && sale.status === SALE_STATUS.SENT) {
    const emailResult = await saleService.trySendInvoiceEmail(sale.id, req.site.id);
    return ApiResponse.success(res, httpStatus.CREATED, 'Sale created successfully', { ...sale.toJSON(), ...emailResult });
  }
  return ApiResponse.success(res, httpStatus.CREATED, 'Sale created successfully', sale);
});

module.exports.createRecurringInvoices = catchAsync(async (req, res) => {
  const result = await recurringService.createRecurringInvoices(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Tagihan rutin massal diproses', result);
});

module.exports.getSales = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, sortBy, sortOrder, status, paymentStatus, excludeDraft, startDate, endDate, tags } =
    req.query;
  const customer = req.query.customer || req.query.customerId;
  const result = await saleService.getSales(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    sortBy,
    sortOrder,
    status,
    paymentStatus,
    excludeDraft,
    customer,
    startDate,
    endDate,
    tags,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get sales success', result);
});

module.exports.getSaleDetail = catchAsync(async (req, res) => {
  const sale = await saleService.getSaleById(req.params.saleId, req.site.id);
  const creditApplications = await getCreditApplicationsForSale(sale._id, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get sale detail success', {
    ...sale.toJSON(),
    creditApplications,
  });
});

module.exports.getSaleByTransactionNumber = catchAsync(async (req, res) => {
  const sale = await saleService.getSaleByTransactionNumber(req.params.transactionNumber, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get sale detail success', sale);
});

module.exports.updateSale = catchAsync(async (req, res) => {
  const payload = {
    ...req.body,
    attachments: req.files || [],
  };
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const sale = await saleService.updateSaleById(req.params.saleId, payload, req.site.id, performedBy);
  return ApiResponse.success(res, httpStatus.OK, 'Sale updated successfully', sale);
});

module.exports.deleteSale = catchAsync(async (req, res) => {
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  await saleService.deleteSaleById(req.params.saleId, req.site.id, performedBy);
  return ApiResponse.success(res, httpStatus.OK, 'Sale deleted successfully');
});

module.exports.printSalePdf = catchAsync(async (req, res) => {
  const buffer = await saleService.printSaleToPdf(req.params.saleId, req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=invoice-${req.params.saleId}.pdf`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.generateInvoiceLink = catchAsync(async (req, res) => {
  const sale = await saleService.generateInvoiceLink(req.params.saleId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Invoice link generated', {
    invoiceLink: sale.invoiceLink,
  });
});

module.exports.getPublicInvoice = catchAsync(async (req, res) => {
  const sale = await saleService.getSaleByInvoiceLink(req.params.linkToken);
  return ApiResponse.success(res, httpStatus.OK, 'Get public invoice success', sale);
});

module.exports.voidSale = catchAsync(async (req, res) => {
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const sale = await saleService.voidSaleById(req.params.saleId, req.site.id, performedBy);
  return ApiResponse.success(res, httpStatus.OK, 'Void sale success', sale);
});

module.exports.syncLateFee = catchAsync(async (req, res) => {
  const result = await saleService.syncLateFee(req.params.externalId, req.body.amount, req.site.id);
  if (result && result.noChange) {
    return ApiResponse.success(res, httpStatus.OK, result.message, null);
  }
  return ApiResponse.success(res, httpStatus.OK, 'Late fee sync requested successfully', result);
});

module.exports.syncSaleAdjustment = catchAsync(async (req, res) => {
  const result = await saleService.syncSaleAdjustment(req.params.externalId, req.body, req.site.id);
  if (result && result.noChange) {
    return ApiResponse.success(res, httpStatus.OK, result.message, null);
  }
  return ApiResponse.success(res, httpStatus.OK, 'Sale adjustment requested successfully', result);
});

module.exports.syncSaleAddItem = catchAsync(async (req, res) => {
  const result = await saleService.syncSaleAddItem(req.params.externalId, req.body, req.site.id);
  if (result && result.noChange) {
    return ApiResponse.success(res, httpStatus.OK, result.message, null);
  }
  return ApiResponse.success(res, httpStatus.OK, 'Sale add item requested successfully as pending change', result);
});

module.exports.syncSaleRemoveItem = catchAsync(async (req, res) => {
  const result = await saleService.syncSaleRemoveItem(
    req.params.externalId,
    { productIdentifier: req.params.productIdentifier, ...req.query, ...req.body },
    req.site.id
  );
  if (result && result.noChange) {
    return ApiResponse.success(res, httpStatus.OK, result.message, null);
  }
  return ApiResponse.success(res, httpStatus.OK, 'Sale remove item requested successfully as pending change', result);
});

module.exports.syncSaleRemoveItemPost = catchAsync(async (req, res) => {
  const productIdentifier =
    req.body.productIdentifier || req.body.productExternalCode || req.body.product || req.body.itemId;
  const result = await saleService.syncSaleRemoveItem(
    req.params.externalId,
    { productIdentifier, ...req.body },
    req.site.id
  );
  if (result && result.noChange) {
    return ApiResponse.success(res, httpStatus.OK, result.message, null);
  }
  return ApiResponse.success(res, httpStatus.OK, 'Sale remove item requested successfully as pending change', result);
});

module.exports.getReceivablesByCustomer = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search } = req.query;
  const result = await saleService.getReceivablesByCustomer(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get receivables by customer success', result);
});

module.exports.getReceivablesAging = catchAsync(async (req, res) => {
  const result = await report.getReceivablesAging(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Laporan piutang per customer berhasil diambil', result);
});

module.exports.exportReceivablesAging = catchAsync(async (req, res) => {
  const buffer = await report.exportReceivablesAging(req.site.id, req.query);
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': 'attachment; filename=piutang-per-customer.xlsx',
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.getReceivableInvoices = catchAsync(async (req, res) => {
  const result = await report.getReceivableInvoices(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Rincian piutang customer berhasil diambil', result);
});

module.exports.getSalesByCustomer = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, sortBy, sortOrder, status, paymentStatus, excludeDraft, startDate, endDate, tags } =
    req.query;
  const { customerId } = req.params;

  const result = await saleService.getSales(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    sortBy,
    sortOrder,
    status,
    paymentStatus,
    excludeDraft,
    customer: customerId,
    startDate,
    endDate,
    tags,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get sales by customer success', result);
});

module.exports.exportSalesByCustomer = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { customerId } = req.params;
  const buffer = await saleService.exportSalesByCustomer(siteId, customerId);

  res.setHeader('Content-Disposition', `attachment; filename="sales-customer-${customerId}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});

module.exports.sendSale = catchAsync(async (req, res) => {
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const sale = await saleService.sendSale(req.params.saleId, req.site.id, performedBy, { emails: req.body.emails });
  const emailResult = req.body.sendEmail ? await saleService.trySendInvoiceEmail(sale.id, req.site.id) : {};
  return ApiResponse.success(res, httpStatus.OK, 'Sale sent successfully', { ...sale.toJSON(), ...emailResult });
});

module.exports.sendInvoiceReminder = catchAsync(async (req, res) => {
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const { recipients } = await saleService.sendInvoiceReminder(req.params.saleId, req.site.id, performedBy, req.body);
  return ApiResponse.success(res, httpStatus.OK, 'Pengingat pembayaran berhasil dikirim', {
    sent: true,
    recipientCount: recipients.length,
  });
});

module.exports.getReceivableSummary = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { startDate, endDate } = req.query;
  const summary = await saleService.getReceivableSummary(siteId, { startDate, endDate });
  return ApiResponse.success(res, httpStatus.OK, 'Get receivable summary success', summary);
});

module.exports.getSaleOverview = catchAsync(async (req, res) => {
  const overview = await saleOverview.getSaleOverview(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Ringkasan penjualan berhasil diambil', overview);
});

module.exports.getStatusCounts = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { search, tags, startDate, endDate } = req.query;
  const customer = req.query.customer || req.query.customerId;
  const counts = await saleService.getStatusCounts(siteId, { search, customer, tags, startDate, endDate });
  return ApiResponse.success(res, httpStatus.OK, 'Get sale status counts success', counts);
});
