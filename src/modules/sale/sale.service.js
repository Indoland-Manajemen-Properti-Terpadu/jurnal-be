/* eslint-disable prettier/prettier */
/* eslint-disable no-restricted-syntax */
/* eslint-disable no-await-in-loop */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment');
const crypto = require('crypto');
const pdf = require('html-pdf');
const {
  Sale
} = require('./sale.model');
const {
  Tax
} = require('../tax/tax.model');
const {
  Product
} = require('../product/product.model');
const {
  Contact
} = require('../contact/contact.model');
const { PaymentTerm } = require('../paymentTerm/paymentTerm.model');
const { PendingChange } = require('../pendingChange/pendingChange.model');
const { PENDING_CHANGE_TYPE, PENDING_CHANGE_STATUS } = require('../pendingChange/pendingChange.constant');
const settingService = require('../setting/setting.service');
const journalService = require('../journal/journal.service');
const MediasModule = require('../medias');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const {
  SALE_STATUS,
  DISCOUNT_TYPE
} = require('./sale.constant');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Backend calculation — recalculates all totals from items to ensure consistency
 * @param {Object} data - Sale input data
 * @returns {Object} - Calculated totals
 */
const calculateSaleTotals = async (data) => {
  const {
    items,
    isPriceIncludeTax,
    discountType,
    discountValue,
    withholdingType,
    withholdingValue
  } = data;

  let subtotal = 0;
  let totalTax = 0;
  const calculatedItems = [];

  for (const item of items) {
    let tax = null;
    let taxRate = 0;
    if (item.tax) {
      tax = await Tax.findById(item.tax);
      if (tax) {
        taxRate = tax.rate / 100;
      }
    }

    const qty = Number(item.quantity);
    const price = Number(item.unitPrice);
    let itemAmount;
    let itemTaxAmount;

    if (isPriceIncludeTax && taxRate > 0) {
      // Price already includes tax — extract the base amount
      const baseAmount = (qty * price) / (1 + taxRate);
      itemTaxAmount = qty * price - baseAmount;
      itemAmount = baseAmount;
    } else {
      itemAmount = qty * price;
      itemTaxAmount = itemAmount * taxRate;
    }

    subtotal += itemAmount;
    totalTax += itemTaxAmount;

    calculatedItems.push({
      ...item,
      quantity: qty,
      unitPrice: price,
      taxAmount: Math.round(itemTaxAmount),
      amount: Math.round(itemAmount),
    });
  }

  subtotal = Math.round(subtotal);
  totalTax = Math.round(totalTax);

  // Calculate discount
  let discountAmount = 0;
  if (discountType === DISCOUNT_TYPE.PERCENTAGE && discountValue > 0) {
    discountAmount = Math.round(subtotal * (discountValue / 100));
  } else if (discountType === DISCOUNT_TYPE.NOMINAL && discountValue > 0) {
    discountAmount = Math.round(discountValue);
  }

  const total = subtotal - discountAmount + totalTax;

  // Calculate withholding
  let withholdingAmount = 0;
  if (withholdingType === DISCOUNT_TYPE.PERCENTAGE && withholdingValue > 0) {
    withholdingAmount = Math.round(subtotal * (withholdingValue / 100));
  } else if (withholdingType === DISCOUNT_TYPE.NOMINAL && withholdingValue > 0) {
    withholdingAmount = Math.round(withholdingValue);
  }

  const finalAmount = total - withholdingAmount;

  return {
    items: calculatedItems,
    subtotal,
    taxAmount: totalTax,
    discountAmount,
    total,
    withholdingAmount,
    finalAmount,
    remainingAmount: finalAmount,
  };
};

/**
 * Create a sale
 * @param {Object} data
 * @param {string} performedBy
 * @returns {Promise<Sale>}
 */
