const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Sale } = require('./sale.model');
const { SALE_STATUS } = require('./sale.constant');
const { SalePayment } = require('../salePayment/salePayment.model');
const { SaleReturn } = require('../saleReturn/saleReturn.model');
const { RETURN_STATUS } = require('../saleReturn/saleReturn.constant');
const { SaleOrder } = require('../saleOrder/saleOrder.model');
const { ORDER_STATUS } = require('../saleOrder/saleOrder.constant');
const { buildInvoiceList } = require('../saleOrder/saleOrder.logic');
const { Contact } = require('../contact/contact.model');
const { Account } = require('../account/account.model');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const { AccountMapping } = require('../setting/setting.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const settingService = require('../setting/setting.service');
const agingReportService = require('../agingReport/agingReport.service');
const ApiError = require('../../utils/ApiError');
const { roundMoney } = require('../../utils/money');
const {
  DAY_MS,
  RECEIVABLE_BUCKETS,
  dateBounds,
  daysPastDue,
  agingBucketOf,
  receivablePaymentAmountExpression,
  escapeRegex,
  toCsv,
} = require('./sale.receivables.calc');

const OPEN_STATUSES = [SALE_STATUS.SENT, SALE_STATUS.PARTIAL_PAID, SALE_STATUS.OVERDUE];
const ISSUED_STATUSES = [
  SALE_STATUS.SENT,
  SALE_STATUS.PARTIAL_PAID,
  SALE_STATUS.PAID,
  SALE_STATUS.OVERDUE,
  SALE_STATUS.VOID,
];
const CUSTOMER_SORTS = ['total', 'credit'];
const INVOICE_SORTS = ['dueDate', 'remainingAmount', 'transactionDate', 'finalAmount', 'paidAmount'];
const EXPORT_LIMIT = 50000;

const asObjectId = (value) => new mongoose.Types.ObjectId(String(value));
const siteMatch = (site) => ({ site: asObjectId(site), deleted: false });
const openInvoiceMatch = (site) => ({
  ...siteMatch(site),
  status: { $in: OPEN_STATUSES },
  remainingAmount: { $gt: 0 },
});
const idText = (value) => String(value && value._id ? value._id : value);

const daysLateExpression = (end) => ({
  $max: [0, { $floor: { $divide: [{ $subtract: [end, '$dueDate'] }, DAY_MS] } }],
});

const agingKeyExpression = (bounds) => {
  const thirtyDays = new Date(bounds.start.getTime() - 30 * DAY_MS);
  const sixtyDays = new Date(bounds.start.getTime() - 60 * DAY_MS);
  const ninetyDays = new Date(bounds.start.getTime() - 90 * DAY_MS);
  return {
    $switch: {
      branches: [
        {
          case: { $or: [{ $eq: [{ $ifNull: ['$dueDate', null] }, null] }, { $gte: ['$dueDate', bounds.start] }] },
          then: 'current',
        },
        { case: { $gte: ['$dueDate', thirtyDays] }, then: 'days1to30' },
        { case: { $gte: ['$dueDate', sixtyDays] }, then: 'days31to60' },
        { case: { $gte: ['$dueDate', ninetyDays] }, then: 'days61to90' },
      ],
      default: 'over90',
    },
  };
};

const bucketAccumulator = (key, field) => ({
  $sum: {
    $cond: [{ $eq: ['$agingBucket', key] }, field === 'count' ? 1 : '$remainingAmount', 0],
  },
});

const invoiceAgingStages = (bounds) => [
  { $addFields: { daysLate: daysLateExpression(bounds.end), agingBucket: agingKeyExpression(bounds) } },
];

const customerSummaryStages = (bounds) => [
  ...invoiceAgingStages(bounds),
  {
    $group: {
      _id: '$customer',
      invoiceCount: { $sum: 1 },
      total: { $sum: '$remainingAmount' },
      overdueAmount: { $sum: { $cond: [{ $gt: ['$daysLate', 0] }, '$remainingAmount', 0] } },
      overdueCount: { $sum: { $cond: [{ $gt: ['$daysLate', 0] }, 1, 0] } },
      maxDaysOverdue: { $max: '$daysLate' },
      dueInSevenDaysAmount: {
        $sum: {
          $cond: [
            { $and: [{ $gte: ['$dueDate', bounds.start] }, { $lte: ['$dueDate', bounds.dueInSevenDaysEnd] }] },
            '$remainingAmount',
            0,
          ],
        },
      },
      dueInSevenDaysCount: {
        $sum: {
          $cond: [{ $and: [{ $gte: ['$dueDate', bounds.start] }, { $lte: ['$dueDate', bounds.dueInSevenDaysEnd] }] }, 1, 0],
        },
      },
      ...Object.fromEntries(
        RECEIVABLE_BUCKETS.flatMap(({ key }) => [
          [`${key}Amount`, bucketAccumulator(key, 'amount')],
          [`${key}Count`, bucketAccumulator(key, 'count')],
        ])
      ),
    },
  },
];

const customerCreditLookup = (siteId) => ({
  $lookup: {
    from: SaleReturn.collection.name,
    let: { customerId: '$_id' },
    pipeline: [
      {
        $match: {
          $expr: {
            $and: [
              { $eq: ['$site', siteId] },
              { $eq: ['$customer', '$$customerId'] },
              { $eq: ['$status', RETURN_STATUS.POSTED] },
              { $eq: [{ $ifNull: ['$deleted', false] }, false] },
              { $gt: ['$creditRemaining', 0] },
            ],
          },
        },
      },
      { $group: { _id: null, amount: { $sum: '$creditRemaining' } } },
    ],
    as: 'creditRows',
  },
});

const pageInfo = (page, limit, total) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});

