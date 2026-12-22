const { idOf } = require('./cashFlow.mapping');

const documentInfo = (type, doc) => ({ type, id: idOf(doc), transactionNumber: doc.transactionNumber || doc.code || null });
const itemAccount = (item) => idOf(item.account) || idOf(item.product?.buyingInfo?.purchaseAccount);

/** Allocate an actual paid amount over source item purposes. The payment remains the sole amount authority. */
const purchasePurposes = (payment) =>
  (payment.items || []).flatMap((item) => {
    const { bill } = item;
    const order = item.purchaseOrder || bill?.retentionRelease?.purchaseOrder;
    const source = bill?.items?.length ? bill : order;
    if (!source?.items?.length) return [];
    const counterpart = item.kind === 'DP' ? idOf(item.paymentRequest?.advanceAccount) : idOf(bill?.payableAccount);
    if (!counterpart) return [];
    const { items } = source;
    const total = items.reduce((value, row) => value + Number(row.amount || 0), 0);
    return total > 0
      ? items.map((row) => ({
          counterpart,
          account: itemAccount(row) || counterpart,
          amount: (item.amount * Number(row.amount || 0)) / total,
          document: documentInfo(source === bill ? 'PurchaseBill' : 'PurchaseOrder', source),
        }))
      : [];
  });

/** Respect explicit invoice-item allocations, falling back to invoice proportions only for older payments. */
const salePurposes = (payment) => {
  const { sale } = payment;
  if (!sale?.items?.length) return [];
  const allocated = new Map();
  (payment.items || [])
    .filter((item) => idOf(item.saleItem))
    .forEach((item) => {
      const key = idOf(item.saleItem);
      allocated.set(key, (allocated.get(key) || 0) + Number(item.amount || 0));
    });
  const explicit = allocated.size > 0;
  return sale.items
    .filter((item) => idOf(item.accountReceivable))
    .map((item) => ({
      counterpart: idOf(item.accountReceivable),
      account: idOf(item.salesAccount) || idOf(item.accountReceivable),
      amount: explicit ? Number(allocated.get(idOf(item)) || 0) : Number(item.amount || 0),
      document: documentInfo('Sale', sale),
    }))
    .filter((entry) => entry.amount > 0);
};

/**
 * Batch-load source purposes and labels, scoped to the site. No document value is added to journal cash totals.
 * @param {Array<Object>} journals journals of the requested period (including reversal metadata)
 * @param {ObjectId} site site id
 * @returns {Promise<Array<Object>>} annotated journals
 */
