/* eslint-disable prettier/prettier */
const mongoose = require('mongoose');
const httpStatus = require('http-status');
const _ = require('lodash');
const csv = require('csv');
const moment = require('moment');
const { JournalTransaction } = require('./journal.model');
const ApiError = require('../../utils/ApiError');
const { createJournalTransactionDetail } = require('./journalDetail.service');
const { buildJournalListFilter, escapeRegex } = require('./journal.filter');

const MediasModule = require('../medias');
const { removeFile, readFile } = require('../../utils/multer');
const validateCsv = require('../../middlewares/validateCsv');
const { importJournal } = require('./journal.validations');
const { csvHasError } = require('../../utils/csvHasError');
const { JournalTransactionDetail } = require('./journalDetail.model');
const { ld } = require('../../utils/lodash');
const AccountModule = require('../account');
const logger = require('../../config/logger');
const auditLogService = require('./journalAuditLog.service');
const { JournalAuditLog } = require('./journalAuditLog.model');
const { PettyCashFund } = require('../pettyCash/pettyCashFund.model');
const { API_ACTOR } = require('../../constant/actor');
const { Tag } = require('../tag/tag.model');
const { AccountingPeriod } = require('../accountingPeriod/accountingPeriod.model');

const { Account } = AccountModule.model;
const { getSourceLabel } = require('./journal.source');
const { Asset } = require('../asset/asset.model');
const { JOURNAL_SOURCE: ASSET_JOURNAL_SOURCE } = require('../asset/asset.constant');
const { buildAssetInfo } = require('../asset/asset.info');
const { withLiveVendor } = require('../asset/asset.vendor');
const {
  getLineError,
  hasDistinctAccounts,
  isTransactionDateAllowed,
  normalizeReferenceNumber,
  MESSAGES: JOURNAL_RULE_MESSAGES,
} = require('./journal.rules');
const { buildReversalDetails } = require('./journal.reversal');
const { computeRunningBalances, balanceAfterJournal } = require('./journal.balance');
const {
  assertPostableAccounts,
  isHeadAccount,
  isPostableEnforced,
  buildAccountTree,
  getDescendantIds,
} = require('../account/account.hierarchy');

const PETTY_CASH_SOURCE_PREFIX = 'PETTY_CASH';
const isPettyCashJournal = (journal) => String(journal.sourceType || '').startsWith(PETTY_CASH_SOURCE_PREFIX);

const { isSaleReturnSource, isSaleInvoiceSource, isSalePaymentSource } = require('./journal.source');

const PURCHASE_SOURCE_PREFIX = 'PURCHASE';
const isPurchaseJournal = (journal) => String(journal.sourceType || '').startsWith(PURCHASE_SOURCE_PREFIX);

const isStockOpnameJournal = (journal) => journal.sourceType === 'STOCK_OPNAME';

const EXPENSE_SOURCE_PREFIX = 'EXPENSE';
const isExpenseJournal = (journal) => String(journal.sourceType || '').startsWith(EXPENSE_SOURCE_PREFIX);

const VOID_BLOCK_REASON = {
  STOCK_OPNAME:
    'Jurnal ini dibuat oleh stok opname dan tidak bisa dibatalkan dari menu jurnal. Batalkan opnamenya di menu Stok Opname.',
  ALREADY_VOID: 'Journal transaksi sudah dibatalkan',
  PETTY_CASH:
    'Jurnal ini dibuat oleh modul Kas Kecil dan tidak bisa dibatalkan dari menu jurnal. Koreksi lewat menu Kas Kecil atau dengan jurnal koreksi pada akun selain kas kecil.',
  EXPENSE:
    'Jurnal ini dibuat oleh modul Biaya dan tidak bisa dibatalkan dari menu jurnal. Batalkan (void) biaya atau pembayaran biayanya di menu Biaya.',
  PURCHASE:
    'Jurnal ini dibuat oleh modul Pembelian dan tidak bisa dibatalkan dari menu jurnal. Batalkan (void) tagihan atau payment voucher yang bersangkutan di menu Pembelian.',
  SALE_RETURN:
    'Jurnal ini dibuat oleh retur penjualan dan tidak bisa dibatalkan dari menu jurnal. Batalkan (void) returnya di menu Retur Penjualan.',
  SALE:
    'Jurnal ini dibuat oleh faktur penjualan dan tidak bisa dibatalkan dari menu jurnal. Batalkan (void) fakturnya di menu Penjualan.',
  SALE_PAYMENT:
    'Jurnal ini dibuat oleh pembayaran penjualan dan tidak bisa dibatalkan dari menu jurnal. Hapus pembayarannya di menu Penjualan.',
  API_CREATED:
    'Jurnal tidak dapat dibatalkan secara manual karena dibuat lewat integrasi API. Pembatalan juga harus dilakukan melalui jalur API.',
  RECONCILED:
    'Jurnal tidak dapat dibatalkan karena sudah melalui proses rekonsiliasi bank. Lakukan Un-Reconcile terlebih dahulu.',
  PETTY_CASH_ACCOUNT:
    'Jurnal ini memakai akun kas kecil yang masih aktif sehingga jurnal pembaliknya akan ditolak. Koreksi lewat menu Kas Kecil.',
  PERIOD_LOCKED: 'Tanggal jurnal berada dalam periode yang dikunci atau ditutup buku.',
};