const aggregateTotal = (rows) => (rows[0] ? rows[0] : {});

const getCustomerIdsForSearch = async (site, search) => {
  if (!search) return null;
  const regex = { $regex: escapeRegex(search.trim()), $options: 'i' };
  const [contactIds, invoiceRows] = await Promise.all([
    Contact.distinct('_id', {
      site: asObjectId(site),
      deleted: false,
      $or: [{ displayName: regex }, { companyName: regex }, { contactNumber: regex }],
    }),
    Sale.distinct('customer', {
      ...openInvoiceMatch(site),
      $or: [{ transactionNumber: regex }, { customerRefNumber: regex }],
    }),
  ]);
  return [...new Set([...contactIds, ...invoiceRows].map(idText))].map(asObjectId);
};

const buildInvoiceFilter = async (site, { customer, search, aging, asOf }) => {
  const bounds = dateBounds(asOf);
  const filter = openInvoiceMatch(site);
  if (customer) filter.customer = asObjectId(customer);
  if (search && search.trim()) {
    const regex = { $regex: escapeRegex(search.trim()), $options: 'i' };
    const customerIds = await Contact.distinct('_id', {
      site: asObjectId(site),
      deleted: false,
      $or: [{ displayName: regex }, { companyName: regex }, { contactNumber: regex }],
    });
    filter.$or = [{ transactionNumber: regex }, { customerRefNumber: regex }, { customer: { $in: customerIds } }];
  }

  if (aging === 'current') filter.dueDate = { $gte: bounds.start };
  if (aging === 'overdue') filter.dueDate = { $lt: bounds.start };
  if (aging === 'dueNext7') filter.dueDate = { $gte: bounds.start, $lte: bounds.dueInSevenDaysEnd };
  if (aging === 'days1to30') {
    filter.dueDate = { $lt: bounds.start, $gte: new Date(bounds.start.getTime() - 30 * DAY_MS) };
  }
  if (aging === 'days31to60') {
    filter.dueDate = {
      $lt: new Date(bounds.start.getTime() - 30 * DAY_MS),
      $gte: new Date(bounds.start.getTime() - 60 * DAY_MS),
    };
  }
  if (aging === 'days61to90') {
    filter.dueDate = {
      $lt: new Date(bounds.start.getTime() - 60 * DAY_MS),
      $gte: new Date(bounds.start.getTime() - 90 * DAY_MS),
    };
  }
  if (aging === 'over90') filter.dueDate = { $lt: new Date(bounds.start.getTime() - 90 * DAY_MS) };
  return { filter, bounds };
};