const attachSources = async (journals, site) => {
  if (!journals.length) return [];
  // Lazy imports also keep the allocation functions usable without mongoose in unit tests.
  // eslint-disable-next-line global-require
  const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
  // eslint-disable-next-line global-require
  const { SalePayment } = require('../salePayment/salePayment.model');
  // eslint-disable-next-line global-require
  const { ExpensePayment } = require('../expense/expensePayment.model');
  // eslint-disable-next-line global-require
  const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
  // eslint-disable-next-line global-require
  const { Expense } = require('../expense/expense.model');
  // eslint-disable-next-line global-require
  const { Asset } = require('../asset/asset.model');
  const ids = journals.flatMap((journal) => [journal._id, journal.reverses?._id].filter(Boolean));
  const sourceIds = journals.map((journal) => journal.sourceId).filter(Boolean);
  const idsFor = (prefix) =>
    journals
      .filter((journal) => String(journal.sourceType || '').startsWith(prefix))
      .map((journal) => journal.sourceId)
      .filter(Boolean);
  const billIds = idsFor('PURCHASE_BILL');
  const expenseIds = journals
    .filter((journal) => journal.sourceType === 'EXPENSE')
    .map((journal) => journal.sourceId)
    .filter(Boolean);
  const assetIds = idsFor('ASSET_');
  const sourceItems = {
    path: 'items.product',
    select: 'buyingInfo.purchaseAccount',
    match: { site },
    options: { autopopulate: false },
  };
  const [purchases, sales, expenses, bills, directExpenses, assets] = await Promise.all([
    PurchasePayment.find({ site, $or: [{ journalTransaction: { $in: ids } }, { _id: { $in: sourceIds } }] })
      .setOptions({ autopopulate: false })
      .populate({ path: 'vendor', select: 'displayName', match: { site }, options: { autopopulate: false } })
      .populate({
        path: 'items.paymentRequest',
        select: 'advanceAccount transactionNumber',
        match: { site },
        options: { autopopulate: false },
      })
      .populate({
        path: 'items.bill',
        match: { site },
        options: { autopopulate: false },
        populate: [
          sourceItems,
          {
            path: 'retentionRelease.purchaseOrder',
            match: { site },
            options: { autopopulate: false },
            populate: sourceItems,
          },
        ],
      })
      .populate({ path: 'items.purchaseOrder', match: { site }, options: { autopopulate: false }, populate: sourceItems })
      .lean(),
    SalePayment.find({ site, journalTransaction: { $in: ids } })
      .setOptions({ autopopulate: false })
      .populate({
        path: 'sale',
        match: { site },
        options: { autopopulate: false },
        populate: {
          path: 'customer',
          select: 'displayName',
          match: { site },
          options: { autopopulate: false },
        },
      })
      .lean(),
    ExpensePayment.find({ site, journalTransaction: { $in: ids } })
      .setOptions({ autopopulate: false })
      .populate({ path: 'expense', match: { site }, options: { autopopulate: false } })
      .lean(),
    billIds.length
      ? PurchaseBill.find({ site, _id: { $in: billIds } })
          .setOptions({ autopopulate: false })
          .select('transactionNumber vendor')
          .populate({ path: 'vendor', select: 'displayName', match: { site }, options: { autopopulate: false } })
          .lean()
      : [],
    expenseIds.length
      ? Expense.find({ site, _id: { $in: expenseIds } })
          .setOptions({ autopopulate: false })
          .select('transactionNumber contact')
          .populate({ path: 'contact', select: 'displayName', match: { site }, options: { autopopulate: false } })
          .lean()
      : [],
    assetIds.length
      ? Asset.find({ site, _id: { $in: assetIds } })
          .setOptions({ autopopulate: false })
          .select('code vendor')
          .lean()
      : [],
  ]);
  const byJournal = new Map();
  purchases.forEach((payment) =>
    byJournal.set(idOf(payment.journalTransaction), {
      purposes: purchasePurposes(payment),
      party: payment.vendor?.displayName || null,
      documents: [
        documentInfo('PurchasePayment', payment),
        ...payment.items.flatMap((item) =>
          [
            item.bill ? documentInfo('PurchaseBill', item.bill) : null,
            item.purchaseOrder ? documentInfo('PurchaseOrder', item.purchaseOrder) : null,
            item.paymentRequest ? documentInfo('PurchasePaymentRequest', item.paymentRequest) : null,
          ].filter(Boolean)
        ),
      ],
    })
  );
  sales.forEach((payment) =>
    byJournal.set(idOf(payment.journalTransaction), {
      purposes: salePurposes(payment),
      party: payment.sale?.customer?.displayName || null,
      documents: [documentInfo('SalePayment', payment), ...(payment.sale ? [documentInfo('Sale', payment.sale)] : [])],
    })
  );
  expenses.forEach((payment) => {
    const { expense } = payment;
    byJournal.set(idOf(payment.journalTransaction), {
      documents: [documentInfo('ExpensePayment', payment), ...(expense ? [documentInfo('Expense', expense)] : [])],
      purposes: (expense?.lines || [])
        .map((line) => ({
          counterpart: idOf(expense.payableAccount),
          account: idOf(line.expenseAccount),
          amount: Number(line.amount || 0),
          document: documentInfo('Expense', expense),
        }))
        .filter((entry) => entry.account && entry.counterpart && entry.amount > 0),
    });
  });
  const sourceInfo = new Map();
  bills.forEach((bill) =>
    sourceInfo.set(idOf(bill), { documents: [documentInfo('PurchaseBill', bill)], party: bill.vendor?.displayName || null })
  );
  directExpenses.forEach((expense) =>
    sourceInfo.set(idOf(expense), {
      documents: [documentInfo('Expense', expense)],
      party: expense.contact?.displayName || null,
    })
  );
  assets.forEach((asset) =>
    sourceInfo.set(idOf(asset), { documents: [documentInfo('Asset', asset)], party: asset.vendor?.name || null })
  );
  return journals.map((journal) => {
    const result = {
      ...journal,
      ...sourceInfo.get(idOf(journal.sourceId)),
      ...byJournal.get(idOf(journal.reverses) || idOf(journal)),
    };
    return {
      ...result,
      documents: [
        ...new Map((result.documents || []).map((document) => [`${document.type}:${document.id}`, document])).values(),
      ],
    };
  });
};

module.exports = { attachSources, purchasePurposes, salePurposes };