/**
 * Petty cash funds that are not closed yet and use one of `accountIds`.
 */
const findOpenPettyCashFunds = async (site, accountIds, session = null) => {
  if (!accountIds.length) return [];
  return PettyCashFund.find(
    { site, account: { $in: accountIds }, status: { $ne: 'CLOSED' }, deleted: false },
    { code: 1, name: 1, account: 1 }
  )
    .session(session)
    .lean();
};

/**
 * Work out which journals can be voided, using the same rules as voidJournalTransaction and the period lock middleware.
 * @param {Array<Object>} journals - plain journals ({ id, status, sourceType, transactionDate, transactionDetail: [id] })
 * @param {String} site
 * @param {String} [performedBy] - requester, API_ACTOR when called through an API token
 * @returns {Promise<Map<String, {canVoid: Boolean, voidBlockedReason: String|null}>>}
 */
const getVoidability = async (journals, site, performedBy = null) => {
  const journalIds = journals.map((j) => String(j.id || j._id));
  const detailIds = journals.flatMap((j) => (j.transactionDetail || []).map((d) => String(d.id || d._id || d)));

  const [details, apiLogs, periods] = await Promise.all([
    JournalTransactionDetail.find({ _id: { $in: detailIds } }, { account: 1, isReconciled: 1 }, { autopopulate: false }).lean(),
    performedBy === API_ACTOR
      ? []
      : JournalAuditLog.find({ journal: { $in: journalIds }, action: 'CREATE', performedBy: API_ACTOR }, { journal: 1 }).lean(),
    AccountingPeriod.find({ site, isActive: true, deleted: false }, { startDate: 1, endDate: 1 }).lean(),
  ]);
  const reconciledIds = new Set(details.filter((d) => d.isReconciled).map((d) => String(d._id)));
  const accountByDetail = new Map(details.map((d) => [String(d._id), String(d.account)]));
  // the reversal journal is created as a manual journal, so it is rejected for accounts of an open petty cash fund
  const pettyCashFunds = await findOpenPettyCashFunds(site, [...new Set(accountByDetail.values())]);
  const pettyCashAccountIds = new Set(pettyCashFunds.map((f) => String(f.account)));
  const apiJournalIds = new Set(apiLogs.map((l) => String(l.journal)));

  return new Map(
    journals.map((journal) => {
      const id = String(journal.id || journal._id);
      const date = moment(journal.transactionDate).toDate();
      let reason = null;
      if (journal.status === 'VOID') reason = VOID_BLOCK_REASON.ALREADY_VOID;
      else if (isPettyCashJournal(journal)) reason = VOID_BLOCK_REASON.PETTY_CASH;
      else if (isStockOpnameJournal(journal)) reason = VOID_BLOCK_REASON.STOCK_OPNAME;
      else if (isPurchaseJournal(journal)) reason = VOID_BLOCK_REASON.PURCHASE;
      else if (isExpenseJournal(journal)) reason = VOID_BLOCK_REASON.EXPENSE;
      else if (isSaleReturnSource(journal.sourceType)) reason = VOID_BLOCK_REASON.SALE_RETURN;
      else if (isSaleInvoiceSource(journal.sourceType)) reason = VOID_BLOCK_REASON.SALE;
      else if (isSalePaymentSource(journal.sourceType)) reason = VOID_BLOCK_REASON.SALE_PAYMENT;
      else if (apiJournalIds.has(id)) reason = VOID_BLOCK_REASON.API_CREATED;
      else if ((journal.transactionDetail || []).some((d) => reconciledIds.has(String(d.id || d._id || d))))
        reason = VOID_BLOCK_REASON.RECONCILED;
      else if ((journal.transactionDetail || []).some((d) => pettyCashAccountIds.has(accountByDetail.get(String(d.id || d._id || d)))))
        reason = VOID_BLOCK_REASON.PETTY_CASH_ACCOUNT;
      else if (periods.some((p) => p.startDate <= date && p.endDate >= date)) reason = VOID_BLOCK_REASON.PERIOD_LOCKED;
      return [id, { canVoid: !reason, voidBlockedReason: reason }];
    })
  );
};

/**
 * Accounts of an open petty cash fund may only move through the petty cash module, otherwise their
 * general ledger balance stops being equal to the pagu.
 */