/** Paginated, searchable per-customer rollup. */
const getCustomers = async (
  site,
  { asOf, page = 1, limit = 20, search = '', aging, sortBy = 'total', sortOrder = 'desc' } = {}
) => {
  const bounds = dateBounds(asOf);
  const siteId = asObjectId(site);
  const precision = await settingService.getDecimalPrecision(site);
  const customerIds = await getCustomerIdsForSearch(site, search);
  const match = openInvoiceMatch(site);
  let agingMatch = null;
  if (aging === 'overdue') agingMatch = { overdueCount: { $gt: 0 } };
  else if (aging === 'dueNext7') agingMatch = { dueInSevenDaysCount: { $gt: 0 } };
  else if (aging) agingMatch = { [`${aging}Count`]: { $gt: 0 } };
  if (customerIds) {
    if (customerIds.length === 0) return { data: [], precision, pagination: pageInfo(page, limit, 0) };
    match.customer = { $in: customerIds };
  }
  const rowsPipeline = [
    { $match: match },
    ...customerSummaryStages(bounds),
    customerCreditLookup(siteId),
    { $addFields: { credit: { $ifNull: [{ $arrayElemAt: ['$creditRows.amount', 0] }, 0] } } },
    {
      $lookup: {
        from: Contact.collection.name,
        localField: '_id',
        foreignField: '_id',
        pipeline: [{ $project: { displayName: 1, companyName: 1, contactNumber: 1, deleted: 1 } }],
        as: 'contactRows',
      },
    },
    { $unwind: { path: '$contactRows', preserveNullAndEmptyArrays: true } },
    {
      $addFields: {
        customerName: { $ifNull: ['$contactRows.companyName', { $ifNull: ['$contactRows.displayName', ''] }] },
      },
    },
    ...(agingMatch ? [{ $match: agingMatch }] : []),
    {
      $facet: {
        data: [
          { $sort: { [CUSTOMER_SORTS.includes(sortBy) ? sortBy : 'total']: sortOrder === 'asc' ? 1 : -1, customerName: 1 } },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $project: {
              customer: {
                id: '$_id',
                name: '$customerName',
                contactNumber: '$contactRows.contactNumber',
              },
              invoiceCount: 1,
              total: 1,
              credit: 1,
              overdueCount: 1,
              maxDaysOverdue: 1,
              aging: Object.fromEntries(
                RECEIVABLE_BUCKETS.map(({ key }) => [key, { amount: `$${key}Amount`, count: `$${key}Count` }])
              ),
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ];

  const [result] = await Sale.aggregate(rowsPipeline);
  const rows = (result?.data || []).map((row) => ({
    ...row,
    total: roundMoney(row.total, precision),
    credit: roundMoney(row.credit, precision),
    aging: Object.fromEntries(
      RECEIVABLE_BUCKETS.map(({ key }) => [
        key,
        { amount: roundMoney(row.aging[key].amount, precision), count: row.aging[key].count },
      ])
    ),
  }));
  return { data: rows, precision, pagination: pageInfo(page, limit, result?.total?.[0]?.count || 0) };
};

/** Paginated open invoice list, defaulting to the oldest due date first. */
const getInvoices = async (site, options = {}) => {
  const { page = 1, limit = 20, search = '', customer, aging, asOf, sortBy = 'dueDate', sortOrder = 'asc' } = options;
  const { filter, bounds } = await buildInvoiceFilter(site, { customer, search, aging, asOf });
  const sortField = INVOICE_SORTS.includes(sortBy) ? sortBy : 'dueDate';
  const direction = sortOrder === 'desc' ? -1 : 1;
  const [sales, total, precision] = await Promise.all([
    Sale.find(filter)
      .setOptions({ autopopulate: false })
      .select(
        'transactionNumber customer customerRefNumber transactionDate dueDate finalAmount paidAmount remainingAmount returnedAmount creditAppliedAmount lateFeeAmount lateFeePaidAmount emails emailSentAt saleOrder status'
      )
      .populate({
        path: 'customer',
        select: 'displayName companyName contactNumber emails',
        options: { autopopulate: false },
      })
      .sort({ [sortField]: direction, transactionNumber: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Sale.countDocuments(filter),
    settingService.getDecimalPrecision(site),
  ]);
  const round = (value) => roundMoney(Number(value) || 0, precision);
  return {
    data: sales.map((sale) => ({
      id: sale._id,
      transactionNumber: sale.transactionNumber,
      customer: sale.customer
        ? {
            id: sale.customer._id,
            name: sale.customer.companyName || sale.customer.displayName || '',
            contactNumber: sale.customer.contactNumber || '',
          }
        : null,
      customerRefNumber: sale.customerRefNumber || '',
      transactionDate: sale.transactionDate,
      dueDate: sale.dueDate,
      daysPastDue: daysPastDue(sale.dueDate, bounds.start),
      aging: agingBucketOf(sale.dueDate, bounds.start),
      finalAmount: round(sale.finalAmount),
      paidAmount: round(sale.paidAmount),
      remainingAmount: round(sale.remainingAmount),
      returnedAmount: round(sale.returnedAmount),
      creditAppliedAmount: round(sale.creditAppliedAmount),
      outstandingLateFee: round(Math.max(0, (sale.lateFeeAmount || 0) - (sale.lateFeePaidAmount || 0))),
      lastInvoiceEmailAt: sale.emailSentAt || null,
      canEmailInvoice: Boolean((sale.emails || []).length || sale.customer?.emails?.length),
      saleOrderId: sale.saleOrder || null,
      status: sale.status,
    })),
    precision,
    pagination: pageInfo(page, limit, total),
  };
};

/** Customer drawer data: open invoices, available credit, recent cash receipts, and orders not fully invoiced. */
const getCustomerDetail = async (site, customerId) => {
  const siteId = asObjectId(site);
  const id = asObjectId(customerId);
  const customer = await Contact.findOne({ _id: id, site: siteId, deleted: false })
    .setOptions({ autopopulate: false })
    .select('displayName companyName contactNumber emails phoneNumber address')
    .lean();
  if (!customer) throw new ApiError(httpStatus.NOT_FOUND, 'Pelanggan tidak ditemukan');

  const openFilter = { ...openInvoiceMatch(site), customer: id };
  const orderFilter = {
    site: siteId,
    customer: id,
    deleted: false,
    status: { $in: [ORDER_STATUS.CONFIRMED, ORDER_STATUS.PARTIALLY_INVOICED] },
  };
  const todayBounds = dateBounds();
  const [invoices, invoiceCount, creditRows, orders, orderCount, totalRows, agingRows, precision] = await Promise.all([
    Sale.find(openFilter)
      .setOptions({ autopopulate: false })
      .select(
        'transactionNumber transactionDate dueDate finalAmount paidAmount remainingAmount returnedAmount emailSentAt emails saleOrder status'
      )
      .sort({ dueDate: 1, transactionNumber: 1 })
      .limit(100)
      .lean(),
    Sale.countDocuments(openFilter),
    SaleReturn.aggregate([
      { $match: { ...siteMatch(site), customer: id, status: RETURN_STATUS.POSTED, creditRemaining: { $gt: 0 } } },
      { $group: { _id: null, amount: { $sum: '$creditRemaining' }, count: { $sum: 1 } } },
    ]),
    SaleOrder.find(orderFilter)
      .setOptions({ autopopulate: false })
      .select('transactionNumber transactionDate targetDate total invoices items status')
      .sort({ targetDate: 1, transactionDate: 1 })
      .limit(10)
      .lean(),
    SaleOrder.countDocuments(orderFilter),
    Sale.aggregate([{ $match: openFilter }, { $group: { _id: null, amount: { $sum: '$remainingAmount' } } }]),
    Sale.aggregate([
      { $match: openFilter },
      ...customerSummaryStages(todayBounds),
      {
        $project: {
          _id: 0,
          aging: Object.fromEntries(
            RECEIVABLE_BUCKETS.map(({ key }) => [key, { amount: `$${key}Amount`, count: `$${key}Count` }])
          ),
        },
      },
    ]),
    settingService.getDecimalPrecision(site),
  ]);

  const relatedSaleIds = orders.flatMap((order) => (order.invoices || []).map((entry) => entry.sale));
  const [payments, relatedSales] = await Promise.all([
    SalePayment.aggregate([
      { $match: { ...siteMatch(site) } },
      {
        $lookup: {
          from: Sale.collection.name,
          let: { saleId: '$sale' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$_id', '$$saleId'] },
                    { $eq: ['$site', siteId] },
                    { $eq: ['$customer', id] },
                    { $eq: ['$deleted', false] },
                  ],
                },
              },
            },
            { $project: { transactionNumber: 1 } },
          ],
          as: 'saleRow',
        },
      },
      { $unwind: '$saleRow' },
      { $sort: { paymentDate: -1, createdAt: -1 } },
      { $limit: 10 },
      {
        $project: {
          sale: 1,
          saleNumber: '$saleRow.transactionNumber',
          transactionNumber: 1,
          paymentDate: 1,
          amount: 1,
          memo: 1,
        },
      },
    ]),
    relatedSaleIds.length
      ? Sale.find({ _id: { $in: relatedSaleIds }, site: siteId })
          .setOptions({ autopopulate: false })
          .select('transactionNumber transactionDate status finalAmount returnedAmount')
          .lean()
      : [],
  ]);
  const saleById = new Map(relatedSales.map((sale) => [idText(sale._id), sale]));
  const credit = aggregateTotal(creditRows);
  const round = (value) => roundMoney(Number(value) || 0, precision);
  const displayName = customer.companyName || customer.displayName || '';
  const aging = Object.fromEntries(
    RECEIVABLE_BUCKETS.map(({ key }) => [
      key,
      {
        amount: round(agingRows[0]?.aging?.[key]?.amount || 0),
        count: agingRows[0]?.aging?.[key]?.count || 0,
      },
    ])
  );

  return {
    precision,
    customer: {
      id: customer._id,
      name: displayName,
      displayName: customer.displayName || displayName,
      contactNumber: customer.contactNumber || '',
      phoneNumber: customer.phoneNumber || '',
      emails: customer.emails || [],
      address: customer.address || '',
    },
    totalReceivable: round(totalRows[0]?.amount || 0),
    creditAvailable: round(credit.amount),
    aging,
    invoices: {
      data: invoices.map((sale) => ({
        id: sale._id,
        transactionNumber: sale.transactionNumber,
        transactionDate: sale.transactionDate,
        dueDate: sale.dueDate,
        finalAmount: round(sale.finalAmount),
        paidAmount: round(sale.paidAmount),
        remainingAmount: round(sale.remainingAmount),
        returnedAmount: round(sale.returnedAmount),
        lastInvoiceEmailAt: sale.emailSentAt || null,
        canEmailInvoice: Boolean((sale.emails || []).length || (customer.emails || []).length),
        saleOrderId: sale.saleOrder || null,
        status: sale.status,
      })),
      pagination: { total: invoiceCount, limit: 100, hasMore: invoiceCount > invoices.length },
    },
    payments: payments.map((payment) => ({
      id: payment._id,
      invoiceId: payment.sale,
      invoiceNumber: payment.saleNumber || '',
      transactionNumber: payment.transactionNumber,
      paymentDate: payment.paymentDate,
      amount: round(payment.amount),
      memo: payment.memo || '',
    })),
    upcomingOrders: {
      data: orders.map((order) => ({
        id: order._id,
        transactionNumber: order.transactionNumber,
        transactionDate: order.transactionDate,
        targetDate: order.targetDate,
        status: order.status,
        total: round(order.total),
        ...buildInvoiceList({ ...order, precision }, [...saleById.values()]),
      })),
      total: orderCount,
    },
  };
};

const activeAsOfExpr = (end) => ({
  $or: [
    { $eq: ['$status', RETURN_STATUS.POSTED] },
    {
      $and: [{ $eq: ['$status', RETURN_STATUS.VOID] }, { $gt: [{ $ifNull: ['$voidedAt', '$updatedAt'] }, end] }],
    },
  ],
});

const notDeletedAsOfExpr = (end) => ({
  $or: [{ $ne: [{ $ifNull: ['$deleted', false] }, true] }, { $gt: ['$deletedAt', end] }],
});

const reconciliationInvoicePipeline = (siteId, bounds) => [
  {
    $match: {
      site: siteId,
      deleted: false,
      transactionDate: { $lte: bounds.end },
      status: { $in: ISSUED_STATUSES },
    },
  },
  {
    $match: {
      $or: [
        { status: { $ne: SALE_STATUS.VOID } },
        {
          status: SALE_STATUS.VOID,
          $or: [{ voidedAt: { $gt: bounds.end } }, { voidedAt: { $exists: false }, updatedAt: { $gt: bounds.end } }],
        },
      ],
    },
  },
  {
    $lookup: {
      from: SalePayment.collection.name,
      let: { saleId: '$_id' },
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ['$site', siteId] },
                { $eq: ['$sale', '$$saleId'] },
                { $lte: ['$paymentDate', bounds.end] },
                notDeletedAsOfExpr(bounds.end),
              ],
            },
          },
        },
        {
          $group: {
            _id: null,
            amount: { $sum: receivablePaymentAmountExpression() },
          },
        },
      ],
      as: 'paymentsAsOf',
    },
  },
  {
    $lookup: {
      from: SaleReturn.collection.name,
      let: { saleId: '$_id' },
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ['$site', siteId] },
                { $eq: ['$sale', '$$saleId'] },
                { $lte: ['$transactionDate', bounds.end] },
                notDeletedAsOfExpr(bounds.end),
                activeAsOfExpr(bounds.end),
              ],
            },
          },
        },
        { $group: { _id: null, amount: { $sum: '$appliedToInvoice' } } },
      ],
      as: 'returnsAsOf',
    },
  },
  {
    $lookup: {
      from: SaleReturn.collection.name,
      let: { saleId: '$_id' },
      pipeline: [
        { $unwind: '$applications' },
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ['$site', siteId] },
                { $eq: ['$applications.sale', '$$saleId'] },
                { $lte: ['$applications.appliedAt', bounds.end] },
                notDeletedAsOfExpr(bounds.end),
                activeAsOfExpr(bounds.end),
                {
                  $or: [
                    { $ne: [{ $ifNull: ['$applications.voided', false] }, true] },
                    { $gt: ['$applications.voidedAt', bounds.end] },
                  ],
                },
              ],
            },
          },
        },
        { $group: { _id: null, amount: { $sum: '$applications.amount' } } },
      ],
      as: 'creditsAppliedAsOf',
    },
  },
  {
    $project: {
      balance: {
        $max: [
          0,
          {
            $subtract: [
              {
                $subtract: [
                  {
                    $subtract: [
                      { $add: ['$finalAmount', { $ifNull: ['$returnedAmount', 0] }] },
                      { $ifNull: [{ $arrayElemAt: ['$returnsAsOf.amount', 0] }, 0] },
                    ],
                  },
                  { $ifNull: [{ $arrayElemAt: ['$paymentsAsOf.amount', 0] }, 0] },
                ],
              },
              { $ifNull: [{ $arrayElemAt: ['$creditsAppliedAsOf.amount', 0] }, 0] },
            ],
          },
        ],
      },
    },
  },
  {
    $group: { _id: null, amount: { $sum: '$balance' }, invoiceCount: { $sum: { $cond: [{ $gt: ['$balance', 0] }, 1, 0] } } },
  },
];

