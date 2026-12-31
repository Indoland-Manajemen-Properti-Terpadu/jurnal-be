const { SaleReturn } = require('../saleReturn/saleReturn.model');
const { Sale } = require('../sale/sale.model');
const paymentService = require('./salePayment.service');

/** The calendar day of a filter date. Validation turns `YYYY-MM-DD` into a Date at midnight UTC. */
const dayOf = (value) => new Date(value).toISOString().slice(0, 10);

/** Customer-credit applications are payments of an invoice, but never cash receipts. */
const creditEvents = async (siteId, options = {}) => {
  if (
    options.paymentMethod ||
    options.depositAccount ||
    options.hasOverpayment === true ||
    options.hasOverpayment === 'true'
  )
    return [];
  const returns = await SaleReturn.find({ site: siteId, status: 'POSTED', 'applications.0': { $exists: true } })
    .setOptions({ autopopulate: false })
    .select('transactionNumber applications customer')
    .lean();
  const applications = returns.flatMap((ret) =>
    (ret.applications || []).filter((app) => !app.voided).map((app) => ({ ret, app }))
  );
  const saleIds = [...new Set(applications.map(({ app }) => String(app.sale)))];
  if (!saleIds.length) return [];
  const sales = await Sale.find({ site: siteId, _id: { $in: saleIds }, deleted: false })
    .setOptions({ autopopulate: false })
    .populate({ path: 'customer', select: 'displayName', options: { autopopulate: false } })
    .select('transactionNumber customer withholdingAmount')
    .lean();
  const saleById = new Map(sales.map((sale) => [String(sale._id), sale]));
  const search = String(options.search || '')
    .trim()
    .toLowerCase();
  return applications.flatMap(({ ret, app }) => {
    const sale = saleById.get(String(app.sale));
    if (!sale) return [];
    const date = new Date(app.appliedAt);
    if (options.sale && ![String(sale._id), sale.transactionNumber].includes(String(options.sale))) return [];
    if (options.customer && String(sale.customer?._id || sale.customer) !== String(options.customer)) return [];
    if (options.startDate && date < new Date(`${dayOf(options.startDate)}T00:00:00+07:00`)) return [];
    if (options.endDate && date > new Date(`${dayOf(options.endDate)}T23:59:59.999+07:00`)) return [];
    if (
      search &&
      ![ret.transactionNumber, sale.transactionNumber, sale.customer?.displayName, app.memo].some((value) =>
        String(value || '')
          .toLowerCase()
          .includes(search)
      )
    )
      return [];
    return [
      {
        id: `credit:${ret._id}:${app._id}`,
        kind: 'credit',
        creditReturnId: String(ret._id),
        transactionNumber: ret.transactionNumber,
        paymentDate: app.appliedAt,
        amount: app.amount,
        cashAmount: 0,
        overpaymentAmount: 0,
        lateFeeAmount: 0,
        memo: app.memo || '',
        sale,
        paymentMethod: { name: 'Kredit pelanggan' },
        depositAccount: null,
        tags: [],
        attachments: [],
        items: app.items || [],
        journalTransaction: app.journalTransaction || null,
      },
    ];
  });
};

const cashEvents = async (siteId, options) => {
  const result = [];
  const load = async (page) => {
    const batch = await paymentService.getSalePayments(siteId, { ...options, page, limit: 100 });
    result.push(...batch.data.map((doc) => ({ ...doc.toJSON(), kind: 'cash', cashAmount: doc.amount })));
    if (result.length < batch.pagination.total && batch.data.length) await load(page + 1);
  };
  await load(1);
  return result;
};

const sortEvents = (events, sortBy = 'paymentDate', sortOrder = 'desc') => {
  const field = ['paymentDate', 'transactionNumber', 'amount', 'overpaymentAmount', 'createdAt'].includes(sortBy)
    ? sortBy
    : 'paymentDate';
  const direction = sortOrder === 'asc' ? 1 : -1;
  return events.sort((a, b) => {
    const left = field === 'paymentDate' || field === 'createdAt' ? new Date(a[field] || a.paymentDate).getTime() : a[field];
    const right =
      field === 'paymentDate' || field === 'createdAt' ? new Date(b[field] || b.paymentDate).getTime() : b[field];
    if (left < right) return -direction;
    if (left > right) return direction;
    return String(a.id || a._id).localeCompare(String(b.id || b._id)) * direction;
  });
};

const getPaymentLedger = async (siteId, options = {}) => {
  const [cash, credit] = await Promise.all([cashEvents(siteId, options), creditEvents(siteId, options)]);
  const events = sortEvents([...cash, ...credit], options.sortBy, options.sortOrder);
  const page = Number(options.page) || 1;
  const limit = Number(options.limit) || 10;
  return {
    data: events.slice((page - 1) * limit, page * limit),
    pagination: { total: events.length, page, limit, totalPages: Math.ceil(events.length / limit) },
  };
};
module.exports = { getPaymentLedger, sortEvents, creditEvents };