const assertNoPettyCashAccount = async (data, session) => {
  if (isPettyCashJournal(data)) return;
  const accountIds = data.transactionDetail.map((d) => d.account && (d.account._id || d.account)).filter(Boolean);
  const [fund] = await findOpenPettyCashFunds(data.site, accountIds, session);
  if (fund) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Akun kas kecil ${fund.code} (${fund.name}) tidak boleh dipakai di jurnal manual. Gunakan menu Kas Kecil.`
    );
  }
};

module.exports.getVoidability = getVoidability;

/**
 * Add an `asset` block (code, name, vendor, location, photos, ...) to the journals an asset created.
 * Other journals come back unchanged.
 * @param {Array<Object>} journals - plain journals
 */
const attachAssetInfo = async (journals) => {
  const assetSources = Object.values(ASSET_JOURNAL_SOURCE);
  const ids = [...new Set(journals.filter((j) => assetSources.includes(j.sourceType) && j.sourceId).map((j) => String(j.sourceId)))];
  if (ids.length === 0) return journals;

  const assets = await Asset.find({ _id: { $in: ids } }, {}, { autopopulate: false }).select('-schedule').lean();
  await withLiveVendor(assets);
  const infoById = new Map(assets.map((asset) => [String(asset._id), buildAssetInfo(asset)]));
  return journals.map((journal) => {
    const asset = infoById.get(String(journal.sourceId));
    return assetSources.includes(journal.sourceType) && asset ? { ...journal, asset } : journal;
  });
};

module.exports.getJournalTransaction = async (filter) => {
  const data = await JournalTransaction.find({ ...filter, deleted: false });
  return data;
};

module.exports.getJournalTransactionDetail = async (id, site, performedBy = null) => {
  const data = await JournalTransaction.findOne({ _id: id, site, deleted: false });
  if (!data) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Data journal detail tidak ditemukan');
  }
  const [journal] = await attachAssetInfo([data.toJSON()]);
  const voidability = await getVoidability([journal], site, performedBy);
  return { ...journal, ...voidability.get(String(journal.id)) };
};

/**
 * Turn list filters into a mongo filter, resolving the account and search lookups against the detail lines.
 * Shared by the paginated list and the export so both always match the same journals.
 * @param {String} site
 * @param {Object} filters - startDate, endDate, status, transactionType, source, modules, tags, search, accounts;
 *   `searchAccounts: true` also matches `search` against the number and name of the accounts of the lines
 */
const resolveJournalFilter = async (site, filters = {}) => {
  const { accounts, search, searchAccounts, ...rest } = filters;
  let detailIds;
  let searchDetailIds;

  if (accounts && accounts.length) {
    // a head account is never posted to, so searching it means searching all of its sub accounts (every level)
    const siteAccounts = await Account.find({ site }, { subAccount: 1 }, { autopopulate: false }).lean();
    const { childrenOf } = buildAccountTree(siteAccounts);
    const known = new Set(siteAccounts.map((a) => String(a._id)));
    const accountIds = [
      ...new Set(
        accounts
          .map(String)
          .filter((id) => known.has(id))
          .flatMap((id) => [id, ...getDescendantIds(id, childrenOf)])
      ),
    ];
    detailIds = await JournalTransactionDetail.find(
      { site, deleted: false, account: { $in: accountIds } },
      { _id: 1 },
      { autopopulate: false }
    ).distinct('_id');
  }

  if (search) {
    const keyword = { $regex: escapeRegex(String(search).trim()), $options: 'i' };
    const byAccount = searchAccounts
      ? await Account.find({ site, $or: [{ name: keyword }, { accountNumber: keyword }] }, { _id: 1 }, { autopopulate: false }).distinct('_id')
      : [];
    searchDetailIds = await JournalTransactionDetail.find(
      { site, deleted: false, $or: [{ description: keyword }, ...(byAccount.length ? [{ account: { $in: byAccount } }] : [])] },
      { _id: 1 },
      { autopopulate: false }
    ).distinct('_id');
  }

  return buildJournalListFilter({ site, ...rest, search, detailIds, searchDetailIds });
};

/**
 * Attach detail lines (account number/name, debit, credit) and totals to plain journals.
 * @param {Array<Object>} journals - plain journals whose transactionDetail is a list of detail ids
 */
const attachJournalDetails = async (journals) => {
  const pageDetailIds = journals.flatMap((j) => j.transactionDetail || []);
  const detailDocs = await JournalTransactionDetail.find(
    { _id: { $in: pageDetailIds }, deleted: false },
    {},
    { autopopulate: false }
  )
    .populate({ path: 'account', select: 'accountNumber name', options: { autopopulate: false } })
    .lean();
  const detailById = new Map(
    detailDocs.map((d) => [
      String(d._id),
      {
        id: String(d._id),
        account: d.account ? { id: String(d.account._id), accountNumber: d.account.accountNumber, name: d.account.name } : null,
        description: d.description,
        debit: d.debit || 0,
        credit: d.credit || 0,
      },
    ])
  );

  return (await attachAssetInfo(journals)).map((journal) => {
    const details = (journal.transactionDetail || []).map((id) => detailById.get(String(id))).filter(Boolean);
    return {
      ...journal,
      sourceLabel: getSourceLabel(journal.sourceType),
      transactionDetail: details,
      totalDebit: _.sumBy(details, 'debit') || 0,
      totalCredit: _.sumBy(details, 'credit') || 0,
    };
  });
};

/**
 * List journals of all accounts with pagination and filters.
 * Each row carries its detail lines (account number/name, debit, credit), the totals and void info.
 * @param {Object} params
 * @param {String} params.site
 * @param {Object} [params.filters] - startDate, endDate, status, transactionType, source, tags, search, accounts
 * @param {Object} [params.options] - sortBy, limit, page
 * @param {String} [performedBy] - requester, API_ACTOR when called through an API token
 * @returns {Promise<{results: Array, page: number, limit: number, totalPages: number, totalResults: number}>}
 */
module.exports.getJournalTransactions = async ({ site, filters = {}, options = {} }, performedBy = null) => {
  const filter = await resolveJournalFilter(site, filters);
  const paginated = await JournalTransaction.paginate(filter, {
    ...options,
    sortBy: options.sortBy || 'transactionDate:desc,transactionNumber:desc',
    autopopulate: false,
  });

  const journals = (paginated.results || []).map((doc) => doc.toJSON());
  const rows = await attachJournalDetails(journals);

  const voidability = await getVoidability(rows, site, performedBy);
  paginated.results = rows.map((journal) => ({ ...journal, ...voidability.get(String(journal.id)) }));
  return paginated;
};

// Hard cap so an export cannot load an unbounded number of journals into memory
const EXPORT_MAX_JOURNALS = 20000;
// A PDF is rendered by Chromium from one HTML table; a very large table makes the render fail (CSV and Excel are fine)
const EXPORT_MAX_JOURNALS_PDF = 2000;

/**
 * All journals matching the same filters as getJournalTransactions, without pagination (for export).
 * Skips the voidability lookups since exports do not need them.
 * @param {Object} params
 * @param {String} params.site
 * @param {Object} [params.filters]
 * @param {String} [params.sortBy] - e.g. 'transactionDate:asc'
 * @param {Number} [params.maxJournals] - cap of this export, default EXPORT_MAX_JOURNALS
 * @param {String} [params.format] - named in the message when the cap is exceeded, e.g. 'PDF'
 * @returns {Promise<Array>}
 */
module.exports.getAllJournalTransactions = async ({ site, filters = {}, sortBy, maxJournals = EXPORT_MAX_JOURNALS, format }) => {
  const filter = await resolveJournalFilter(site, filters);
  const total = await JournalTransaction.countDocuments({ ...filter, deleted: false });
  if (total > maxJournals) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Jumlah jurnal (${total}) melebihi batas export${format ? ` ${format}` : ''} ${maxJournals}. Persempit filter, mis. rentang tanggal${
        format === 'PDF' ? ', atau gunakan export Excel/CSV' : ''
      }.`
    );
  }

  // 'field:dir' keys joined by commas; transactionNumber breaks ties in the direction of the first key
  const sort = {};
  (sortBy || 'transactionDate:desc').split(',').forEach((key) => {
    const [field, direction] = key.trim().split(':');
    sort[field] = direction === 'asc' ? 1 : -1;
  });
  if (!sort.transactionNumber) sort.transactionNumber = Object.values(sort)[0];
  const docs = await JournalTransaction.find({ ...filter, deleted: false }, {}, { autopopulate: false }).sort(sort);
  return attachJournalDetails(docs.map((doc) => doc.toJSON()));
};

