const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { roundMoney } = require('../../utils/money');
const { User } = require('../../models/user.model');
const { Account } = require('../account/account.model');
const { computeBalance, getNormalBalance } = require('../account/account.hierarchy');
const { assertPostableAccounts, isHeadAccount } = require('../account/account.hierarchy');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const settingService = require('../setting/setting.service');
const reportTags = require('../../utils/reportTags');
const { Budget } = require('./budget.model');
const { isUnrestricted } = require('../../utils/permissionRights');
const { PL_CATEGORIES, toUnits, buildRows } = require('./budget.calc');
const { normalizeBudget, normalizeStatus, toView, withCurrentApproverNames } = require('./budget.view');
const approvalService = require('../approval/approval.service');
const { submitForApproval, recordApproval, recordRejection, approvalView } = require('../approval/approval.engine');
const { eligibleAccounts, sectionName, RARELY_BUDGETED } = require('./budget.importRules');

const siteObjectId = (site) => new mongoose.Types.ObjectId(site);
const approvalOptions = (actor) => ({ segregation: !isUnrestricted(actor) });
const activityActorIds = (doc) =>
  [
    doc.createdBy,
    doc.updatedBy,
    doc.submittedBy,
    doc.rejectedBy,
    ...(doc.approvals || []).map((approval) => approval.by),
    ...(doc.activity || []).map((event) => event.actor),
    ...(doc.history || []).map((entry) => entry.changedBy),
  ].filter(Boolean);

const actorNamesFor = async (site, doc) => {
  const ids = [...new Set(activityActorIds(doc).map(String))];
  if (!ids.length) return new Map();
  const users = await User.find({ site: siteObjectId(site), _id: { $in: ids } })
    .setOptions({ autopopulate: false })
    .select('name')
    .lean();
  return new Map(users.map((user) => [String(user._id), user.name || '']));
};
const effectiveLines = (doc) => {
  if (doc.approvedVersion && doc.approvedVersion.revision) return doc.approvedVersion.lines;
  return normalizeStatus(doc.status) === 'APPROVED' ? doc.lines : [];
};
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

/** Validate draft/template account inputs with the same posting and money rules before any write. */
const validateLines = async (site, lines, precision) => {
  const keys = new Set();
  const accountTotals = new Map();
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
    const total = (accountTotals.get(line.account) || 0) + amountUnits;
    if (!Number.isSafeInteger(total))
      throw new ApiError(httpStatus.BAD_REQUEST, 'Jumlah anggaran setahun melampaui batas presisi yang didukung');
    accountTotals.set(line.account, total);
    return { account: line.account, month: line.month, amountUnits };
  });
  return normalized;
};
module.exports.validateLines = validateLines;

/** Active, postable profit and loss accounts available for this site's budget. */
module.exports.accounts = async (site) => {
  const precision = await settingService.getDecimalPrecision(site);
  const docs = await Account.find({ site, deleted: false, isArchived: false })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID isDebit', options: { autopopulate: false } })
    .select('name accountNumber category level subAccount isContra')
    .sort({ accountNumber: 1 })
    .lean();
  const accounts = eligibleAccounts(docs).map((doc) => ({
    id: String(doc._id),
    name: doc.name,
    accountNumber: doc.accountNumber,
    categoryID: doc.category.categoryID,
    normalBalance: getNormalBalance(doc),
    isHead: false,
    isPostable: true,
    section: sectionName(doc),
    rarelyBudgeted: RARELY_BUDGETED.has(doc.accountNumber),
  }));
  return { accounts, precision };
};

/** List annual budgets belonging to the authenticated site. */
module.exports.list = async (site, year) => {
  const docs = await Budget.find({ site, deleted: false, ...(year ? { year } : {}) })
    .setOptions({ autopopulate: false })
    .select('year name status revision createdAt updatedAt')
    .sort({ year: -1 })
    .lean();
  return docs.map((doc) => ({
    id: String(doc._id),
    year: doc.year,
    name: doc.name,
    status: normalizeStatus(doc.status),
    revision: doc.revision || 1,
    updatedAt: doc.updatedAt,
  }));
};