const createSale = async (data, performedBy = null) => {
  // Create a copy to avoid mutating the input parameter
  const saleData = {
    ...data
  };

  // Validate customer
  let customerQuery;
  if (mongoose.Types.ObjectId.isValid(saleData.customer)) {
    customerQuery = {
      $or: [{
        _id: saleData.customer
      }, {
        external_id: saleData.customer
      }],
      site: saleData.site,
    };
  } else {
    customerQuery = {
      external_id: saleData.customer,
      site: saleData.site
    };
  }

  const customer = await Contact.findOne(customerQuery);
  if (!customer) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Customer not found');
  }

  // Reassign to ensure it is saved as ObjectId
  saleData.customer = customer._id;

  // Validate payment term and due date
  if (saleData.paymentTerm) {
    const paymentTerm = await PaymentTerm.findOne({
      _id: saleData.paymentTerm,
      site: saleData.site
    });
    if (!paymentTerm) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Payment term not found');
    }

    // If not Custom (days > 0), calculate due date from transaction date
    if (paymentTerm.name !== 'Custom') {
      const expectedDueDate = moment(saleData.transactionDate).add(paymentTerm.days, 'days').startOf('day');
      const providedDueDate = moment(saleData.dueDate).startOf('day');
      if (!providedDueDate.isSame(expectedDueDate)) {
        // Automatically correct the due date
        saleData.dueDate = expectedDueDate.toDate();
      }
    }
  }

  // Validate products
  const productCache = {};
  for (let i = 0; i < saleData.items.length; i++) {
    const item = saleData.items[i];
    const product = await Product.findOne({ _id: item.product, site: saleData.site });
    if (!product) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Product ${item.product} not found`);
    }
    productCache[item.product] = product;
    
    if (product.sellingInfo) {
      if (product.sellingInfo.salesAccount) {
        saleData.items[i].salesAccount = product.sellingInfo.salesAccount;
      }
      if (product.sellingInfo.accountReceivable) {
        saleData.items[i].accountReceivable = product.sellingInfo.accountReceivable;
      }
    }
  }

  // Generate transaction number if not provided
  if (!saleData.transactionNumber) {
    try {
      saleData.transactionNumber = await settingService.generateNextNumber(saleData.site, 'invoice');
    } catch (err) {
      // Fallback: generate a simple number
      saleData.transactionNumber = `INV-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }
  }

  // Check unique externalId
  if (saleData.externalId) {
    const existing = await Sale.findOne({
      externalId: saleData.externalId,
      site: saleData.site
    });
    if (existing) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'External ID already exists');
    }
  }

  // Backend calculation
  const calculated = await calculateSaleTotals(saleData);

  // Upload attachments
  let attachments = [];
  if (saleData.attachments && saleData.attachments.length > 0) {
    attachments = await MediasModule.service.uploadFiles(saleData.attachments, saleData.site);
  }

  const finalSaleData = {
    ...saleData,
    ...calculated,
    paidAmount: 0,
    attachments: attachments.map((a) => a._id),
    status: SALE_STATUS.SENT,
  };

  const sale = await Sale.create(finalSaleData);
  logger.info(`Sale created: ${sale.transactionNumber}`, {
    id: sale._id
  });

  // Auto Journal Logic
  let isSaleUpdated = false;
  const globalArMapping = await settingService.getAccountMappingByKey(saleData.site, 'accounts_receivable');
  const globalRevenueMapping = await settingService.getAccountMappingByKey(saleData.site, 'sales_revenue');

  for (let i = 0; i < sale.items.length; i++) {
    const item = sale.items[i];
    const accountReceivableId = item.accountReceivable || globalArMapping?.account?._id || globalArMapping?.account;
    const salesAccountId = item.salesAccount || globalRevenueMapping?.account?._id || globalRevenueMapping?.account;

    if (accountReceivableId && salesAccountId) {
      const qty = Number(item.quantity) || 0;
      const price = Number(item.unitPrice) || 0;
      const amount = qty * price;

      if (amount > 0) {
        let productName = 'Unknown Product';
        if (item.product && item.product.name) {
          productName = item.product.name;
        } else {
          const productId = item.product?._id ? item.product._id.toString() : item.product?.toString();
          const product = productCache[productId];
          if (product) productName = product.name;
        }
        
        const journalDetails = [];
        
        journalDetails.push({
          account: accountReceivableId,
          debit: amount,
          credit: 0,
          description: `Auto Journal AR for Sale ${sale.transactionNumber} - ${productName}`,
        });
        
        journalDetails.push({
          account: salesAccountId,
          debit: 0,
          credit: amount,
          description: `Auto Journal Sales for Sale ${sale.transactionNumber} - ${productName}`,
        });
        
        try {
          const journal = await journalService.createJournalTransaction({
            site: sale.site,
            transactionDate: sale.transactionDate,
            description: `Auto journal for Sale ${sale.transactionNumber} - ${productName}`,
            transactionDetail: journalDetails,
          }, null, performedBy);
          
          sale.items[i].journalTransaction = journal._id;
          isSaleUpdated = true;
          logger.info(`Auto journal created for Sale Item: ${sale.transactionNumber} - ${productName}`);
        } catch (error) {
          logger.error(`Failed to create auto journal for Sale Item ${sale.transactionNumber} - ${productName}:`, error);
        }
      }
    }
  }

  if (isSaleUpdated) {
    await sale.save();
  }

  return sale;
};