module.exports.resolveJournalFilter = resolveJournalFilter;
module.exports.attachJournalDetails = attachJournalDetails;
module.exports.EXPORT_MAX_JOURNALS = EXPORT_MAX_JOURNALS;
module.exports.EXPORT_MAX_JOURNALS_PDF = EXPORT_MAX_JOURNALS_PDF;

module.exports.getJournalTransactionByAccount = async (filter, options = {}, performedBy = null) => {
  const { transactionDetail, ...transactionFilterBase } = filter;
  const accountId = transactionDetail.account;

  const account = await Account.findOne({ _id: accountId, site: filter.site });

  const transactionDateRange = options.transactionDate
    ? {
      $gte: moment(options.transactionDate).startOf('day').toDate(),
      $lte: moment(options.transactionDate).endOf('day').toDate(),
    }
    : null;

  const detailFilter = {
    ...transactionDetail,
    site: filter.site,
    deleted: false,
    ...(transactionDateRange ? { transactionDate: transactionDateRange } : {}),
  };

  const detailDocs = await JournalTransactionDetail.find(detailFilter, {}, { autopopulate: false })
  // .populate({
  //   path: 'account',
  //   match: { _id: accountId },
  //   deleted: false,
  //   options: { autopopulate: false },
  // });

  // running balance over every posting of the account (like the general ledger), not only this page or day
  const allPostings = await JournalTransactionDetail.find(
    { account: accountId, site: filter.site, deleted: false },
    { debit: 1, credit: 1, transactionDate: 1, createdAt: 1 },
    { autopopulate: false }
  ).lean();
  const runningById = computeRunningBalances(allPostings, account);

  const detailById = detailDocs.reduce((accumulator, detailDoc) => {
    const detail = detailDoc.toJSON();
    accumulator[detail.id] = detail;
    return accumulator;
  }, {});

  const journalFilter = {
    ...transactionFilterBase,
    transactionDetail: { $in: Object.keys(detailById) },
    deleted: false,
    ...(transactionDateRange ? { transactionDate: transactionDateRange } : {}),
  };

  const paginateOptions = {
    ...options,
    // newest first by date, the order the running balance is computed in
    sortBy: options.sortBy || 'transactionDate:desc,createdAt:desc',
    autopopulate: false,
  };

  const paginatedJournal = await JournalTransaction.paginate(journalFilter, paginateOptions);
  paginatedJournal.results = (paginatedJournal.results || []).map((journalDoc) => {
    const journal = journalDoc.toJSON();

    const transactionDetails = (journal.transactionDetail || [])
      .map((detailId) => detailById[detailId])
      .filter((detailId) => Boolean(detailId))
      .map((detail) => ({ ...detail, balance: balanceAfterJournal([detail.id], runningById) }));

    const credit = _.sumBy(transactionDetails, 'credit') || 0;
    const debit = _.sumBy(transactionDetails, 'debit') || 0;
    const balance = balanceAfterJournal(
      transactionDetails.map((detail) => detail.id),
      runningById
    );

    return {
      ...journal,
      transactionDetail: transactionDetails,
      credit,
      debit,
      balance,
    };
  });

  const voidability = await getVoidability(paginatedJournal.results, filter.site, performedBy);
  paginatedJournal.results = paginatedJournal.results.map((journal) => ({
    ...journal,
    ...voidability.get(String(journal.id)),
  }));

  return paginatedJournal;
};

