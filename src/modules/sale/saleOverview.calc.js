const moment = require('moment-timezone');
const { roundMoney } = require('../../utils/money');
const { QUOTE_STATUS } = require('../saleQuote/saleQuote.constant');
const { ORDER_STATUS } = require('../saleOrder/saleOrder.constant');
const { RETURN_STATUS } = require('../saleReturn/saleReturn.constant');

const DAY = 86400000;
const TOP_RECEIVABLE_CUSTOMERS_LIMIT = 5;
const date = (value) => (value ? new Date(value) : null);
const atJakarta = (value) => moment(value).tz('Asia/Jakarta');
const startOfDay = (value) => atJakarta(value).startOf('day').toDate();
const endOfDay = (value) => atJakarta(value).startOf('day').add(1, 'day').toDate();
const daysSince = (value, today) => Math.max(0, Math.floor((today - startOfDay(value)) / DAY));
const money = (value, precision) => roundMoney(value, precision);
const idOf = (doc) => String(doc._id || doc.id);

/** Build the sales overview from raw site-scoped documents. Totals are rounded only after summing. */
const buildSaleOverview = ({
  sales,
  payments,
  returns,
  quotes,
  orders,
  comparisonSales,
  selectedPeriod = false,
  customerNames = {},
  asOf,
  precision,
}) => {
  const now = date(asOf);
  const today = startOfDay(now);
  const tomorrow = endOfDay(now);
  const open = sales.filter((s) => !['DRAFT', 'VOID'].includes(s.status) && Number(s.remainingAmount) > 0);
  const issued = sales.filter((s) => !['DRAFT', 'VOID'].includes(s.status));
  const agingRaw = { current: 0, days1to30: 0, days31to60: 0, days61to90: 0, over90: 0 };
  const dueRaw = { overdue: 0, next7Days: 0, later: 0 };
  const byCustomer = new Map();
  let overdueCount = 0;
  let futureCount = 0;
  open.forEach((sale) => {
    const amount = Number(sale.remainingAmount) || 0;
    const due = date(sale.dueDate);
    const days = due ? Math.floor((today - startOfDay(due)) / DAY) : 0;
    if (days > 90) agingRaw.over90 += amount;
    else if (days > 60) agingRaw.days61to90 += amount;
    else if (days > 30) agingRaw.days31to60 += amount;
    else if (days > 0) agingRaw.days1to30 += amount;
    else agingRaw.current += amount;
    if (days > 0) {
      dueRaw.overdue += amount;
      overdueCount += 1;
    } else if (due && due < new Date(today.getTime() + 8 * DAY)) dueRaw.next7Days += amount;
    else dueRaw.later += amount;
    if (date(sale.transactionDate) >= tomorrow) futureCount += 1;
    const key = String(sale.customer);
    const row = byCustomer.get(key) || {
      id: key,
      name: customerNames[key] || 'Pelanggan',
      amount: 0,
      count: 0,
      overdueCount: 0,
    };
    row.amount += amount;
    row.count += 1;
    if (days > 0) row.overdueCount += 1;
    byCustomer.set(key, row);
  });
  const totalRaw = open.reduce((sum, s) => sum + (Number(s.remainingAmount) || 0), 0);
  const unsent = open.filter((sale) => !sale.emailSentAt);
  const unsentRaw = unsent.reduce((sum, sale) => sum + (Number(sale.remainingAmount) || 0), 0);
  const customers = [...byCustomer.values()]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, TOP_RECEIVABLE_CUSTOMERS_LIMIT)
    .map((row) => ({
      ...row,
      amount: money(row.amount, precision),
      share: totalRaw ? Math.round((row.amount / totalRaw) * 100) : 0,
    }));

  const monthStart = atJakarta(today).startOf('month').toDate();
  const previousStart = atJakarta(today).subtract(1, 'month').startOf('month').toDate();
  const previousEnd = monthStart;
  const previousCutoff = atJakarta(previousStart).add(atJakarta(today).date(), 'days').toDate();
  const netSale = (sale) => (Number(sale.subtotal) || 0) - (Number(sale.discountAmount) || 0);
  const inRange = (value, from, to) => date(value) >= from && date(value) < to;
  const monthAmount = issued
    .filter((s) => selectedPeriod || inRange(s.transactionDate, monthStart, tomorrow))
    .reduce((sum, s) => sum + netSale(s), 0);
  const comparison = comparisonSales || issued;
  const previousComparable = comparison
    .filter((s) => inRange(s.transactionDate, previousStart, previousCutoff < previousEnd ? previousCutoff : previousEnd))
    .reduce((sum, s) => sum + netSale(s), 0);
  const previousFull = comparison
    .filter((s) => inRange(s.transactionDate, previousStart, previousEnd))
    .reduce((sum, s) => sum + netSale(s), 0);
  const cashThisMonth = selectedPeriod ? payments : payments.filter((p) => inRange(p.paymentDate, monthStart, tomorrow));

  const expired = (q) => q.status === QUOTE_STATUS.SENT && date(q.validUntil) < today;
  const accepted = quotes.filter((q) => q.status === QUOTE_STATUS.ACCEPTED).length;
  const rejected = quotes.filter((q) => q.status === QUOTE_STATUS.REJECTED).length;
  const expiredCount = quotes.filter(expired).length;
  const awaiting = quotes.filter((q) => q.status === QUOTE_STATUS.SENT && !expired(q));
  const decided = accepted + rejected + expiredCount;
  const creditOpen = returns.filter((r) => r.status === RETURN_STATUS.POSTED && Number(r.creditRemaining) > 0);
  const creditRaw = creditOpen.reduce((sum, r) => sum + Number(r.creditRemaining), 0);

  const actions = [];
  const addAction = (type, title, doc, referenceDate, detail, amount) => {
    const ageDays = daysSince(referenceDate || doc.createdAt || now, today);
    let urgency = 'ok';
    if (ageDays > 30) urgency = 'stale';
    else if (ageDays > 7) urgency = 'warn';
    actions.push({
      type,
      title,
      id: idOf(doc),
      number: doc.transactionNumber,
      customer: customerNames[String(doc.customer)] || 'Pelanggan',
      ageDays,
      urgency,
      detail,
      amount: amount === undefined ? null : money(amount, precision),
    });
  };
  sales
    .filter((s) => s.status === 'DRAFT')
    .forEach((s) => addAction('sale', 'Terbitkan faktur draf', s, s.createdAt, 'Faktur belum diterbitkan'));
  open
    .filter((s) => date(s.dueDate) < today)
    .forEach((s) => addAction('sale', 'Tagih sisa pembayaran', s, s.dueDate, 'Lewat jatuh tempo', s.remainingAmount));
  quotes
    .filter(expired)
    .forEach((q) => addAction('quote', 'Penawaran kedaluwarsa tanpa jawaban', q, q.validUntil, 'Lewat batas berlaku'));
  quotes
    .filter((q) => q.status === QUOTE_STATUS.ACCEPTED && !q.order)
    .forEach((q) => addAction('quote', 'Buat pesanan dari penawaran diterima', q, q.acceptedAt, 'Siap diproses'));
  quotes
    .filter((q) => q.status === QUOTE_STATUS.DRAFT)
    .forEach((q) => addAction('quote', 'Kirim penawaran draf', q, q.createdAt, 'Belum dikirim'));
  orders
    .filter((o) => o.status === ORDER_STATUS.DRAFT)
    .forEach((o) => addAction('order', 'Kirim pesanan draf', o, o.createdAt, 'Belum dikirim'));
  orders
    .filter((o) => [ORDER_STATUS.CONFIRMED, ORDER_STATUS.PARTIALLY_INVOICED].includes(o.status))
    .forEach((o) => addAction('order', 'Buat faktur dari pesanan', o, o.confirmedAt, 'Belum difakturkan penuh'));
  actions.sort((a, b) => b.ageDays - a.ageDays);

  return {
    asOf: now,
    precision,
    receivables: {
      amount: money(totalRaw, precision),
      count: open.length,
      futureCount,
      overdueCount,
      ...Object.fromEntries(Object.entries(dueRaw).map(([key, value]) => [key, money(value, precision)])),
    },
    unsentInvoices: { count: unsent.length, amount: money(unsentRaw, precision) },
    aging: Object.fromEntries(Object.entries(agingRaw).map(([key, value]) => [key, money(value, precision)])),
    customers,
    actionCounts: {
      all: actions.length,
      stale: actions.filter((a) => a.urgency === 'stale').length,
      warn: actions.filter((a) => a.urgency === 'warn').length,
      ok: actions.filter((a) => a.urgency === 'ok').length,
    },
    actions,
    workflow: {
      quotes: awaiting.length,
      orders: orders.filter((o) => [ORDER_STATUS.CONFIRMED, ORDER_STATUS.PARTIALLY_INVOICED].includes(o.status)).length,
      drafts: sales.filter((s) => s.status === 'DRAFT').length,
      invoices: open.length,
    },
    cash: {
      amount: money(
        cashThisMonth.reduce((sum, p) => sum + Number(p.amount || 0), 0),
        precision
      ),
      count: cashThisMonth.length,
    },
    credit: { amount: money(creditRaw, precision), count: creditOpen.length },
    monthly: {
      current: money(monthAmount, precision),
      previousComparable: money(previousComparable, precision),
      previousFull: money(previousFull, precision),
      invoiceCount: issued.filter((s) => selectedPeriod || inRange(s.transactionDate, monthStart, tomorrow)).length,
    },
    quotes: {
      accepted,
      rejected,
      expired: expiredCount,
      awaiting: awaiting.length,
      awaitingAmount: money(
        awaiting.reduce((sum, q) => sum + Number(q.total || 0), 0),
        precision
      ),
      conversionRate: decided ? Math.round((accepted / decided) * 100) : 0,
    },
  };
};

module.exports = { buildSaleOverview };
