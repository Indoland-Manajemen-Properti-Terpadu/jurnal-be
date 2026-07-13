/* eslint-disable no-restricted-syntax */
/* eslint-disable no-await-in-loop */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment');
const crypto = require('crypto');
const { SalePayment } = require('./salePayment.model');
const { Sale } = require('../sale/sale.model');
const { SALE_STATUS } = require('../sale/sale.constant');
const settingService = require('../setting/setting.service');
const journalService = require('../journal/journal.service');
const MediasModule = require('../medias');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

/**
 * Create a sale payment and auto-create journal entry
 * @param {Object} data
 * @returns {Promise<SalePayment>}
 */
const createSalePayment = async (data) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    // Get the sale
    let saleQuery;
    if (mongoose.Types.ObjectId.isValid(data.sale)) {
      saleQuery = { $or: [{ _id: data.sale }, { externalId: data.sale }], site: data.site };
    } else {
      saleQuery = { externalId: data.sale, site: data.site };
    }

    const sale = await Sale.findOne(saleQuery).session(session);

    if (!sale) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Sale not found');
    }

    if (sale.status === SALE_STATUS.PAID) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Sale is already fully paid');
    }
    if (sale.status === SALE_STATUS.VOID) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot make payment on a voided sale');
    }

    // Validate amount
    if (data.amount <= 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Payment amount must be greater than 0');
    }
    if (data.amount > sale.remainingAmount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Payment amount exceeds remaining amount');
    }

    // Generate transaction number
    if (!data.transactionNumber) {
      try {
        data.transactionNumber = await settingService.generateNextNumber(data.site, 'invoice');
      } catch (err) {
        data.transactionNumber = `PAY-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      }
    }

    // Upload attachments
    let attachments = [];
    if (data.attachments && data.attachments.length > 0) {
      attachments = await MediasModule.service.uploadFiles(data.attachments, data.site);
    }

    // Get account mappings for journal entries
    const arMapping = await settingService.getAccountMappingByKey(data.site, 'accounts_receivable');
    const revenueMapping = await settingService.getAccountMappingByKey(data.site, 'sales_revenue');

    if (!arMapping.account) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping "Piutang Usaha" not configured');
    }
    if (!revenueMapping.account) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Account mapping "Pendapatan Penjualan" not configured');
    }

    // Check if this is the first payment for this sale
    const existingPayments = await SalePayment.countDocuments({ sale: sale._id, deleted: false }).session(session);
    const isFirstPayment = existingPayments === 0;

    // Build journal transaction details
    const transactionDetail = [];

    // Debit: deposit account (bank/cash) — the money is received into this account
    transactionDetail.push({
      account: data.depositAccount,
      description: `Penerimaan bayaran ${sale.transactionNumber}`,
      debit: data.amount,
      credit: 0,
    });

    if (isFirstPayment && data.amount < sale.finalAmount) {
      // First payment and partial: 
      // Credit sales revenue for full finalAmount
      // Debit AR for outstanding amount (finalAmount - paymentAmount)
      const outstanding = sale.finalAmount - data.amount;

      // Debit: Piutang usaha for outstanding
      transactionDetail.push({
        account: arMapping.account._id || arMapping.account,
        description: `Piutang penjualan ${sale.transactionNumber}`,
        debit: outstanding,
        credit: 0,
      });

      // Credit: Pendapatan penjualan for full amount
      transactionDetail.push({
        account: revenueMapping.account._id || revenueMapping.account,
        description: `Pendapatan penjualan ${sale.transactionNumber}`,
        debit: 0,
        credit: sale.finalAmount,
      });
    } else if (isFirstPayment && data.amount === sale.finalAmount) {
      // First payment and full payment:
      // Credit: Pendapatan penjualan for full amount
      transactionDetail.push({
        account: revenueMapping.account._id || revenueMapping.account,
        description: `Pendapatan penjualan ${sale.transactionNumber}`,
        debit: 0,
        credit: data.amount,
      });
    } else {
      // Subsequent payment — reduce AR
      // Credit: Piutang usaha for payment amount
      transactionDetail.push({
        account: arMapping.account._id || arMapping.account,
        description: `Pelunasan piutang ${sale.transactionNumber}`,
        debit: 0,
        credit: data.amount,
      });
    }

    // Generate journal transaction number
    const journalTrxNumber = await journalService.generateTransactionNumber(data.site);

    // Create journal transaction
    const journalTrx = await journalService.createJournalTransaction(
      {
        transactionNumber: journalTrxNumber,
        transactionDate: data.paymentDate,
        transactionType: 'DEFAULT',
        transactionDetail,
        notes: `Penerimaan bayaran penjualan ${sale.transactionNumber}`,
        site: data.site,
      },
      session
    );

    // Create sale payment
    const paymentData = {
      ...data,
      attachments: attachments.map((a) => a._id),
      journalTransaction: journalTrx._id,
    };

    const [salePayment] = await SalePayment.create([paymentData], { session });

    // Update sale payment tracking
    sale.paidAmount += data.amount;
    sale.remainingAmount = sale.finalAmount - sale.paidAmount;

    if (sale.remainingAmount <= 0) {
      sale.status = SALE_STATUS.PAID;
      sale.remainingAmount = 0;
    } else {
      sale.status = SALE_STATUS.PARTIAL_PAID;
    }

    await sale.save({ session });

    await session.commitTransaction();
    logger.info(`Sale payment created: ${salePayment.transactionNumber}`, { id: salePayment._id });

    return salePayment;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Get all payments for a sale
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Array<SalePayment>>}
 */
const getPaymentsBySale = async (saleId, siteId) => {
  let query;
  if (mongoose.Types.ObjectId.isValid(saleId)) {
    query = {
      $or: [{ _id: saleId }, { externalId: saleId }],
      site: toObjectId(siteId, 'siteId'),
    };
  } else {
    query = {
      externalId: saleId,
      site: toObjectId(siteId, 'siteId'),
    };
  }

  const sale = await Sale.findOne(query).select('_id');
  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sale not found');
  }

  const payments = await SalePayment.find({
    sale: sale._id,
    site: toObjectId(siteId, 'siteId'),
  }).sort({ paymentDate: -1 });
  return payments;
};

/**
 * Get sale payment by id
 * @param {string} paymentId
 * @param {string} siteId
 * @returns {Promise<SalePayment>}
 */
const getSalePaymentById = async (paymentId, siteId) => {
  const payment = await SalePayment.findOne({
    _id: toObjectId(paymentId, 'paymentId'),
    site: toObjectId(siteId, 'siteId'),
  });
  if (!payment) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sale payment not found');
  }
  return payment;
};

/**
 * Delete sale payment (reverses journal + updates sale)
 * @param {string} paymentId
 * @param {string} siteId
 * @returns {Promise<SalePayment>}
 */
const deleteSalePayment = async (paymentId, siteId) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const payment = await SalePayment.findOne({
      _id: toObjectId(paymentId, 'paymentId'),
      site: toObjectId(siteId, 'siteId'),
    }).session(session);

    if (!payment) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Sale payment not found');
    }

    // Reverse journal entry
    if (payment.journalTransaction) {
      const journalId = payment.journalTransaction._id || payment.journalTransaction;
      await journalService.deleteJournalTransaction(journalId);
    }

    // Update sale
    const sale = await Sale.findById(payment.sale._id || payment.sale).session(session);
    if (sale) {
      sale.paidAmount -= payment.amount;
      sale.remainingAmount = sale.finalAmount - sale.paidAmount;

      if (sale.paidAmount <= 0) {
        sale.paidAmount = 0;
        sale.remainingAmount = sale.finalAmount;
        sale.status = SALE_STATUS.SENT;
      } else {
        sale.status = SALE_STATUS.PARTIAL_PAID;
      }
      await sale.save({ session });
    }

    await payment.delete({ session });

    await session.commitTransaction();
    logger.info(`Sale payment deleted: ${payment.transactionNumber}`, { id: payment._id });
    return payment;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Generate receipt HTML
 * @param {Object} payment
 * @returns {string}
 */
const generateReceiptHtml = (payment) => {
  const sale = payment.sale || {};
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Kwitansi ${payment.transactionNumber}</title>
  <style>
    body { font-family: Arial, sans-serif; font-size: 12px; color: #333; margin: 30px; }
    h1 { color: #1a56db; font-size: 22px; }
    .info { margin: 10px 0; }
    .info strong { display: inline-block; width: 180px; }
    .amount-box { border: 2px solid #1a56db; padding: 15px; margin: 20px 0; text-align: center; }
    .amount-box .label { font-size: 14px; color: #666; }
    .amount-box .value { font-size: 24px; font-weight: bold; color: #1a56db; }
    .footer { margin-top: 50px; }
    .signature { margin-top: 60px; display: flex; justify-content: space-between; }
    .signature div { text-align: center; width: 200px; }
    .signature .line { border-top: 1px solid #333; margin-top: 60px; padding-top: 5px; }
  </style>
</head>
<body>
  <h1>KWITANSI</h1>
  <div class="info"><strong>No Kwitansi:</strong> ${payment.transactionNumber}</div>
  <div class="info"><strong>Tanggal Pembayaran:</strong> ${moment(payment.paymentDate).format('DD/MM/YYYY')}</div>
  <div class="info"><strong>No Penjualan:</strong> ${sale.transactionNumber || '-'}</div>
  <div class="info"><strong>Pelanggan:</strong> ${sale.customer ? sale.customer.displayName : '-'}</div>
  <div class="info"><strong>Cara Pembayaran:</strong> ${payment.paymentMethod ? payment.paymentMethod.name : '-'}</div>
  <div class="info"><strong>Setor Ke:</strong> ${payment.depositAccount ? payment.depositAccount.name : '-'}</div>

  <div class="amount-box">
    <div class="label">Jumlah Pembayaran</div>
    <div class="value">Rp ${payment.amount.toLocaleString('id-ID')}</div>
  </div>

  ${payment.memo ? `<div class="info"><strong>Memo:</strong> ${payment.memo}</div>` : ''}

  <div class="signature">
    <div><div class="line">Penerima</div></div>
    <div><div class="line">Pembayar</div></div>
  </div>
</body>
</html>`;
};

/**
 * Print receipt to PDF
 * @param {string} paymentId
 * @param {string} siteId
 * @returns {Promise<Buffer>}
 */
const printReceiptToPdf = async (paymentId, siteId) => {
  const payment = await getSalePaymentById(paymentId, siteId);
  const html = generateReceiptHtml(payment);
  const pdf = require('html-pdf');

  return new Promise((resolve, reject) => {
    pdf.create(html, { format: 'A4', border: { top: '15mm', bottom: '15mm', left: '15mm', right: '15mm' } }).toBuffer(
      (err, buffer) => {
        if (err) reject(new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Failed to generate receipt PDF'));
        else resolve(buffer);
      }
    );
  });
};

module.exports = {
  createSalePayment,
  getPaymentsBySale,
  getSalePaymentById,
  deleteSalePayment,
  printReceiptToPdf,
  generateReceiptHtml,
};