// same collation as the unique index, so "qa-jrnl-001" and "QA-JRNL-001" count as one number
const REFERENCE_NUMBER_COLLATION = { locale: 'en', strength: 2 };

/**
 * Throw when the custom transaction number is already used by another journal of the site
 * @param {String|null} referenceNumber normalized number
 * @param {String} site
 * @param {ClientSession} [session]
 */
const assertReferenceNumberAvailable = async (referenceNumber, site, session = null) => {
  if (!referenceNumber) return;
  const existing = await JournalTransaction.findOne({ site, referenceNumber, deleted: false }, { _id: 1 }, { autopopulate: false })
    .collation(REFERENCE_NUMBER_COLLATION)
    .session(session)
    .lean();
  if (existing) {
    throw new ApiError(httpStatus.BAD_REQUEST, `${JOURNAL_RULE_MESSAGES.referenceNumberTaken}: ${referenceNumber}`);
  }
};

module.exports.generateTransactionNumber = async (site, session = null) => {
  try {
    const lastTransaction = await JournalTransaction.findOne({ site }).sort({ transactionNumber: -1 }).session(session);
    const lastNumber = lastTransaction ? parseInt(lastTransaction.transactionNumber, 10) : 0;
    return lastNumber + 1;
  } catch (error) {
    logger.error('Error calculating next transaction number:', error);
    throw error;
  }
};

/**
 * Make sure every tag id exists on the site, returns the de-duplicated ids
 * @param {Array<String>} tags
 * @param {String} site
 * @returns {Promise<Array<String>>}
 */
const resolveTags = async (tags, site) => {
  const ids = [...new Set((tags || []).map(String))];
  if (ids.length === 0) return [];
  const count = await Tag.countDocuments({ _id: { $in: ids }, site, deleted: false });
  if (count !== ids.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Satu atau lebih tag tidak ditemukan');
  }
  return ids;
};

/**
 * Create journal transaction
 * @param {Object} data
 * @param {Array<Object>} data.transactionDetail
 * @param {Array<Object>} data.attachments
 * @param {Array<String>} [data.tags]
 * @param {String} data.site
 * @param {String} data.transactionNumber
 * @param {String} data.transactionDate
 * @param {String} data.description
 * @param {Boolean} data.isOpeningBalance
 * @param {Object} session
 * @param {String} [performedBy]
 * @param {Object} [options]
 * @param {Boolean} [options.allowHeadForReversal] set only when voiding a journal that still sits on a head account
 * @returns {Promise<JournalTransaction>}
 */
module.exports.createJournalTransaction = async (data, session = null, performedBy = null, options = {}) => {
  let attachments = [];
  if (data.attachments && data.attachments.length > 0) {
    if (mongoose.Types.ObjectId.isValid(data.attachments[0]) || typeof data.attachments[0] === 'string' || data.attachments[0]._id) {
      attachments = data.attachments.map((a) => (a._id ? a : { _id: a }));
    } else {
      attachments = await MediasModule.service.uploadFiles(data.attachments, data.site);
    }
  }

  const tags = await resolveTags(data.tags, data.site);
  const referenceNumber = normalizeReferenceNumber(data.referenceNumber);
  await assertReferenceNumberAvailable(referenceNumber, data.site, session);

  if (data.transactionNumber) {
    const journalTransaction = await JournalTransaction.findOne({
      site: data.site,
      transactionNumber: data.transactionNumber,
      deleted: false,
    }).session(session);

    if (journalTransaction) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Nomor transaksi sudah digunakan');
    }
  }

  if (data.transactionDetail.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Transaction detail tidak boleh kosong');
  }
  await assertNoPettyCashAccount(data, session);
  // head accounts only group their sub accounts; a reversal may still touch an old posting on one
  await assertPostableAccounts(
    data.transactionDetail.map((d) => d.account),
    { session, allowHeadForReversal: Boolean(options.allowHeadForReversal) }
  );

  // get sum of debit and credit for each account, then make sure the transaction is balanced (total debit = total credit)
  const totalDebit = data.transactionDetail.reduce((sum, item) => sum + (item.debit || 0), 0);
  const totalCredit = data.transactionDetail.reduce((sum, item) => sum + (item.credit || 0), 0);
  // compared in cents: summing amounts with decimals leaves float noise (0.1 + 0.2 !== 0.3)
  if (Math.round(totalDebit * 100) !== Math.round(totalCredit * 100)) {
    logger.info(`Total debit: ${totalDebit}, Total credit: ${totalCredit}`);
    throw new ApiError(httpStatus.BAD_REQUEST, 'Transaction is not balanced. Total debit must be equal to total credit');
  }

  await AccountModule.service.journalUpdateAmountAccount(data.transactionDetail, session);
  const transactionDetails = await createJournalTransactionDetail(
    data.transactionDetail.map((e) => ({
      ...e,
      transactionDate: moment(data.transactionDate).format('YYYY-MM-DD'),
      isOpeningBalance: data.isOpeningBalance || false,
    })),
    data.site,
    session
  );

  const transactionNumber = data.transactionNumber || (await this.generateTransactionNumber(data.site, session));
  const transactionData = {
    ...data,
    transactionNumber,
    referenceNumber,
    transactionDate: moment(data.transactionDate).format('YYYY-MM-DD'),
    transactionDetail: transactionDetails.map((e) => e._id),
    attachments: attachments.map((e) => e._id),
    tags,
  };
  const created = await JournalTransaction.create([transactionData], { session }).then((res) => res[0]);

  // Write audit log (fire-and-forget — does not affect the main transaction)
  auditLogService.writeAuditLog({
    action: 'CREATE',
    journal: created._id,
    site: data.site,
    performedBy,
    snapshot: {
      transactionNumber: created.transactionNumber,
      referenceNumber: created.referenceNumber,
      transactionDate: created.transactionDate,
    },
  });

  return created;
};

