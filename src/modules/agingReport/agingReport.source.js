/* eslint-disable no-param-reassign */
const crypto = require('crypto');
const { promisify } = require('util');
const v8 = require('v8');
const zlib = require('zlib');
const mongoose = require('mongoose');
const httpStatus = require('http-status');
const { Sale } = require('../sale/sale.model');
const { SalePayment } = require('../salePayment/salePayment.model');
const { SaleReturn } = require('../saleReturn/saleReturn.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
const { PurchaseReturn } = require('../purchaseReturn/purchaseReturn.model');
const { Expense } = require('../expense/expense.model');
const { ExpensePayment } = require('../expense/expensePayment.model');
const { Contact } = require('../contact/contact.model');
const { JournalTransaction } = require('../journal/journal.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { AgingSource } = require('./agingReport.source.model');
const logger = require('../../config/logger');
const ApiError = require('../../utils/ApiError');
const { isObjectId } = require('../../workers/transfer');

/**
 * The documents the aging reports are rebuilt from, kept in memory of the report thread.
 *
 * Reading them takes most of the time of a report and every report date needs the same ones. So they are read once
 * per site and kind, and each request reads only what was written since the previous one. A copy in the database
 * (agingReport.source.model) carries them over a restart. No balance is kept here: the calculation runs on these rows
 * for every report date.
 *
 * Rows are recognised by `updatedAt`. A script that writes to a collection directly must set it.
 */

const MAX_RECORDS = 100000;
// A large batch keeps a report of tens of thousands of rows to a few round trips instead of one per 1,000 rows.
const BATCH_SIZE = 20000;
// Longer than a MongoDB transaction may stay open (60 seconds): `updatedAt` is set before the commit shows it.
const OVERLAP_MS = 2 * 60 * 1000;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const VERIFY_EVERY_MS = 60 * 60 * 1000;
const SAVE_EVERY_MS = 10 * 60 * 1000;
const SAVE_DELAY_MS = 5 * 1000;
const MAX_SOURCES = 2;
// a MongoDB document holds 16 MB; a larger source is simply read again after a restart
const MAX_SAVED_BYTES = 15 * 1024 * 1024;
// raise it when the kept rows change in a way the field lists do not show, such as a `keep` rule
const FORMAT = 2;

const EVENT = ['status', 'journalTransaction', 'deleted', 'deletedAt', 'voided', 'voidedAt'];
const notDraft = (row) => row.status !== 'DRAFT';
const JOURNALS = {
  model: JournalTransaction,
  fields: [
    'transactionDate',
    'transactionNumber',
    'referenceNumber',
    'transactionDetail',
    'sourceType',
    'sourceId',
    'reversedBy',
    'reverses',
    'status',
    'deleted',
  ],
};
const POSTINGS = {
  model: JournalTransactionDetail,
  fields: ['account', 'debit', 'credit', 'transactionDate', 'description', 'deleted'],
};
const CONTACTS = {
  model: Contact,
  fields: ['displayName', 'companyName', 'contactNumber', 'contactType', 'mappingAccount'],
};
// Archived documents are kept on purpose: deleting one today must not erase it from a past position.
const DATASETS = {
  receivable: {
    documents: {
      model: Sale,
      keep: notDraft,
      fields: [
        ...EVENT,
        'transactionNumber',
        'customerRefNumber',
        'customer',
        'transactionDate',
        'dueDate',
        'items.journalTransaction',
        'items.accountReceivable',
        'finalAmount',
        'initialPaidAmount',
        'paidAmount',
        'returnedAmount',
        'creditAppliedAmount',
        'remainingAmount',
        'lateFeeAmount',
        'lateFeePaidAmount',
        'emails',
        'emailSentAt',
        'saleOrder',
        'tags',
      ],
    },
    payments: {
      model: SalePayment,
      fields: [...EVENT, 'sale', 'amount', 'overpaymentAmount', 'paymentDate', 'lateFeeRecognitionJournal'],
    },
    returns: { model: SaleReturn, keep: notDraft },
    contacts: CONTACTS,
  },
  payable: {
    documents: {
      model: PurchaseBill,
      keep: (row) => notDraft(row) && row.kind !== 'RETENTION_RELEASE',
      fields: [
        ...EVENT,
        'kind',
        'transactionNumber',
        'vendorInvoiceNumber',
        'referenceNumber',
        'vendor',
        'transactionDate',
        'dueDate',
        'items.journalTransaction',
        'payableAccount',
        'creditApplications',
        'finalAmount',
        'remainingAmount',
        'returnedAmount',
        'tags',
      ],
    },
    payments: { model: PurchasePayment, fields: [...EVENT, 'items.bill', 'items.amount', 'paymentDate'] },
    returns: { model: PurchaseReturn, keep: notDraft },
    expenses: { model: Expense, keep: (row) => row.payLater === true && Boolean(row.journalTransaction) },
    expensePayments: { model: ExpensePayment },
    contacts: CONTACTS,
  },
};
const LEDGER = { journals: JOURNALS, postings: POSTINGS };
const projectionOf = ({ fields }) =>
  fields ? Object.fromEntries([...fields, 'createdAt', 'updatedAt'].map((field) => [field, 1])) : undefined;

/** Ids as text: smaller, and compared thousands of times without converting them again. */
const plain = (value) => {
  if (value === null || typeof value !== 'object' || value instanceof Date) return value;
  if (isObjectId(value)) return value.toHexString();
  if (Array.isArray(value)) return value.map(plain);
  const row = {};
  Object.keys(value).forEach((key) => {
    row[key] = plain(value[key]);
  });
  return row;
};
const toObjectId = (id) => new mongoose.Types.ObjectId(String(id));

const read = async ({ model, ...dataset }, filter) => {
  const rows = await model.collection
    .find(filter, { projection: projectionOf(dataset), batchSize: BATCH_SIZE })
    .limit(MAX_RECORDS + 1)
    .toArray();
  if (rows.length > MAX_RECORDS)
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Data laporan melebihi batas aman. Hubungi administrator untuk ekspor arsip.'
    );
  return rows.map(plain);
};

const journalRefs = ({ documents, payments, returns, expenses, expensePayments }) => {
  const refs = new Set();
  const add = (id) => id && refs.add(id);
  [documents, expenses].forEach((rows) =>
    rows?.forEach((doc) => {
      add(doc.journalTransaction);
      (doc.items || []).forEach((item) => add(item.journalTransaction));
      (doc.creditApplications || []).forEach((application) => add(application.journalTransaction));
    })
  );
  [payments, expensePayments].forEach((rows) =>
    rows?.forEach((payment) => {
      add(payment.journalTransaction);
      add(payment.lateFeeRecognitionJournal);
    })
  );
  returns.forEach((ret) => {
    add(ret.journalTransaction);
    add(ret.refundJournal);
    (ret.applications || []).forEach((application) => add(application.journalTransaction));
  });
  return refs;
};

const createSource = (site, kind) => ({
  site,
  kind,
  loadedAt: null,
  verifiedAt: null,
  savedAt: null,
  isChanged: false,
  since: null,
  // rows by id, per dataset, and what tells a removed row: see `sync`
  rows: {},
  settled: {},
  created: {},
  accountIds: new Set(),
  ownerByDetail: new Map(),
  // looked up and not found; asking again on every request would not help
  missing: new Set(),
});

const datasetsOf = (source) => ({ ...DATASETS[source.kind], ...LEDGER });
const siteFilter = (source) => ({ site: toObjectId(source.site) });

const addJournals = (source, rows) =>
  rows.forEach((journal) => {
    source.rows.journals.set(journal._id, journal);
    (journal.transactionDetail || []).forEach((id) => source.ownerByDetail.set(id, journal._id));
  });

const createdSince = (rows, date) => rows.filter((row) => row.createdAt >= date);

/** The rows whose number tells that one was removed; of the postings only those of the accounts held matter. */
const countFilter = (source, name) => ({
  ...siteFilter(source),
  ...(name === 'postings' ? { account: { $in: [...source.accountIds].map(toObjectId) } } : {}),
});

/** Put rows over the ones held, or take them out when they no longer belong. */
const put = (source, name, rows) => {
  if (name === 'journals') {
    addJournals(source, rows);
    return;
  }
  const { keep } = datasetsOf(source)[name];
  const belongs =
    name === 'postings' ? (row) => row.deleted !== true && source.accountIds.has(row.account) : (row) => !keep || keep(row);
  rows.forEach((row) => (belongs(row) ? source.rows[name].set(row._id, row) : source.rows[name].delete(row._id)));
};

/**
 * Compare the rows held with the ids in the database: drop the removed ones and read the ones never seen.
 * @returns {Promise<Object[]>} the rows read
 */
const repair = async (source, name) => {
  const dataset = datasetsOf(source)[name];
  const held = source.rows[name];
  const filter = countFilter(source, name);
  const stored = await dataset.model.collection.find(filter, { projection: { _id: 1 } }).toArray();
  const ids = new Set(stored.map((row) => String(row._id)));
  const removed = [...held.keys()].filter((id) => !ids.has(id));
  removed.forEach((id) => {
    if (name === 'journals') (held.get(id).transactionDetail || []).forEach((detail) => source.ownerByDetail.delete(detail));
    held.delete(id);
  });
  // only the journals something points to are held: `linkJournals` reads those
  const unknown = name === 'journals' ? [] : [...ids].filter((id) => !held.has(id));
  const rows = unknown.length ? await read(dataset, { ...siteFilter(source), _id: { $in: unknown.map(toObjectId) } }) : [];
  put(source, name, rows);
  logger.info(`Aging source ${source.kind}/${name}: ${removed.length} rows removed, ${rows.length} looked up`);
  return rows;
};

/**
 * Read what was written since the previous sync and put it over the rows held.
 * @returns {Promise<Object>} the rows written, per dataset
 */
const sync = async (source) => {
  const { since } = source;
  const next = new Date(Date.now() - OVERLAP_MS);
  const changes = {};
  await Promise.all(
    Object.entries(datasetsOf(source)).map(async ([name, dataset]) => {
      const [written, total] = await Promise.all([
        read(dataset, { ...siteFilter(source), updatedAt: { $gte: since } }),
        dataset.model.collection.countDocuments(countFilter(source, name)),
      ]);
      const held = source.rows[name];
      const counted = name === 'postings' ? written.filter((row) => source.accountIds.has(row.account)) : written;
      const ids = new Set(written.map((row) => row._id));
      (source.created[name] || []).forEach((id) => {
        if (!ids.has(id)) held.delete(id);
      });
      const before = new Map(written.map((row) => [row._id, held.get(row._id)]));
      put(source, name, written);
      changes[name] = written.filter((row) => {
        const was = before.get(row._id);
        return was ? was.updatedAt?.getTime() !== row.updatedAt.getTime() : held.has(row._id);
      });
      // The rows created before `since` stay the same in number, unless one was removed. A write between the two
      // reads above gives a wrong number as well; comparing the ids settles both.
      const settled = total - createdSince(counted, since).length;
      if (source.settled[name] !== undefined && source.settled[name] !== settled)
        changes[name] = [...changes[name], ...(await repair(source, name))];
      source.created[name] = createdSince(counted, next).map((row) => row._id);
      source.settled[name] = total - source.created[name].length;
    })
  );
  source.since = next;
  return changes;
};

/** Name the journal on each posting. */
const nameJournals = (source) =>
  source.rows.postings.forEach((posting) => {
    posting.journalId = source.ownerByDetail.get(posting._id);
  });

/** Read the journals the rows point to and do not hold yet: of the documents, of the postings, and the reversals. */
const linkJournals = async (source, documentIds) => {
  const { rows, missing } = source;
  const { journals } = rows;
  const wanted = (ids) => [...ids].filter((id) => id && !journals.has(id) && !missing.has(id));
  const fetch = async (ids, filter) => {
    if (!ids.length) return;
    addJournals(source, await read(JOURNALS, { ...siteFilter(source), ...filter(ids.map(toObjectId)) }));
  };
  const refs = wanted(journalRefs(rows));
  await Promise.all([
    fetch(refs, (ids) => ({ _id: { $in: ids } })),
    source.kind === 'receivable' &&
      fetch(documentIds, (ids) => ({ sourceType: { $in: ['SALE', 'SALE_ADJUSTMENT'] }, sourceId: { $in: ids } })),
  ]);
  const unowned = [...rows.postings.keys()].filter((id) => !source.ownerByDetail.has(id) && !missing.has(id));
  await fetch(unowned, (ids) => ({ transactionDetail: { $in: ids } }));
  const reversals = wanted([...journals.values()].map((journal) => journal.reversedBy));
  await fetch(reversals, (ids) => ({ _id: { $in: ids } }));
  [...refs, ...reversals].forEach((id) => !journals.has(id) && missing.add(id));
  unowned.forEach((id) => !source.ownerByDetail.has(id) && missing.add(id));
  nameJournals(source);
};

const loadPostings = async (source, accountIds) => {
  const rows = await read(POSTINGS, { ...siteFilter(source), account: { $in: accountIds.map(toObjectId) } });
  accountIds.forEach((id) => source.accountIds.add(id));
  put(source, 'postings', rows);
  const created = createdSince(rows, source.since).map((row) => row._id);
  source.created.postings = [...(source.created.postings || []), ...created];
  source.settled.postings = (source.settled.postings || 0) + rows.length - created.length;
};

const load = async (source) => {
  Object.assign(source, createSource(source.site, source.kind), {
    loadedAt: Date.now(),
    since: new Date(Date.now() - OVERLAP_MS),
  });
  const datasets = DATASETS[source.kind];
  await Promise.all(
    Object.entries(datasets).map(async ([name, dataset]) => {
      const rows = await read(dataset, siteFilter(source));
      source.settled[name] = rows.length - createdSince(rows, source.since).length;
      source.rows[name] = new Map(rows.filter((row) => !dataset.keep || dataset.keep(row)).map((row) => [row._id, row]));
    })
  );
  source.rows.journals = new Map();
  source.rows.postings = new Map();
};

const shapeOf = (kind) =>
  crypto
    .createHash('sha1')
    .update(
      JSON.stringify([FORMAT, { ...DATASETS[kind], ...LEDGER }], (key, value) => (key === 'model' ? undefined : value))
    )
    .digest('hex');

/** Take over the saved copy, when there is a usable one. */
const restore = async (source) => {
  try {
    const saved = await AgingSource.findOne({
      ...siteFilter(source),
      kind: source.kind,
      shape: shapeOf(source.kind),
    }).lean();
    if (!saved) return;
    // a lean read gives the BSON Binary, which holds the Buffer
    const content = Buffer.isBuffer(saved.content) ? saved.content : saved.content.buffer;
    Object.assign(source, v8.deserialize(await promisify(zlib.gunzip)(content)), { verifiedAt: null, savedAt: Date.now() });
    nameJournals(source);
  } catch (error) {
    logger.warn(`Saved aging source could not be used: ${error.message}`);
    Object.assign(source, createSource(source.site, source.kind));
  }
};

const save = async (source) => {
  source.savedAt = Date.now();
  try {
    const content = await promisify(zlib.gzip)(v8.serialize(source), { level: 1 });
    if (content.length > MAX_SAVED_BYTES) return;
    await AgingSource.updateOne(
      { ...siteFilter(source), kind: source.kind },
      { shape: shapeOf(source.kind), content },
      { upsert: true }
    );
  } catch (error) {
    logger.warn(`Aging source was not saved: ${error.message}`);
  }
};

/** Whether the held postings still add up to the ledger in the database. */
const matchesLedger = async (source) => {
  const [stored] = await JournalTransactionDetail.collection
    .aggregate([
      {
        $match: {
          ...siteFilter(source),
          deleted: { $ne: true },
          account: { $in: [...source.accountIds].map(toObjectId) },
        },
      },
      { $group: { _id: null, count: { $sum: 1 }, debit: { $sum: '$debit' }, credit: { $sum: '$credit' } } },
    ])
    .toArray();
  const held = { count: 0, debit: 0, credit: 0 };
  source.rows.postings.forEach((row) => {
    held.count += 1;
    held.debit += Number(row.debit) || 0;
    held.credit += Number(row.credit) || 0;
  });
  const { count, debit, credit } = stored || { count: 0, debit: 0, credit: 0 };
  // the same amounts added in another order differ in their last digits
  const isSame = (a, b) => Math.abs(a - b) <= Math.max(0.01, Math.abs(a) * 1e-12);
  return count === held.count && isSame(debit, held.debit) && isSame(credit, held.credit);
};

const hasRows = (changes) => Object.values(changes).some((rows) => rows.length);
const list = (source, name) => [...source.rows[name].values()];

/** Bring a source up to date and hand out its rows, with the postings of the accounts `selectAccounts` asks for. */
const refresh = async (source, selectAccounts) => {
  if (!source.loadedAt) await restore(source);
  if (!source.loadedAt || Date.now() - source.loadedAt > MAX_AGE_MS) await load(source);
  const changes = await sync(source);
  const documents = Object.fromEntries(Object.keys(DATASETS[source.kind]).map((name) => [name, list(source, name)]));
  const added = [...selectAccounts(documents)].filter((id) => !source.accountIds.has(id));
  const isFirst = source.accountIds.size === 0;
  if (added.length) await loadPostings(source, added);
  if (isFirst || added.length || hasRows(changes))
    await linkJournals(
      source,
      (isFirst ? documents.documents : changes.documents).map((row) => row._id)
    );
  source.isChanged = source.isChanged || isFirst || added.length > 0 || hasRows(changes);

  if (!source.verifiedAt || Date.now() - source.verifiedAt > VERIFY_EVERY_MS) {
    if (!isFirst && !(await matchesLedger(source))) {
      // a posting written just now, or one changed without `updatedAt`: a second look tells them apart
      const later = await sync(source);
      if (hasRows(later))
        await linkJournals(
          source,
          later.documents.map((row) => row._id)
        );
      if (!(await matchesLedger(source))) {
        logger.warn(`Aging source of ${source.kind} did not add up to the ledger and is read again`);
        await load(source);
        return refresh(source, selectAccounts);
      }
    }
    source.verifiedAt = Date.now();
  }
  return Object.fromEntries(Object.keys(datasetsOf(source)).map((name) => [name, list(source, name)]));
};

/** Saving holds the thread for a moment, so it waits until the reports asked for now have been answered. */
const saveLater = (entry) => {
  const { source } = entry;
  const isDue = !source.savedAt || Date.now() - source.savedAt > SAVE_EVERY_MS;
  if (entry.saving || !source.isChanged || !isDue) return;
  entry.saving = setTimeout(() => {
    entry.saving = null;
    source.isChanged = false;
    entry.queue = entry.queue.then(() => save(source));
  }, SAVE_DELAY_MS);
  entry.saving.unref();
};

const sources = new Map();

/**
 * The current source rows of a site. Requests for the same site and kind wait for each other, so they share the
 * first reading.
 * @param {string} site
 * @param {'receivable'|'payable'} kind
 * @param {(documents: Object) => Iterable<string>} selectAccounts ids of the accounts whose postings are needed
 * @returns {Promise<Object>} arrays of plain rows with text ids; read only
 */
const readSource = (site, kind, selectAccounts) => {
  const key = `${site}|${kind}`;
  const entry = sources.get(key) || { source: createSource(String(site), kind), queue: Promise.resolve() };
  sources.delete(key);
  sources.set(key, entry);
  if (sources.size > MAX_SOURCES) sources.delete(sources.keys().next().value);
  const result = entry.queue.then(() => refresh(entry.source, selectAccounts));
  entry.queue = result.catch(() => {
    // half read: start over with the next request
    entry.source = createSource(String(site), kind);
  });
  result.then(
    () => saveLater(entry),
    () => {}
  );
  return result;
};

module.exports = { readSource, clear: () => sources.clear() };
