const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { roundMoney } = require('../../utils/money');
const { Account } = require('../account/account.model');
const { computeBalance, getNormalBalance } = require('../account/account.hierarchy');
const { assertPostableAccounts, isHeadAccount } = require('../account/account.hierarchy');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const settingService = require('../setting/setting.service');
const { Budget } = require('./budget.model');
const { PL_CATEGORIES, toUnits, buildRows } = require('./budget.calc');
const { normalizeBudget, toView } = require('./budget.view');

const siteObjectId = (site) => new mongoose.Types.ObjectId(site);
const postingMatch = (site, year, ids, month) => ({
  site: siteObjectId(site),
  deleted: false,
  account: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) },
  transactionDate: {
    $gte: new Date(Date.UTC(year, month ? month - 1 : 0, 1)),
    $lt: new Date(Date.UTC(year, month || 12, 1)),
  },
  transactionType: { $nin: ['CLOSING', 'OPENING_BALANCE'] },
  isOpeningBalance: { $ne: true },
});

const loadAccounts = async (site, ids, includeArchived = false) => {
  const docs = await Account.find({
    _id: { $in: ids },
    site,
    deleted: false,
    ...(includeArchived ? {} : { isArchived: false }),
  })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID isDebit', options: { autopopulate: false } })
    .lean();
  return new Map(docs.map((doc) => [String(doc._id), doc]));
};

const validateLines = async (site, lines, precision) => {
  const keys = new Set();
  const ids = [...new Set(lines.map((line) => line.account))];
  const accounts = await loadAccounts(site, ids);
  if (accounts.size !== ids.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun anggaran tidak tersedia untuk site ini');
  }
  await assertPostableAccounts(ids, { force: true });
  const normalized = lines.map((line) => {
    const account = accounts.get(line.account);
    if (!account || isHeadAccount(account) || !account.category || !PL_CATEGORIES.has(account.category.categoryID)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Anggaran hanya dapat memakai akun laba rugi aktif yang dapat diposting');
    }
    const key = `${line.account}:${line.month}`;
    if (keys.has(key)) throw new ApiError(httpStatus.BAD_REQUEST, 'Akun dan bulan yang sama tidak boleh diulang');
    keys.add(key);
    const amountUnits = toUnits(line.amount, precision);
    if (amountUnits === null)
      throw new ApiError(httpStatus.BAD_REQUEST, `Nominal anggaran harus memiliki paling banyak ${precision} desimal`);
    return { account: line.account, month: line.month, amountUnits };
  });
  return normalized;
};

/** Active, postable profit and loss accounts available for this site's budget. */
module.exports.accounts = async (site) => {
  const precision = await settingService.getDecimalPrecision(site);
  const docs = await Account.find({ site, deleted: false, isArchived: false })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID', options: { autopopulate: false } })
    .select('name accountNumber category level subAccount isContra')
    .sort({ accountNumber: 1 })
    .lean();
  const accounts = docs
    .filter((doc) => !isHeadAccount(doc) && doc.category && PL_CATEGORIES.has(doc.category.categoryID))
    .map((doc) => ({
      id: String(doc._id),
      name: doc.name,
      accountNumber: doc.accountNumber,
      categoryID: doc.category.categoryID,
    }));
  return { accounts, precision };
};

/** List annual budgets belonging to the authenticated site. */
module.exports.list = async (site, year) => {
  const docs = await Budget.find({ site, deleted: false, ...(year ? { year } : {}) })
    .setOptions({ autopopulate: false })
    .select('year name revision createdAt updatedAt')
    .sort({ year: -1 })
    .lean();
  return docs.map((doc) => ({
    id: String(doc._id),
    year: doc.year,
    name: doc.name,
    revision: doc.revision || 1,
    updatedAt: doc.updatedAt,
  }));
};

/** Read one budget and compare it with posted journal lines for the same months. */
module.exports.get = async (site, year) => {
  const stored = await Budget.findOne({ site, year, deleted: false }).setOptions({ autopopulate: false }).lean();
  if (!stored) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  const doc = normalizeBudget(stored);
  const precision = await settingService.getDecimalPrecision(site);
  const ids = [...new Set(doc.lines.map((line) => String(line.account)))];
  const accounts = await loadAccounts(site, ids, true);
  const totals = ids.length
    ? await JournalTransactionDetail.aggregate([
        { $match: postingMatch(site, year, ids) },
        {
          $group: {
            _id: { account: '$account', month: { $month: { date: '$transactionDate', timezone: 'UTC' } } },
            debit: { $sum: '$debit' },
            credit: { $sum: '$credit' },
          },
        },
      ])
    : [];
  const byAccountMonth = new Map(totals.map((row) => [`${row._id.account}:${row._id.month}`, row]));
  const rows = buildRows(
    doc.lines.filter((line) => accounts.has(String(line.account))),
    accounts,
    byAccountMonth,
    precision,
    roundMoney
  );
  return { ...toView(doc), precision, rows };
};