/**
 * Void a journal by posting a reversal journal.
 * @param {String} journalId
 * @param {String} [performedBy]
 * @param {Object} [options]
 * @param {ClientSession} [options.session] - run inside the caller's transaction
 * @param {Boolean} [options.bypassSourceBlock] - set only by the module that owns the journal (purchase),
 *   which voids it together with its own document; the journal menu never sets it
 */
module.exports.voidJournalTransaction = async (journalId, performedBy = null, options = {}) => {
  const { session = null, bypassSourceBlock = false, reversalDate = null } = options;
  try {
    const journal = await JournalTransaction.findOne({ _id: journalId }).session(session);
    if (!journal) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Journal transaksi tidak ditemukan');
    }
    if (journal.status === 'VOID') {
      throw new ApiError(httpStatus.BAD_REQUEST, VOID_BLOCK_REASON.ALREADY_VOID);
    }
    if (isPettyCashJournal(journal)) {
      throw new ApiError(httpStatus.BAD_REQUEST, VOID_BLOCK_REASON.PETTY_CASH);
    }
    if (isStockOpnameJournal(journal) && !bypassSourceBlock) {
      throw new ApiError(httpStatus.BAD_REQUEST, VOID_BLOCK_REASON.STOCK_OPNAME);
    }
    if (isPurchaseJournal(journal) && !bypassSourceBlock) {
      throw new ApiError(httpStatus.BAD_REQUEST, VOID_BLOCK_REASON.PURCHASE);
    }
    if (isExpenseJournal(journal) && !bypassSourceBlock) {
      throw new ApiError(httpStatus.BAD_REQUEST, VOID_BLOCK_REASON.EXPENSE);
    }
    if (isSaleReturnSource(journal.sourceType) && !bypassSourceBlock) {
      throw new ApiError(httpStatus.BAD_REQUEST, VOID_BLOCK_REASON.SALE_RETURN);
    }
    if (isSaleInvoiceSource(journal.sourceType) && !bypassSourceBlock) {
      throw new ApiError(httpStatus.BAD_REQUEST, VOID_BLOCK_REASON.SALE);
    }
    if (isSalePaymentSource(journal.sourceType) && !bypassSourceBlock) {
      throw new ApiError(httpStatus.BAD_REQUEST, VOID_BLOCK_REASON.SALE_PAYMENT);
    }

    // Validasi pencegahan void untuk jurnal yang dibuat otomatis oleh API
    const createLog = await JournalAuditLog.findOne({
      journal: journalId,
      action: 'CREATE',
      performedBy: API_ACTOR
    }).session(session);
    if (createLog && performedBy !== API_ACTOR) {
      throw new ApiError(httpStatus.BAD_REQUEST, VOID_BLOCK_REASON.API_CREATED);
    }

    const snapshot = { transactionNumber: journal.transactionNumber, transactionDate: journal.transactionDate, site: journal.site };
    const jouralDetails = await JournalTransactionDetail.find({ _id: { $in: journal.transactionDetail } }).session(session);

    // Pengecekan Rekonsiliasi Bank
    const isReconciled = jouralDetails.some((jd) => jd.isReconciled === true);
    if (isReconciled) {
      throw new ApiError(httpStatus.BAD_REQUEST, VOID_BLOCK_REASON.RECONCILED);
    }

    // Buat data untuk jurnal pembalik
    // debit/kredit ditukar; tipe baris ikut (mis. CLOSING) supaya laporan menghitung atau mengecualikan keduanya bersama
    const reversalDetails = buildReversalDetails(jouralDetails, journal.transactionNumber);

    const reversalData = {
      // a reversal is dated like the journal, unless the caller dates it (a posted opname undone after its period closed)
      transactionDate: reversalDate || journal.transactionDate,
      transactionType: journal.transactionType,
      transactionDetail: reversalDetails,
      notes: `Pembalik jurnal #${journal.transactionNumber}`,
      site: journal.site._id || journal.site,
      isOpeningBalance: false,
    };

    // Buat Jurnal Pembalik
    const reversalJournal = await this.createJournalTransaction(reversalData, session, performedBy, { allowHeadForReversal: true });
    reversalJournal.status = 'REVERSAL';
    reversalJournal.reverses = journal._id;
    await reversalJournal.save({ session });

    // Update status jurnal asli menjadi VOID
    journal.status = 'VOID';
    journal.reversedBy = reversalJournal._id;
    await journal.save({ session });

    // Write audit log (fire-and-forget)
    auditLogService.writeAuditLog({
      action: 'VOID',
      journal: journalId,
      site: snapshot.site,
      performedBy,
      snapshot,
    });

    return journal;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(httpStatus.BAD_REQUEST, err.message || err);
  }
};

