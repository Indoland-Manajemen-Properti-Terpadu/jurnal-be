const crypto = require('crypto');
const mongoose = require('mongoose');
const { Sale } = require('../sale/sale.model');
const { SalePayment } = require('../salePayment/salePayment.model');
const { SaleReturn } = require('../saleReturn/saleReturn.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
const { PurchaseReturn } = require('../purchaseReturn/purchaseReturn.model');
const { Expense } = require('../expense/expense.model');
const { ExpensePayment } = require('../expense/expensePayment.model');
const { Account } = require('../account/account.model');
const { Contact } = require('../contact/contact.model');
const { Tag } = require('../tag/tag.model');
const { AccountMapping, GeneralSetting } = require('../setting/setting.model');
const { JournalTransaction } = require('../journal/journal.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { ACCOUNT_FIELDS } = require('./agingReport.accounts');
const { SIGNATURE_FIELDS, signatureOf } = require('./agingReport.signature');

// Two minutes: longer than a MongoDB transaction may stay open (60 seconds), because `updatedAt` is set when a
// document is saved and becomes visible only at commit.
const OVERLAP_MS = 2 * 60 * 1000;
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 20;

const SOURCES = {
  receivable: {
    documents: [Sale],
    events: [
      [SalePayment, 'paymentDate'],
      [SaleReturn, 'transactionDate'],
    ],
  },
  payable: {
    documents: [PurchaseBill, Expense],
    events: [
      [PurchasePayment, 'transactionDate'],
      [PurchaseReturn, 'transactionDate'],
      [ExpensePayment, 'transactionDate'],
    ],
  },
};
const SETUP = [Contact, AccountMapping, GeneralSetting, Tag];

/** The documents a filter matches and those written since `since`: an insert, edit or delete gives another value. */
const stateOf = async ({ collection }, filter, since) => {
  const [count, [recent]] = await Promise.all([
    collection.countDocuments(filter),
    collection
      .aggregate([
        { $match: { ...filter, updatedAt: { $gte: since } } },
        { $group: { _id: null, count: { $sum: 1 }, times: { $sum: { $toLong: '$updatedAt' } } } },
      ])
      .toArray(),
  ]);
  return `${count}:${recent ? `${recent.count}:${recent.times}` : 0}`;
};

/** The accounts by content: every posting writes a new balance, and so a new `updatedAt`, on its accounts. */
const accountsState = async (filter) => {
  const projection = Object.fromEntries(ACCOUNT_FIELDS.map((field) => [field, 1]));
  const accounts = await Account.collection.find(filter, { projection, sort: { _id: 1 } }).toArray();
  return crypto.createHash('sha1').update(JSON.stringify(accounts)).digest('base64');
};

/**
 * What the data behind a position looks like. For a past date only what is dated up to it counts, so the
 * transactions of today do not discard it. Documents of a past date are counted here and compared by
 * `documentsUnchanged`, because a payment made today also touches them.
 * @param {string} site
 * @param {'receivable'|'payable'} kind
 * @param {Date} since
 * @param {Date} [end] end of a past report date
 * @returns {Promise<string>}
 */
const readVersion = async (site, kind, since, end) => {
  const all = { site: new mongoose.Types.ObjectId(String(site)) };
  const until = (field) => (end ? { ...all, [field]: { $lte: end } } : all);
  const { documents, events } = SOURCES[kind];
  const parts = await Promise.all([
    stateOf(JournalTransactionDetail, { ...until('transactionDate'), deleted: { $ne: true } }, since),
    // no count: a journal is only removed together with its details
    JournalTransaction.collection
      .find({ ...until('transactionDate'), updatedAt: { $gte: since } }, { projection: { _id: 0, updatedAt: 1 } })
      .toArray()
      .then((rows) => `${rows.length}:${rows.reduce((sum, row) => sum + row.updatedAt.getTime(), 0)}`),
    ...events.map(([model, field]) => stateOf(model, until(field), since)),
    ...documents.map((model) =>
      end ? model.collection.countDocuments(until('transactionDate')) : stateOf(model, all, since)
    ),
    accountsState(all),
    ...SETUP.map((model) => stateOf(model, all, since)),
  ]);
  return parts.join('|');
};

/** Whether the documents written since `since` still hold what the past position was calculated from. */
const documentsUnchanged = async (site, kind, since, end, signatures) => {
  const filter = {
    site: new mongoose.Types.ObjectId(String(site)),
    transactionDate: { $lte: end },
    updatedAt: { $gte: since },
  };
  const projection = Object.fromEntries(SIGNATURE_FIELDS.map((field) => [field, 1]));
  const changed = await Promise.all(
    SOURCES[kind].documents.map((model) => model.collection.find(filter, { projection }).toArray())
  );
  return changed.flat().every((doc) => signatures.get(String(doc._id)) === signatureOf(doc));
};

const isCurrent = async (site, kind, end, { since, version, position }) => {
  const [now, then] = await Promise.all([readVersion(site, kind, since, end), version]);
  if (now !== then) return false;
  return !end || documentsUnchanged(site, kind, since, end, (await position).signatures);
};

const entries = new Map();

const remember = (key, entry) => {
  entries.delete(key);
  entries.set(key, entry);
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value);
};

/**
 * Reuse a calculated position while its source data has not changed, so the summary, the table pages, the invoice
 * details and the exports of one report date are calculated once. Requests that arrive together share one calculation.
 * shortcut: lives in the memory of one process; move it to a shared store when the API runs on several instances.
 * @param {string} key identifies the position within the site and kind
 * @param {string} site
 * @param {'receivable'|'payable'} kind
 * @param {() => Promise<Object>} load
 * @param {Date} [end] end of a past report date; its position must carry `signatures`
 * @returns {Promise<Object>} shared object: callers must not change it
 */
const reuse = async (key, site, kind, load, end) => {
  const fullKey = `${site}|${kind}|${key}`;
  const known = entries.get(fullKey);
  if (known && Date.now() < known.expiresAt) {
    if (await isCurrent(site, kind, end, known)) {
      if (entries.get(fullKey) === known) remember(fullKey, known);
      return known.position;
    }
    // another request may have started the new calculation while this one was checking
    if (entries.get(fullKey) !== known) return reuse(key, site, kind, load, end);
  }
  const since = new Date(Date.now() - OVERLAP_MS);
  const version = readVersion(site, kind, since, end);
  // the version is read first: a write during the calculation makes the next request calculate again
  const entry = { since, version, position: version.then(load), expiresAt: Date.now() + MAX_AGE_MS };
  remember(fullKey, entry);
  try {
    return await entry.position;
  } catch (error) {
    if (entries.get(fullKey) === entry) entries.delete(fullKey);
    throw error;
  }
};

module.exports = { reuse, clear: () => entries.clear() };