const movementSummary = async (collection, match, amountExpr) => {
  const [row] = await collection
    .aggregate([{ $match: match }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: amountExpr } } }])
    .toArray();
  return { count: row?.count || 0, amount: row?.amount || 0 };
};

async function getReconciliation(site, bounds, precision) {
  const siteId = asObjectId(site);
  // The trade receivable children use sibling codes (1-10101 ... 1-10110),
  // not a suffix of the 1-10100 head account code.
  const familyPattern = /^1-101\d{2}(?:[-.]|$)/;
  const [mapping, itemAccountIds, receivableCategory] = await Promise.all([
    AccountMapping.findOne({ site: siteId, deleted: false, key: 'accounts_receivable' })
      .setOptions({ autopopulate: false })
      .select('account')
      .lean(),
    Sale.distinct('items.accountReceivable', { site: siteId, deleted: false, status: { $in: ISSUED_STATUSES } }),
    CategoryAccount.findOne({ categoryID: 'AR' }).select('_id').lean(),
  ]);
  const configuredAccountIds = [mapping?.account, ...itemAccountIds].filter(Boolean);
  if (!receivableCategory) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Category account AR is not configured');
  }
  const accounts = await Account.find({
    site: siteId,
    deleted: false,
    category: receivableCategory._id,
    $or: [{ accountNumber: familyPattern }, { _id: { $in: configuredAccountIds } }],
  })
    .setOptions({ autopopulate: false })
    .select('accountNumber name level subAccount isContra')
    .lean();
  // Detail rows are posted to one account only, so direct postings on a
  // historical head account can be included without counting child rows twice.
  const accountIds = accounts.map(({ _id }) => _id);
  const [
    invoiceRows,
    ledgerRows,
    laterInvoices,
    laterPayments,
    laterReturns,
    laterCreditApplications,
    laterReturnVoids,
    laterVoids,
  ] = await Promise.all([
    Sale.aggregate(reconciliationInvoicePipeline(siteId, bounds)),
    accountIds.length
      ? JournalTransactionDetail.aggregate([
          {
            $match: {
              site: siteId,
              deleted: false,
              account: { $in: accountIds },
              transactionDate: { $lte: bounds.end },
            },
          },
          {
            $group: {
              _id: '$account',
              debit: { $sum: { $ifNull: ['$debit', 0] } },
              credit: { $sum: { $ifNull: ['$credit', 0] } },
            },
          },
        ])
      : [],
    movementSummary(
      Sale.collection,
      {
        site: siteId,
        deleted: false,
        status: { $in: ISSUED_STATUSES },
        transactionDate: { $gt: bounds.end },
      },
      { $add: ['$finalAmount', { $ifNull: ['$returnedAmount', 0] }] }
    ),
    movementSummary(
      SalePayment.collection,
      { site: siteId, deleted: false, paymentDate: { $gt: bounds.end } },
      receivablePaymentAmountExpression()
    ),
    movementSummary(
      SaleReturn.collection,
      {
        site: siteId,
        deleted: false,
        status: { $in: [RETURN_STATUS.POSTED, RETURN_STATUS.VOID] },
        transactionDate: { $gt: bounds.end },
        $or: [{ status: RETURN_STATUS.POSTED }, { voidedAt: { $gt: bounds.end } }],
      },
      '$appliedToInvoice'
    ),
    SaleReturn.collection
      .aggregate([
        { $match: { site: siteId, deleted: false, status: RETURN_STATUS.POSTED } },
        { $unwind: '$applications' },
        { $match: { 'applications.appliedAt': { $gt: bounds.end }, 'applications.voided': { $ne: true } } },
        { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$applications.amount' } } },
      ])
      .toArray()
      .then((rows) => ({ count: rows[0]?.count || 0, amount: rows[0]?.amount || 0 })),
    movementSummary(
      SaleReturn.collection,
      { site: siteId, deleted: false, status: RETURN_STATUS.VOID, voidedAt: { $gt: bounds.end } },
      '$appliedToInvoice'
    ),
    movementSummary(
      Sale.collection,
      {
        site: siteId,
        deleted: false,
        status: SALE_STATUS.VOID,
        $or: [{ voidedAt: { $gt: bounds.end } }, { voidedAt: { $exists: false }, updatedAt: { $gt: bounds.end } }],
      },
      { $add: ['$finalAmount', { $ifNull: ['$returnedAmount', 0] }] }
    ),
  ]);

  const invoiceBalance = invoiceRows[0]?.amount || 0;
  const ledgerBalance = ledgerRows.reduce((sum, row) => sum + (row.debit || 0) - (row.credit || 0), 0);
  const round = (value) => roundMoney(Number(value) || 0, precision);
  const difference = round(invoiceBalance - ledgerBalance);
  const amount = (value) => round(value);
  return {
    asOf: bounds.asOf,
    invoiceBalance: amount(invoiceBalance),
    invoiceCount: invoiceRows[0]?.invoiceCount || 0,
    ledgerBalance: amount(ledgerBalance),
    difference,
    status: difference === 0 ? 'MATCHED' : 'DIFFERENCE',
    accounts: accounts.map((account) => ({ id: account._id, accountNumber: account.accountNumber, name: account.name })),
    afterDate: {
      invoices: { ...laterInvoices, amount: amount(laterInvoices.amount), effect: amount(laterInvoices.amount) },
      payments: { ...laterPayments, amount: amount(laterPayments.amount), effect: amount(-laterPayments.amount) },
      returns: { ...laterReturns, amount: amount(laterReturns.amount), effect: amount(-laterReturns.amount) },
      creditApplications: {
        ...laterCreditApplications,
        amount: amount(laterCreditApplications.amount),
        effect: amount(-laterCreditApplications.amount),
      },
      returnVoids: {
        ...laterReturnVoids,
        amount: amount(laterReturnVoids.amount),
        effect: amount(laterReturnVoids.amount),
      },
      voids: { ...laterVoids, amount: amount(laterVoids.amount), effect: amount(-laterVoids.amount) },
    },
  };
}