/** Read one budget and compare it with posted journal lines for the same months. */
module.exports.get = async (site, year, actor, tagOptions = {}) => {
  const stored = await Budget.findOne({ site, year, deleted: false }).setOptions({ autopopulate: false }).lean();
  if (!stored) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  const doc = normalizeBudget(stored);
  const precision = await settingService.getDecimalPrecision(site);
  const tagFilter = await reportTags.resolve(site, tagOptions.tagIds, tagOptions.untagged);
  const reportLines = effectiveLines(doc);
  const accountDocs = reportLines.length
    ? await Account.find({ site, deleted: false })
        .setOptions({ autopopulate: false })
        .populate({ path: 'category', select: 'categoryID isDebit', options: { autopopulate: false } })
        .lean()
    : [];
  const accounts = new Map(
    accountDocs
      .filter((account) => !isHeadAccount(account) && account.category && PL_CATEGORIES.has(account.category.categoryID))
      .map((account) => [String(account._id), account])
  );
  const ids = [...accounts.keys()];
  const totals = ids.length
    ? await JournalTransactionDetail.aggregate([
        { $match: { ...postingMatch(site, year, ids), ...tagFilter.match } },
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
  const planned = new Set(reportLines.map((line) => `${line.account}:${line.month}`));
  const unplanned = totals
    .filter((row) => !planned.has(`${row._id.account}:${row._id.month}`))
    .map((row) => ({ account: row._id.account, month: row._id.month, amountUnits: 0, unplanned: true }));
  const rows = buildRows(
    [...reportLines, ...unplanned].filter((line) => accounts.has(String(line.account))),
    accounts,
    byAccountMonth,
    precision,
    roundMoney
  );
  const actorNames = await actorNamesFor(site, doc);
  const approval = approvalView(doc, actor, approvalOptions(actor));
  const openRoles = approval.pendingApprovers[0]?.roles.filter((role) => !role.approved).map((role) => role.id) || [];
  if (openRoles.length) {
    const holders = await User.find({
      site: siteObjectId(site),
      isActive: { $ne: false },
      accessRole: { $in: openRoles },
    })
      .setOptions({ autopopulate: false })
      .select('name accessRole')
      .lean();
    approval.pendingApprovers = withCurrentApproverNames(approval.pendingApprovers, holders);
  }
  return {
    ...toView(doc, { actorNames }),
    ...approval,
    canEdit: isUnrestricted(actor) || String(doc.createdBy) === String(actor.id || actor._id),
    precision,
    rows,
    tagLabels: tagFilter.labels,
    tagNote: tagFilter.selected ? 'Filter tag hanya berlaku untuk realisasi; anggaran tidak disusun per tag.' : null,
  };
};

/** Trace one budget actual to the exact journal detail rows used by the annual report. */
module.exports.evidence = async (site, year, accountId, month, tagOptions = {}) => {
  const stored = await Budget.findOne({ site, year, deleted: false }).setOptions({ autopopulate: false }).lean();
  if (!stored) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  const doc = normalizeBudget(stored);
  const approvedLines = effectiveLines(doc);
  const account = (await loadAccounts(site, [accountId], true)).get(accountId);
  if (!account) throw new ApiError(httpStatus.NOT_FOUND, 'Akun anggaran tidak ditemukan');
  if (!approvedLines.length || !account.category || !PL_CATEGORIES.has(account.category.categoryID))
    throw new ApiError(httpStatus.NOT_FOUND, 'Akun dan bulan tidak ada dalam anggaran');
  const precision = await settingService.getDecimalPrecision(site);
  const tagFilter = await reportTags.resolve(site, tagOptions.tagIds, tagOptions.untagged);
  const [result] = await JournalTransactionDetail.aggregate([
    { $match: { ...postingMatch(site, year, [accountId], month), ...tagFilter.match } },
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
    const doc = await Budget.create({
      site,
      year: input.year,
      name: input.name,
      note: input.note || '',
      lines,
      createdBy: user,
      updatedBy: user,
    });
    logger.info('Budget created', { budgetId: String(doc._id), site, year: input.year, user });
    return toView(doc);
  } catch (error) {
    if (error.code === 11000) throw new ApiError(httpStatus.CONFLICT, 'Anggaran untuk tahun ini sudah ada');
    throw error;
  }
};

/** Replace a budget with optimistic revision checking and retain its previous complete version. */
module.exports.update = async (site, actor, year, input) => {
  const user = actor.id || actor._id;
  const precision = await settingService.getDecimalPrecision(site);
  const lines = await validateLines(site, input.lines, precision);
  const stored = await Budget.findOne({ site, year, deleted: false }).setOptions({ autopopulate: false }).lean();
  if (!stored) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  const old = normalizeBudget(stored);
  if (!isUnrestricted(actor) && String(old.createdBy) !== String(user))
    throw new ApiError(httpStatus.FORBIDDEN, 'Hanya pengaju yang dapat mengubah anggaran');
  if (old.revision !== input.revision)
    throw new ApiError(httpStatus.CONFLICT, 'Anggaran sudah direvisi pengguna lain. Muat ulang sebelum menyimpan.');
  if (old.status === 'PENDING_APPROVAL') throw new ApiError(httpStatus.BAD_REQUEST, 'Anggaran sedang menunggu persetujuan');
  if (old.status === 'APPROVED' || !old.status) {
    if (!input.note || !input.note.trim()) throw new ApiError(httpStatus.BAD_REQUEST, 'Alasan revisi wajib diisi');
    const sameLines =
      JSON.stringify(old.lines.map((line) => [String(line.account), line.month, line.amountUnits]).sort()) ===
      JSON.stringify(lines.map((line) => [String(line.account), line.month, line.amountUnits]).sort());
    if (old.name === input.name && sameLines)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Revisi harus mengubah nama atau nilai anggaran');
  }
  const changedAt = new Date();
  const doc = await Budget.findOneAndUpdate(
    {
      _id: old._id,
      site,
      revision: stored.revision === undefined ? { $exists: false } : input.revision,
      status: stored.status === undefined ? { $exists: false } : stored.status,
      deleted: false,
    },
    {
      $set: {
        name: input.name,
        note: input.note || '',
        lines,
        status: 'DRAFT',
        updatedBy: user,
        revision: old.revision + 1,
        ...(old.status === 'APPROVED' || !old.status
          ? {
              approvedVersion: {
                name: old.name,
                note: old.note || '',
                lines: old.lines,
                revision: old.revision,
                approvedAt: old.updatedAt || old.createdAt,
              },
            }
          : {}),
      },
      $push: {
        history: {
          revision: old.revision,
          name: old.name,
          lines: old.lines,
          changedAt,
          changedBy: user,
          note: input.note,
          wasApproved: old.status === 'APPROVED' || !old.status,
        },
        activity: {
          type: 'REVISION',
          at: changedAt,
          actor: user,
          revision: old.revision + 1,
          note: input.note || '',
        },
      },
    },
    { new: true, runValidators: true, autopopulate: false }
  ).lean();
  if (!doc) throw new ApiError(httpStatus.CONFLICT, 'Anggaran sudah direvisi pengguna lain. Muat ulang sebelum menyimpan.');
  logger.info('Budget revised', { budgetId: String(doc._id), site, year, revision: doc.revision, user });
  return toView(doc, { actorNames: await actorNamesFor(site, normalizeBudget(doc)) });
};

/** Submit the current draft or corrected rejection to the configured approval sequence. */
module.exports.submit = async (site, user, year) => {
  const doc = await Budget.findOne({ site, year, deleted: false }).setOptions({ autopopulate: false });
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  if (!['DRAFT', 'REJECTED'].includes(doc.status))
    throw new ApiError(httpStatus.BAD_REQUEST, 'Hanya draf atau anggaran ditolak yang dapat diajukan');
  if (!isUnrestricted(user) && String(doc.createdBy) !== String(user.id || user._id))
    throw new ApiError(httpStatus.FORBIDDEN, 'Hanya pengaju yang dapat mengajukan anggaran');
  if (doc.status === 'REJECTED' && doc.rejectedRevision === doc.revision)
    throw new ApiError(httpStatus.BAD_REQUEST, 'Perbaiki draf sebelum mengajukan ulang');
  if (doc.approvedVersion && doc.approvedVersion.revision && !(doc.note || '').trim())
    throw new ApiError(httpStatus.BAD_REQUEST, 'Alasan revisi wajib diisi');
  if (!doc.lines.length || !doc.lines.some((line) => line.amountUnits > 0))
    throw new ApiError(httpStatus.BAD_REQUEST, 'Isi minimal satu akun dengan nominal positif');
  const plan = await approvalService.getPlanFor(site, 'BUDGET');
  submitForApproval(doc, plan);
  const submitter = user.id || user._id;
  // Legacy budgets may not have an owner. Attribute the new draft to its last recorded editor,
  // falling back to the authenticated submitter only when no editor was recorded either.
  if (!doc.createdBy) doc.createdBy = doc.updatedBy || submitter;
  doc.submittedBy = submitter;
  if (!Array.isArray(doc.activity)) doc.activity = [];
  doc.activity.push({
    type: 'SUBMITTED',
    at: doc.submittedAt,
    actor: doc.submittedBy,
    revision: doc.revision,
    note: doc.note || '',
  });
  doc.status = 'PENDING_APPROVAL';
  await doc.save();
  logger.info('Budget submitted', { budgetId: String(doc._id), site, year });
  return toView(doc);
};

/** Decide the current approval level. Only the final approval replaces the effective budget. */
module.exports.decide = async (site, actor, year, decision, note) => {
  const doc = await Budget.findOne({ site, year, deleted: false }).setOptions({ autopopulate: false });
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Anggaran tidak ditemukan');
  if (doc.status !== 'PENDING_APPROVAL') throw new ApiError(httpStatus.BAD_REQUEST, 'Anggaran tidak menunggu persetujuan');
  const options = approvalOptions(actor);
  if (!Array.isArray(doc.activity)) doc.activity = [];
  if (decision === 'approve') {
    const levelName = doc.approvalPlan?.[doc.approvalStage]?.name || '';
    const complete = recordApproval(doc, actor, note || '', options);
    const approval = doc.approvals[doc.approvals.length - 1];
    const roleName =
      doc.approvalPlan?.[approval.level]?.roles?.find((role) => String(role.role) === String(approval.role))?.name || '';
    doc.activity.push({
      type: 'APPROVED',
      at: approval.at,
      actor: approval.by,
      levelName,
      roleName,
      revision: doc.revision,
      note: note || '',
    });
    if (complete) {
      doc.status = 'APPROVED';
      doc.approvedVersion = {
        name: doc.name,
        note: doc.note,
        revision: doc.revision,
        lines: doc.lines,
        approvedAt: new Date(),
      };
    }
  } else {
    const levelName = doc.approvalPlan?.[doc.approvalStage]?.name || '';
    recordRejection(doc, actor, note, options);
    doc.activity.push({
      type: 'REJECTED',
      at: doc.rejectedAt,
      actor: doc.rejectedBy,
      levelName,
      revision: doc.revision,
      note,
    });
    doc.status = 'REJECTED';
    doc.rejectedRevision = doc.revision;
  }
  await doc.save();
  logger.info('Budget approval decided', { budgetId: String(doc._id), site, year, decision });
  return toView(doc);
};