/**
 * Get all sales with filter, search, pagination
 * @param {string} siteId
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const getSales = async (
  siteId, {
    page = 1,
    limit = 10,
    search,
    externalId,
    sortBy = 'createdAt',
    sortOrder = 'desc',
    status,
    customer,
    startDate,
    endDate,
    tags
  } = {}
) => {
  const filter = {
    site: toObjectId(siteId, 'siteId')
  };

  if (externalId) {
    filter.externalId = externalId;
  }

  if (search) {
    const escapedSearch = escapeRegex(String(search));
    filter.$or = [{
        transactionNumber: {
          $regex: escapedSearch,
          $options: 'i'
        }
      },
      {
        customerRefNumber: {
          $regex: escapedSearch,
          $options: 'i'
        }
      },
      {
        memo: {
          $regex: escapedSearch,
          $options: 'i'
        }
      },
    ];
  }

  if (status) filter.status = status;
  if (customer) filter.customer = toObjectId(customer, 'customer');
  if (tags) {
    const tagsArray = Array.isArray(tags) ? tags : tags.split(',').filter(Boolean);
    if (tagsArray.length > 0) {
      filter.tags = {
        $in: tagsArray.map((tag) => toObjectId(tag.trim(), 'tagId'))
      };
    }
  }
  if (startDate || endDate) {
    filter.transactionDate = {};
    if (startDate) filter.transactionDate.$gte = moment(startDate).startOf('day').toDate();
    if (endDate) filter.transactionDate.$lte = moment(endDate).endOf('day').toDate();
  }

  const ALLOWED_SORT = ['createdAt', 'transactionDate', 'transactionNumber', 'finalAmount', 'dueDate', 'status'];
  const safeSortBy = ALLOWED_SORT.includes(sortBy) ? sortBy : 'createdAt';
  const sort = {
    [safeSortBy]: sortOrder === 'asc' ? 1 : -1
  };
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    Sale.find(filter)
    .setOptions({
      autopopulate: false
    })
    .populate({
      path: 'customer',
      select: 'displayName',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'paymentTerm',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'attachments',
      select: 'url filename',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.tax',
      select: 'name rate',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'tags',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .sort(sort).skip(skip).limit(limit),
    Sale.countDocuments(filter),
  ]);

  return {
    data,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    },
  };
};

/**
 * Get sale by id
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const getSaleById = async (saleId, siteId) => {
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

  const sale = await Sale.findOne(query)
    .setOptions({
      autopopulate: false
    })
    .populate({
      path: 'customer',
      select: 'displayName',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'paymentTerm',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'attachments',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.tax',
      select: 'name rate',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'tags',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'withholdingAccount',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.productCategory',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.sellingInfo.salesTax',
      select: 'name rate',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.sellingInfo.salesAccount',
      select: 'name',
      options: {
        autopopulate: false
      }
    });

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sale not found');
  }
  return sale;
};

/**
 * Get sale by transaction number
 * @param {string} transactionNumber
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const getSaleByTransactionNumber = async (transactionNumber, siteId) => {
  const sale = await Sale.findOne({
      transactionNumber,
      site: toObjectId(siteId, 'siteId'),
    })
    .setOptions({
      autopopulate: false
    })
    .populate({
      path: 'customer',
      select: 'displayName',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'paymentTerm',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'attachments',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.tax',
      select: 'name rate',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'tags',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'withholdingAccount',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.productCategory',
      select: 'name',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.sellingInfo.salesTax',
      select: 'name rate',
      options: {
        autopopulate: false
      }
    })
    .populate({
      path: 'items.product.sellingInfo.salesAccount',
      select: 'name',
      options: {
        autopopulate: false
      }
    });

  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sale not found');
  }
  return sale;
};

/**
 * Update sale by id
 * @param {string} saleId
 * @param {Object} data
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const updateSaleById = async (saleId, data, siteId) => {
  const sale = await getSaleById(saleId, siteId);

  // Create a copy to avoid mutating the input parameter
  const updateData = {
    ...data
  };

  if (sale.status === SALE_STATUS.PAID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot update a fully paid sale');
  }
  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot update a voided sale');
  }

  // Recalculate if items changed
  if (updateData.items) {
    const calculated = await calculateSaleTotals(updateData);
    Object.assign(updateData, calculated);
    updateData.remainingAmount = calculated.finalAmount - sale.paidAmount;
  }

  // Upload new attachments
  if (updateData.attachments && Array.isArray(updateData.attachments) && updateData.attachments.length > 0 && updateData.attachments[0].path) {
    const attachments = await MediasModule.service.uploadFiles(updateData.attachments, siteId);
    updateData.attachments = [...(sale.attachments || []).map((a) => a._id || a), ...attachments.map((a) => a._id)];
  }

  // Validate due date with payment term
  if (updateData.paymentTerm || updateData.dueDate) {
    const ptId = updateData.paymentTerm || sale.paymentTerm;
    if (ptId) {
      const pt = await PaymentTerm.findById(ptId);
      if (pt && pt.name !== 'Custom') {
        const txDate = updateData.transactionDate || sale.transactionDate;
        updateData.dueDate = moment(txDate).add(pt.days, 'days').toDate();
      }
    }
  }

  Object.assign(sale, updateData);
  await sale.save();
  logger.info(`Sale updated: ${sale.transactionNumber}`, {
    id: sale._id
  });
  return sale;
};

/**
 * Delete sale by id (soft delete)
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const deleteSaleById = async (saleId, siteId) => {
  const sale = await getSaleById(saleId, siteId);
  if (sale.paidAmount > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot delete a sale that has payments');
  }
  await sale.delete();
  logger.info(`Sale deleted: ${sale.transactionNumber}`, {
    id: sale._id
  });
  return sale;
};

/**
 * Void sale by id
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const voidSaleById = async (saleId, siteId) => {
  const sale = await getSaleById(saleId, siteId);

  if (sale.status === SALE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Sale is already voided');
  }

  if (sale.paidAmount > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot void a sale that has payments. Please delete payments first.');
  }

  sale.status = SALE_STATUS.VOID;
  await sale.save();
  logger.info(`Sale voided: ${sale.transactionNumber}`, { id: sale._id });

  // Auto Journal Reversal Logic
  const globalArMapping = await settingService.getAccountMappingByKey(siteId, 'accounts_receivable');
  const globalRevenueMapping = await settingService.getAccountMappingByKey(siteId, 'sales_revenue');

  for (const item of sale.items) {
    const accountReceivableId = item.accountReceivable || globalArMapping?.account?._id || globalArMapping?.account;
    const salesAccountId = item.salesAccount || globalRevenueMapping?.account?._id || globalRevenueMapping?.account;

    if (accountReceivableId && salesAccountId) {
      const qty = Number(item.quantity) || 0;
      const price = Number(item.unitPrice) || 0;
      const amount = qty * price;

      if (amount > 0) {
        const productName = item.product ? item.product.name : 'Unknown Product';
        const journalDetails = [];
        
        journalDetails.push({
          account: salesAccountId,
          debit: amount,
          credit: 0,
          description: `Auto Journal Reversal Sales for Voided Sale ${sale.transactionNumber} - ${productName}`,
        });
        
        journalDetails.push({
          account: accountReceivableId,
          debit: 0,
          credit: amount,
          description: `Auto Journal Reversal AR for Voided Sale ${sale.transactionNumber} - ${productName}`,
        });
        
        try {
          await journalService.createJournalTransaction({
            site: sale.site,
            transactionDate: new Date(),
            description: `Auto journal reversal for Voided Sale ${sale.transactionNumber} - ${productName}`,
            transactionDetail: journalDetails,
          });
          logger.info(`Auto journal reversal created for Voided Sale Item: ${sale.transactionNumber} - ${productName}`);
        } catch (error) {
          logger.error(`Failed to create auto journal reversal for Voided Sale Item ${sale.transactionNumber} - ${productName}:`, error);
        }
      }
    }
  }

  // Late Fee Reversal Logic
  if (sale.lateFeeAmount > 0) {
    const lateFeeReceivableMapping = await settingService.getAccountMappingByKey(siteId, 'late_fee_receivable');
    const lateFeeMapping = await settingService.getAccountMappingByKey(siteId, 'late_fee_revenue');

    if (lateFeeReceivableMapping?.account && lateFeeMapping?.account) {
      const journalDetails = [];
      
      journalDetails.push({
        account: lateFeeMapping.account,
        debit: sale.lateFeeAmount,
        credit: 0,
        description: `Auto Journal Reversal Pendapatan Denda for Voided Sale ${sale.transactionNumber}`,
      });
      
      journalDetails.push({
        account: lateFeeReceivableMapping.account,
        debit: 0,
        credit: sale.lateFeeAmount,
        description: `Auto Journal Reversal Piutang Denda for Voided Sale ${sale.transactionNumber}`,
      });
      
      try {
        await journalService.createJournalTransaction({
          site: sale.site,
          transactionDate: new Date(),
          description: `Auto journal reversal denda for Voided Sale ${sale.transactionNumber}`,
          transactionDetail: journalDetails,
        });
        logger.info(`Auto journal reversal denda created for Voided Sale: ${sale.transactionNumber}`);
      } catch (error) {
        logger.error(`Failed to create auto journal reversal denda for Voided Sale ${sale.transactionNumber}:`, error);
      }
    } else {
      logger.warn(`Could not reverse late fee for sale ${sale.transactionNumber} because account mappings are missing.`);
    }
  }

  return sale;
};

/**
 * Request to sync late fee (creates a pending change)
 * @param {string} externalId 
 * @param {number} amount 
 * @param {string} siteId 
 * @returns {Promise<PendingChange>}
 */