module.exports.importJournalTransaction = async (file, site) => {
  try {
    const result = await new Promise((resolve, reject) => {
      const csvData = [];
      csv.parse(
        readFile(file.path),
        {
          columns: true,
          trim: true,
        },
        async (err, data) => {
          if (err) {
            reject(err);
          } else {
            if (data.length > 0) {
              try {
                const datas = _.map(data, _.values);
                const valid = await validateCsv({ datas }, importJournal);
                if (valid) {
                  const accountNumbers = _.chain(valid.datas)
                    .map((e) => e[2])
                    .uniq()
                    .value();
                  const accounts = _.keyBy(
                    await Account.find({ accountNumber: { $in: accountNumbers }, site }),
                    'accountNumber'
                  );
                  const map = (e, i, a) => {
                    const errors = [];
                    const mapData = {
                      transactionNumber: parseInt(e[0], 10),
                      transactionDate: moment(e[1], 'DD/MM/YYYY').format('YYYY-MM-DD'),
                      accountNumber: e[2],
                      description: e[3],
                      debit: parseInt(e[4], 10) || 0,
                      credit: parseInt(e[5], 10) || 0,
                      notes: e[6],
                    };
                    let countTransaction = 0;
                    let totalTransaction = 0;
                    const groupAccounts = [];
                    _.chain(a)
                      .groupBy((f) => `${f[0]}_${f[1]}`)
                      .get(`${e[0]}_${e[1]}`)
                      .forEach((g) => {
                        countTransaction += 1;
                        totalTransaction += parseInt(g[4], 10) || 0;
                        totalTransaction -= parseInt(g[5], 10) || 0;
                        groupAccounts.push({ account: g[2] });
                      })
                      .value();

                    if (countTransaction < 2 || !isTransactionDateAllowed(mapData.transactionDate)) {
                      errors.push('transactionNumber');
                      errors.push('transactionDate');
                    }
                    // all lines on one account change nothing
                    if (!hasDistinctAccounts(groupAccounts)) {
                      errors.push('accountNumber');
                    }
                    // a head account only groups its sub accounts, it cannot be posted to
                    if (!accounts[mapData.accountNumber] || (isPostableEnforced() && isHeadAccount(accounts[mapData.accountNumber]))) {
                      errors.push('accountNumber');
                    }
                    if (getLineError(mapData) || totalTransaction !== 0) {
                      errors.push('debit');
                      errors.push('credit');
                    }
                    // if
                    return _.merge(mapData, { errors });
                  };
                  const output = valid.datas.map(map);

                  csvData.push(...output);
                }
              } catch (error) {
                reject(new Error(error));
              }
            }
            resolve(csvData);
          }
        }
      );
    });
    removeFile(file.path);
    if (!csvHasError(result)) {
      const accountNumbers = _.chain(result)
        .map((e) => e.accountNumber)
        .uniq()
        .value();
      const accounts = _.keyBy(await Account.find({ accountNumber: { $in: accountNumbers }, site }), 'accountNumber');

      const grouped = _.chain(result)
        .groupBy((item) => `${item.transactionNumber}_${item.transactionDate}`)
        .map((value) => {
          return this.createJournalTransaction({
            transactionNumber: value[0].transactionNumber,
            transactionDate: value[0].transactionDate,
            transactionDetail: _.map(value, (e) => {
              return {
                account: accounts[e.accountNumber].id,
                accountNumber: e.accountNumber,
                description: e.description,
                debit: e.debit,
                credit: e.credit,
              };
            }),
            notes: value[0].notes,
            site,
          });
        })
        .value();
      const exec = await Promise.all(grouped);

      // Write audit log for each imported journal (fire-and-forget)
      exec.forEach((j) => {
        auditLogService.writeAuditLog({
          action: 'IMPORT',
          journal: j._id,
          site,
          snapshot: { transactionNumber: j.transactionNumber, transactionDate: j.transactionDate },
        });
      });

      return exec;
    }
    return result;
  } catch (err) {
    removeFile(file.path);
    throw new ApiError(httpStatus.BAD_REQUEST, err);
  }
};

module.exports.findJournalTransactionById = async (id) => {
  const journalF = await JournalTransaction.findOne({ _id: id });

  return journalF;
};