/** Trace one budget actual to the exact journal detail rows used by the annual report. */
module.exports.evidence = async (site, year, accountId, month) => {
  const stored = await Budget.findOne({ site, year, deleted: false }).setOptions({ autopopulate: false }).lean();
  if (!stored) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  const doc = normalizeBudget(stored);
  if (!doc.lines.some((line) => String(line.account) === accountId && line.month === month))
    throw new ApiError(httpStatus.NOT_FOUND, 'Akun dan bulan tidak ada dalam anggaran');
  const account = (await loadAccounts(site, [accountId], true)).get(accountId);
  if (!account) throw new ApiError(httpStatus.NOT_FOUND, 'Akun anggaran tidak ditemukan');
  const precision = await settingService.getDecimalPrecision(site);
  const [result] = await JournalTransactionDetail.aggregate([
    { $match: postingMatch(site, year, [accountId], month) },
    {
      $facet: {
        totals: [{ $group: { _id: null, debit: { $sum: '$debit' }, credit: { $sum: '$credit' }, count: { $sum: 1 } } }],
        entries: [
          { $sort: { transactionDate: 1, createdAt: 1, _id: 1 } },
          {
            $lookup: {
              from: 'journaltransactions',
              localField: '_id',
              foreignField: 'transactionDetail',
              as: 'journal',
              pipeline: [
                { $match: { site: siteObjectId(site), deleted: false } },
                { $project: { transactionNumber: 1, referenceNumber: 1, status: 1 } },
              ],
            },
          },
          { $set: { journal: { $first: '$journal' } } },
          {
            $project: {
              _id: 1,
              transactionDate: 1,
              description: 1,
              debit: 1,
              credit: 1,
              journalId: '$journal._id',
              transactionNumber: '$journal.transactionNumber',
              referenceNumber: '$journal.referenceNumber',
              journalStatus: '$journal.status',
            },
          },
        ],
      },
    },
  ]);
  const totals = result.totals[0] || { debit: 0, credit: 0, count: 0 };
  return {
    account: accountId,
    month,
    year,
    precision,
    normalBalance: getNormalBalance(account),
    debit: totals.debit,
    credit: totals.credit,
    actual: roundMoney(computeBalance(totals.debit, totals.credit, account), precision),
    count: totals.count,
    entries: result.entries.map((entry) => ({
      id: String(entry._id),
      transactionDate: entry.transactionDate,
      description: entry.description || '',
      debit: entry.debit || 0,
      credit: entry.credit || 0,
      journalId: entry.journalId ? String(entry.journalId) : null,
      transactionNumber: entry.transactionNumber || null,
      referenceNumber: entry.referenceNumber || null,
      journalStatus: entry.journalStatus || null,
    })),
  };
};

/** Create the only budget for a site and year; the unique index handles concurrent requests. */
module.exports.create = async (site, user, input) => {
  const precision = await settingService.getDecimalPrecision(site);
  const lines = await validateLines(site, input.lines, precision);
  try {
    const doc = await Budget.create({ site, year: input.year, name: input.name, lines, createdBy: user, updatedBy: user });
    logger.info('Budget created', { budgetId: String(doc._id), site, year: input.year, user });
    return toView(doc);
  } catch (error) {
    if (error.code === 11000) throw new ApiError(httpStatus.CONFLICT, 'Anggaran untuk tahun ini sudah ada');
    throw error;
  }
};

/** Replace a budget with optimistic revision checking and retain its previous complete version. */
module.exports.update = async (site, user, year, input) => {
  const precision = await settingService.getDecimalPrecision(site);
  const lines = await validateLines(site, input.lines, precision);
  const stored = await Budget.findOne({ site, year, deleted: false }).setOptions({ autopopulate: false }).lean();
  if (!stored) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  const old = normalizeBudget(stored);
  if (old.revision !== input.revision)
    throw new ApiError(httpStatus.CONFLICT, 'Anggaran sudah direvisi pengguna lain. Muat ulang sebelum menyimpan.');
  const doc = await Budget.findOneAndUpdate(
    { _id: old._id, site, revision: stored.revision === undefined ? { $exists: false } : input.revision, deleted: false },
    {
      $set: { name: input.name, lines, updatedBy: user, revision: old.revision + 1 },
      $push: {
        history: {
          revision: old.revision,
          name: old.name,
          lines: old.lines,
          changedAt: new Date(),
          changedBy: user,
          note: input.note,
        },
      },
    },
    { new: true, runValidators: true, autopopulate: false }
  ).lean();
  if (!doc) throw new ApiError(httpStatus.CONFLICT, 'Anggaran sudah direvisi pengguna lain. Muat ulang sebelum menyimpan.');
  logger.info('Budget revised', { budgetId: String(doc._id), site, year, revision: doc.revision, user });
  return toView(doc);
};