const syncLateFee = async (externalId, amount, siteId) => {
  const sale = await Sale.findOne({ externalId, site: toObjectId(siteId, 'siteId') });
  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, `Sale with externalId ${externalId} not found`);
  }

  // Validate mapping accounts before allowing the sync request
  const lateFeeReceivableMapping = await settingService.getAccountMappingByKey(siteId, 'late_fee_receivable');
  const lateFeeMapping = await settingService.getAccountMappingByKey(siteId, 'late_fee_revenue');

  if (!lateFeeReceivableMapping || !lateFeeReceivableMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Late Fee Receivable (Piutang Denda) is not configured in mapping settings');
  }
  if (!lateFeeMapping || !lateFeeMapping.account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Late Fee Revenue account is not configured in mapping settings');
  }

  const currentLateFee = sale.lateFeeAmount || 0;
  const difference = amount - currentLateFee;
  let notes = '';

  if (difference === 0) {
    return {
      noChange: true,
      message: 'Tidak ada perubahan nilai denda keterlambatan. Sinkronisasi diabaikan.',
    };
  }

  const customerName = sale.customer ? sale.customer.displayName : '-';
  const invoiceNumber = sale.transactionNumber || '-';
  const infoPrefix = `Pelanggan: ${customerName}, Invoice: ${invoiceNumber}.`;

  if (difference > 0) {
    notes = `${infoPrefix} Terdapat penambahan nilai denda keterlambatan sejumlah Rp${difference.toLocaleString('id-ID')}`;
  } else if (difference < 0) {
    notes = `${infoPrefix} Terdapat pengurangan nilai denda keterlambatan sejumlah Rp${Math.abs(difference).toLocaleString('id-ID')}`;
  }

  const existingPendingChange = await PendingChange.findOne({
    site: siteId,
    type: PENDING_CHANGE_TYPE.FINE,
    referenceModel: 'Sale',
    referenceId: sale._id,
    status: PENDING_CHANGE_STATUS.PENDING,
    'payload.newLateFeeAmount': amount,
  });

  if (existingPendingChange) {
    return {
      noChange: true,
      message: 'Sudah ada pengajuan perubahan denda keterlambatan dengan nominal yang sama. Sinkronisasi diabaikan.',
    };
  }

  const pendingChange = await PendingChange.create({
    site: siteId,
    type: PENDING_CHANGE_TYPE.FINE,
    referenceModel: 'Sale',
    referenceId: sale._id,
    notes,
    payload: {
      newLateFeeAmount: amount,
      syncDate: new Date()
    }
  });

  logger.info(`Pending change created for late fee sync on Sale ${sale.transactionNumber}`);
  return pendingChange;
};