module.exports.getJournalTransactionByAccountReconcile = async (filter, options) => {
  const { transactionDetail, startDate, endDate, expenditure, query, ...others } = filter;
  const filterDetail = {
    account: transactionDetail.account,
    debit: { $gte: 0 },
  };
  if (startDate && endDate) {
    filterDetail.transactionDate = {
      $gte: moment(startDate).startOf('day').toDate(),
      $lte: moment(endDate).endOf('day').toDate(),
    };
  }
  if (expenditure) {
    filterDetail.credit = { $gte: 0 };
  }
  const account = await Account.findOne({ _id: transactionDetail.account, site: filter.site });

  const dataDetail = ld
    .chain(await JournalTransactionDetail.find(filterDetail))
    .map((e) => e.toJSON())
    .keyBy('id')
    .value();
  const filterTransaction = {
    ...others,
    transactionDetail: { $in: ld.keys(dataDetail) },
    deleted: false,
    $or: [{ status: 'ACTIVE' }, { status: { $exists: false } }],
  };
  if (startDate && endDate) {
    filterTransaction.transactionDate = {
      $gte: moment(startDate).startOf('day').toDate(),
      $lte: moment(endDate).endOf('day').toDate(),
    };
  }
  const data = await JournalTransaction.paginate(filterTransaction, { ...options, autopopulate: false });
  data.results = ld
    .chain(data.results)
    .map((e) => {
      const obj = e.toJSON();
      obj.transactionDetail = ld
        .chain(obj.transactionDetail)
        .filter((f) => dataDetail[`${f}`])
        .map((f) => dataDetail[`${f}`])
        .value();
      obj.credit = ld.chain(obj.transactionDetail).map('credit').sum().value() || 0;
      obj.debit = ld.chain(obj.transactionDetail).map('debit').sum().value() || 0;
      obj.balance = obj.transactionDetail.length > 0 && obj.transactionDetail[0].balance ? obj.transactionDetail[0].balance : 0;
      
      return obj;
    })
    .value();

  return data;
};

/**
 * Create a pending change for an external journal entry request
 * @param {Object} data
 * @returns {Promise<PendingChange>}
 */
module.exports.createExternalJournalTransaction = async (data) => {
  if (!data.site) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Site ID is required');
  }

  if (!data.transactionDate) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal transaksi (transactionDate) wajib diisi');
  }

  if (!data.transactionDetail || data.transactionDetail.length < 2) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Transaction detail minimal 2 baris transaksi');
  }

  // Validate debit and credit balance
  const totalDebit = data.transactionDetail.reduce((sum, item) => sum + (Number(item.debit) || 0), 0);
  const totalCredit = data.transactionDetail.reduce((sum, item) => sum + (Number(item.credit) || 0), 0);
  if (totalDebit <= 0 || totalCredit <= 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Total debit dan kredit harus lebih dari 0');
  }
  if (Math.abs(totalDebit - totalCredit) > 0.0001) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Transaction is not balanced. Total debit must be equal to total credit');
  }

  // Validate account existence for the site
  const accountIds = data.transactionDetail.map((td) => td.account);
  const existingAccounts = await Account.find({
    _id: { $in: accountIds },
    site: data.site,
    deleted: false,
  });
  const uniqueAccountIds = new Set(accountIds.map((id) => id.toString()));
  if (existingAccounts.length !== uniqueAccountIds.size) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Satu atau lebih akun tidak ditemukan atau tidak aktif');
  }
  await assertPostableAccounts(accountIds);

  const referenceNumber = normalizeReferenceNumber(data.referenceNumber);
  await assertReferenceNumberAvailable(referenceNumber, data.site);

  // Check transactionNumber uniqueness if provided
  if (data.transactionNumber) {
    const existing = await JournalTransaction.findOne({
      site: data.site,
      transactionNumber: data.transactionNumber,
      deleted: false,
    });
    if (existing) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Nomor transaksi sudah digunakan');
    }
  }

  // eslint-disable-next-line global-require
  const pendingChangeService = require('../pendingChange/pendingChange.service');
  // eslint-disable-next-line global-require
  const { PENDING_CHANGE_TYPE } = require('../pendingChange/pendingChange.constant');
  // eslint-disable-next-line global-require
  const { PendingChange } = require('../pendingChange/pendingChange.model');

  // idempotent retry: the same externalId returns the request already submitted instead of a duplicate journal
  if (data.externalId) {
    const existingPendingChange = await PendingChange.findOne({
      site: data.site,
      type: PENDING_CHANGE_TYPE.JOURNAL,
      'payload.externalId': data.externalId,
    });
    if (existingPendingChange) {
      return existingPendingChange;
    }
  }

  const tags = await resolveTags(data.tags, data.site);

  // Upload attachments if provided
  let attachmentIds = [];
  if (data.attachments && data.attachments.length > 0) {
    const uploaded = await MediasModule.service.uploadFiles(data.attachments, data.site);
    attachmentIds = uploaded.map((a) => a._id);
  }

  const payload = {
    transactionNumber: data.transactionNumber,
    referenceNumber,
    transactionDate: moment(data.transactionDate).format('YYYY-MM-DD'),
    transactionDetail: data.transactionDetail,
    notes: data.notes,
    externalId: data.externalId,
    attachments: attachmentIds,
    tags,
  };

  const pendingChange = await pendingChangeService.createPendingChange({
    site: data.site,
    type: PENDING_CHANGE_TYPE.JOURNAL,
    referenceModel: 'JournalTransaction',
    referenceId: null,
    notes: data.notes || 'External Journal Entry',
    payload,
  });

  logger.info(`External journal entry requested as pending change ${pendingChange._id} for site ${data.site}`);
  return pendingChange;
};