/**
 * Summary and aging buckets for the sales receivables workbench.
 * @param {string} site
 * @param {{asOf?: string}} options
 */
const getOverview = async (site, { asOf } = {}) => {
  const todayBounds = dateBounds();
  const reconciliationBounds = dateBounds(asOf);
  const precision = await settingService.getDecimalPrecision(site);
  const [summaryRows, creditRows, reconciliation, futureInvoiceRows, agingReport] = await Promise.all([
    Sale.aggregate([
      { $match: openInvoiceMatch(site) },
      ...customerSummaryStages(todayBounds),
      {
        $group: {
          _id: null,
          customerCount: { $sum: 1 },
          invoiceCount: { $sum: '$invoiceCount' },
          total: { $sum: '$total' },
          overdueAmount: { $sum: '$overdueAmount' },
          overdueCount: { $sum: '$overdueCount' },
          maxDaysOverdue: { $max: '$maxDaysOverdue' },
          dueInSevenDaysAmount: { $sum: '$dueInSevenDaysAmount' },
          dueInSevenDaysCount: { $sum: '$dueInSevenDaysCount' },
          ...Object.fromEntries(
            RECEIVABLE_BUCKETS.flatMap(({ key }) => [
              [`${key}Amount`, { $sum: `$${key}Amount` }],
              [`${key}Count`, { $sum: `$${key}Count` }],
            ])
          ),
        },
      },
    ]),
    SaleReturn.aggregate([
      { $match: { ...siteMatch(site), status: RETURN_STATUS.POSTED, creditRemaining: { $gt: 0 } } },
      { $group: { _id: '$customer', amount: { $sum: '$creditRemaining' } } },
      { $group: { _id: null, amount: { $sum: '$amount' }, customerCount: { $sum: 1 } } },
    ]),
    getReconciliation(site, reconciliationBounds, precision),
    Sale.aggregate([
      { $match: { ...openInvoiceMatch(site), transactionDate: { $gt: reconciliationBounds.end } } },
      { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$remainingAmount' } } },
    ]),
    agingReportService.getReport(site, 'receivable', { precision }),
  ]);

  const source = aggregateTotal(summaryRows);
  const credits = aggregateTotal(creditRows);
  const round = (value) => roundMoney(Number(value) || 0, precision);
  const currentInvoiceBalance = round(source.total);
  const forwardAdjustment = round(reconciliation.invoiceBalance - currentInvoiceBalance);
  const futureInvoiceAmount = round(futureInvoiceRows[0]?.amount);
  const aging = Object.fromEntries(
    RECEIVABLE_BUCKETS.map(({ key }) => [
      key,
      {
        amount: agingReport.totals[key],
        count: agingReport.invoices.filter((invoice) => invoice.agingBucket === key).length,
      },
    ])
  );
  return {
    asOf: todayBounds.asOf,
    precision,
    summary: {
      total: { amount: currentInvoiceBalance, count: source.invoiceCount || 0 },
      customerCount: source.customerCount || 0,
      overdue: {
        amount: agingReport.summary.overdue.amount,
        count: agingReport.summary.overdue.count,
        oldestDays: source.maxDaysOverdue || 0,
      },
      dueInSevenDays: {
        amount: round(source.dueInSevenDaysAmount),
        count: source.dueInSevenDaysCount || 0,
      },
      customerCredit: {
        amount: round(credits.amount),
        customerCount: credits.customerCount || 0,
      },
    },
    aging,
    agingAsOf: agingReport.asOf,
    futureInvoices: agingReport.futureInvoices,
    reconciliation: {
      ...reconciliation,
      forward: {
        adjustment: forwardAdjustment,
        invoiceCount: forwardAdjustment === -futureInvoiceAmount ? futureInvoiceRows[0]?.count || 0 : null,
      },
    },
  };
};

const exportCsv = async (site, options = {}) => {
  const { view = 'invoices', limit = EXPORT_LIMIT + 1 } = options;
  const query = { ...options, page: 1, limit };
  const result = view === 'customers' ? await getCustomers(site, query) : await getInvoices(site, query);
  if (result.pagination.total > EXPORT_LIMIT) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Terlalu banyak baris untuk diekspor. Tambahkan filter lalu coba lagi.');
  }
  if (view === 'customers') {
    const headers = [
      'Pelanggan',
      'Jumlah Faktur',
      'Belum Jatuh Tempo',
      '1-30 Hari',
      '31-60 Hari',
      '61-90 Hari',
      '> 90 Hari',
      'Total Piutang',
      'Kredit Tersedia',
      'Faktur Terlambat',
      'Terlambat Terlama (Hari)',
    ];
    const rows = result.data.map((row) => [
      row.customer.name,
      row.invoiceCount,
      ...RECEIVABLE_BUCKETS.map(({ key }) => row.aging[key].amount),
      row.total,
      row.credit,
      row.overdueCount,
      row.maxDaysOverdue,
    ]);
    return toCsv(headers, rows);
  }
  const headers = [
    'No. Faktur',
    'Pelanggan',
    'Tanggal',
    'Jatuh Tempo',
    'Hari Terlambat',
    'Total Faktur (Sebelum Retur)',
    'Dibayar',
    'Retur',
    'Kredit Digunakan',
    'Sisa Tagihan',
    'Email Faktur Terakhir',
  ];
  const rows = result.data.map((row) => [
    row.transactionNumber,
    row.customer?.name || '',
    row.transactionDate ? new Date(row.transactionDate).toISOString().slice(0, 10) : '',
    row.dueDate ? new Date(row.dueDate).toISOString().slice(0, 10) : '',
    row.daysPastDue,
    row.finalAmount + row.returnedAmount,
    row.paidAmount,
    row.returnedAmount,
    row.creditAppliedAmount,
    row.remainingAmount,
    row.lastInvoiceEmailAt ? new Date(row.lastInvoiceEmailAt).toISOString() : '',
  ]);
  return toCsv(headers, rows);
};

module.exports = { getOverview, getCustomers, getInvoices, getCustomerDetail, exportCsv };