/**
 * Generate HTML for invoice PDF
 * @param {Object} sale - populated sale document
 * @returns {string}
 */
const generateInvoiceHtml = (sale) => {
  const itemRows = sale.items
    .map(
      (item, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td>${item.product ? item.product.name : '-'}</td>
      <td>${item.description || '-'}</td>
      <td style="text-align:right">${item.quantity}</td>
      <td style="text-align:right">${item.unitPrice.toLocaleString('id-ID')}</td>
      <td style="text-align:right">${item.taxAmount.toLocaleString('id-ID')}</td>
      <td style="text-align:right">${item.amount.toLocaleString('id-ID')}</td>
    </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Invoice ${sale.transactionNumber}</title>
  <style>
    body { font-family: Arial, sans-serif; font-size: 12px; color: #333; margin: 20px; }
    h1 { color: #1a56db; font-size: 24px; margin-bottom: 5px; }
    .header { display: flex; justify-content: space-between; margin-bottom: 30px; }
    .info-block { margin-bottom: 15px; }
    .info-block strong { display: block; margin-bottom: 3px; }
    table { width: 100%; border-collapse: collapse; margin-top: 15px; }
    th, td { border: 1px solid #ddd; padding: 8px; }
    th { background: #f8f9fa; text-align: left; }
    .totals { margin-top: 15px; text-align: right; }
    .totals table { width: 300px; float: right; }
    .totals td { border: none; padding: 4px 8px; }
    .totals .final { font-weight: bold; font-size: 14px; border-top: 2px solid #333; }
    .footer { margin-top: 40px; font-size: 10px; color: #666; }
  </style>
</head>
<body>
  <h1>INVOICE</h1>
  <div class="info-block">
    <strong>No: ${sale.transactionNumber}</strong>
    <span>Tanggal: ${moment(sale.transactionDate).format('DD/MM/YYYY')}</span> |
    <span>Jatuh Tempo: ${moment(sale.dueDate).format('DD/MM/YYYY')}</span>
  </div>
  <div class="info-block">
    <strong>Kepada:</strong>
    ${sale.customer ? sale.customer.displayName : '-'}<br/>
    ${sale.billingAddress || ''}
  </div>
  ${sale.customerRefNumber ? `<div class="info-block"><strong>No. Referensi:</strong> ${sale.customerRefNumber}</div>` : ''}
  ${sale.message ? `<div class="info-block"><strong>Pesan:</strong> ${sale.message}</div>` : ''}

  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Produk</th>
        <th>Deskripsi</th>
        <th style="text-align:right">Qty</th>
        <th style="text-align:right">Harga Satuan</th>
        <th style="text-align:right">Pajak</th>
        <th style="text-align:right">Jumlah</th>
      </tr>
    </thead>
    <tbody>
      ${itemRows}
    </tbody>
  </table>

  <div class="totals">
    <table>
      <tr><td>Subtotal</td><td>Rp ${sale.subtotal.toLocaleString('id-ID')}</td></tr>
      ${sale.discountAmount ? `<tr><td>Diskon</td><td>- Rp ${sale.discountAmount.toLocaleString('id-ID')}</td></tr>` : ''}
      <tr><td>PPN</td><td>Rp ${sale.taxAmount.toLocaleString('id-ID')}</td></tr>
      <tr><td>Total</td><td>Rp ${sale.total.toLocaleString('id-ID')}</td></tr>
      ${sale.withholdingAmount ? `<tr><td>Pemotongan</td><td>- Rp ${sale.withholdingAmount.toLocaleString('id-ID')}</td></tr>` : ''}
      <tr class="final"><td>Total Akhir</td><td>Rp ${sale.finalAmount.toLocaleString('id-ID')}</td></tr>
    </table>
  </div>

  <div style="clear:both"></div>
  ${sale.memo ? `<div class="footer"><strong>Memo:</strong> ${sale.memo}</div>` : ''}
</body>
</html>`;
};

/**
 * Print sale to PDF
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Buffer>}
 */
const printSaleToPdf = async (saleId, siteId) => {
  const sale = await getSaleById(saleId, siteId);
  const html = generateInvoiceHtml(sale);

  return new Promise((resolve, reject) => {
    pdf.create(html, {
      format: 'A4',
      border: {
        top: '15mm',
        bottom: '15mm',
        left: '15mm',
        right: '15mm'
      }
    }).toBuffer(
      (err, buffer) => {
        if (err) reject(new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Failed to generate PDF'));
        else resolve(buffer);
      }
    );
  });
};

/**
 * Generate invoice link
 * @param {string} saleId
 * @param {string} siteId
 * @returns {Promise<Sale>}
 */
const generateInvoiceLink = async (saleId, siteId) => {
  const sale = await getSaleById(saleId, siteId);
  if (!sale.invoiceLink) {
    const token = crypto.randomBytes(32).toString('hex');
    sale.invoiceLink = token;
    await sale.save();
  }
  return sale;
};

/**
 * Get sale by invoice link
 * @param {string} linkToken
 * @returns {Promise<Sale>}
 */
const getSaleByInvoiceLink = async (linkToken) => {
  const sale = await Sale.findOne({
    invoiceLink: linkToken
  });
  if (!sale) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Invoice not found');
  }
  return sale;
};

module.exports = {
  calculateSaleTotals,
  createSale,
  getSales,
  getSaleById,
  getSaleByTransactionNumber,
  updateSaleById,
  deleteSaleById,
  voidSaleById,
  syncLateFee,
  printSaleToPdf,
  generateInvoiceLink,
  getSaleByInvoiceLink,
  generateInvoiceHtml,
};
