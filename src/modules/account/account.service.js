/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const moment = require('moment');
const XLSX = require('xlsx');
const { pick } = require('lodash');
const { default: mongoose } = require('mongoose');
const mapSequential = require('../../utils/mapSequential');

const { Account } = require('./account.model');
const { canUserAccessAccount } = require('./account.access');
const { accountAccessError, accountLifecycleError } = require('./account.rules');
const {
  idOf,
  isHeadAccount,
  getNormalBalance,
  computeBalance,
  accountFlags,
  assertPostableAccounts,
  rollUpBalances,
  buildAccountTree,
  buildHeadOf,
  getAncestorIds,
  checkHeadPlacement,
  HEAD_PLACEMENT_ERROR,
  MAX_ACCOUNT_DEPTH,
  NORMAL_BALANCE,
} = require('./account.hierarchy');
const ApiError = require('../../utils/ApiError');
const { AccountDraft } = require('./accountDraft.model');
const { AccountDraftLog } = require('./accountDraftLog.model');
const { accountMap } = require('../../utils/arrayMap');
const { removeFile, readFile } = require('../../utils/multer');
const { fingerprint, signPreview, verifyPreview, invalidateDependentAccounts } = require('../dataImport/import.preview');
const importBatchService = require('../dataImport/importBatch.service');
const config = require('../../config/config');
const categoryAccountService = require('../categoryAccount/categoryAccount.service'); // temporary
const accountList = require('../../models/migrations/account_migrations_data.json');
const journal = require('../journal');
const logger = require('../../config/logger');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const { PRODUCT_ACCOUNT_RULES } = require('../product/product.accounts');
const { ASSET_ACCOUNT_CATEGORIES } = require('../asset/asset.constant');

const { buildOpeningBalanceLines, balanceWithEquity } = require('./openingBalance.util');
const { AccountingPeriod } = require('../accountingPeriod/accountingPeriod.model');
const { AccountMapping } = require('../setting/setting.model');
const { Tax } = require('../tax/tax.model');
const { TAX_ACCOUNT_TYPES, FORBIDDEN_TAX_ACCOUNT_CATEGORIES, isSuggestedTaxCategory } = require('../tax/tax.rules');
const { findReferencesTo, describeReferences } = require('./account.references');
const {
  accountNumberCategoryError,
  accountImportNumberError,
  categoryImportLabel,
  resolveImportColumns,
  cellOf,
} = require('./account.numbering');
const { loadSupersededOpeningBalance, postingFilter } = require('../journal/journal.openingBalance');
const { applyLinesToAmount } = require('../journal/journal.balance');
const { PettyCashFund } = require('../pettyCash/pettyCashFund.model');
const { FUND_STATUS } = require('../pettyCash/pettyCash.constant');
const { pettyCashAccountFilter, isClearingAccount } = require('./account.simple');
const { CashFlowConfig } = require('../cashFlow/cashFlow.model');
const { resolveMappings, idOf: cashFlowAccountIdOf } = require('../cashFlow/cashFlow.mapping');
const { createTemplateWorkbook, SHEET_NAME, MAX_IMPORT_ROWS } = require('./account.importTemplate');
const { MAX_ACCOUNT_NAME_LENGTH } = require('./account.constant');
const { readAccountWorkbook } = require('./account.importFile');

const { JournalTransactionDetail } = journal.modelDetail;
const { JournalTransaction } = journal.model;

/**
 * Balance of every account of a site, computed from the journal. A head account is the sum of its sub accounts.
 * Reads the postings once, so a list of any size costs one aggregation.
 * @param {ObjectId} site
 * @returns {Promise<{balances: Map<string, {debit: number, credit: number, amount: number}>, meta: Map<string, Object>}>}
 */
const loadBalanceContext = async (site) => {
  const accounts = await Account.find({ site }, 'category isContra subAccount level')
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'isDebit', options: { autopopulate: false } })
    .lean();
  const grouped = await JournalTransactionDetail.aggregate([
    { $match: { account: { $in: accounts.map((a) => a._id) } } },
    {
      $group: {
        _id: '$account',
        debit: { $sum: { $ifNull: ['$debit', 0] } },
        credit: { $sum: { $ifNull: ['$credit', 0] } },
      },
    },
  ]);
  const totals = new Map(grouped.map((g) => [String(g._id), { debit: g.debit, credit: g.credit }]));
  const taxes = await Tax.find({ site }, 'name rate taxCode').setOptions({ autopopulate: false }).lean();
  return {
    taxes: new Map(taxes.map((t) => [String(t._id), { id: String(t._id), name: t.name, rate: t.rate, taxCode: t.taxCode }])),
    balances: rollUpBalances(accounts, totals),
    meta: new Map(accounts.map((a) => [String(a._id), a])),
  };
};

/**
 * Computed fields added to an account response: head/postable flags, normal balance and the live balance.
 */
const describeAccount = (accountId, context, defaultTax) => {
  const id = String(accountId);
  const meta = context.meta.get(id);
  const balance = context.balances.get(id);
  return {
    ...(meta ? accountFlags(meta) : {}),
    ...(balance ? { amount: balance.amount } : {}),
    // the tax is shown with its name and rate; undefined means the caller has no tax to describe
    ...(defaultTax !== undefined
      ? { defaultTax: (defaultTax && context.taxes.get(String(defaultTax._id || defaultTax))) || null }
      : {}),
  };
};

/**
 * Keep only the sub accounts that pass `keep`, at every level of the populated `subAccount` tree.
 * @returns {Object} the same account
 */
const pruneSubAccounts = (account, keep) => {
  if (account.subAccount && account.subAccount.length > 0) {
    account.subAccount = account.subAccount.filter(keep);
    account.subAccount.forEach((sub) => {
      if (sub && typeof sub === 'object') pruneSubAccounts(sub, keep);
    });
  }
  return account;
};

module.exports.getAccounts = async (filter, req) => {
  const userRoleIds = req.user.accessRole.map((role) => role.id);
  const showArchived = Boolean(req.query.showArchived);

  const baseFilter = { ...filter };
  if (!showArchived) {
    baseFilter.isArchived = { $ne: true };
  }

  const accounts = {
    results: await Account.find({
      $and: [
        baseFilter,
        {
          $or: [{ isAllUser: true }, { allowedUsers: req.user.id }, { allowedRoles: { $in: userRoleIds } }],
        },
      ],
    }).sort({ accountNumber: 1 }),
  };

  let results = [...accounts.results];

  // Filter out archived sub-accounts if showArchived is false
  if (!showArchived && results.length > 0) {
    // Get all sub-account IDs, nested sub accounts included
    const collectSubIds = (acc) =>
      (acc.subAccount || []).flatMap((sub) => [
        (sub._id || sub).toString(),
        ...(sub && typeof sub === 'object' ? collectSubIds(sub) : []),
      ]);
    const allSubAccountIds = [...new Set(results.flatMap(collectSubIds))];

    if (allSubAccountIds.length > 0) {
      // Find archived sub-accounts
      const archivedSubIds = (
        await Account.find(
          {
            _id: { $in: allSubAccountIds },
            isArchived: true,
          },
          '_id'
        )
      ).map((sub) => sub._id.toString());

      const archivedSubIdSet = new Set(archivedSubIds);

      // Filter out archived sub-accounts from the subAccount arrays and also filter results
      results = results
        .filter((account) => {
          // If this account is a sub-account and is archived, remove it from results
          if (account.level === 'sub' && archivedSubIdSet.has(account._id.toString())) {
            return false;
          }
          return true;
        })
        .map((account) => {
          // a head shows only its active sub accounts, at every level of the hierarchy
          pruneSubAccounts(account, (sub) => !archivedSubIdSet.has((sub._id || sub).toString()));
          return account;
        });
    }
  }

  // A sub account restricted to certain users/roles must not show up under its header for everyone else
  results = results.map((account) =>
    pruneSubAccounts(account, (sub) => canUserAccessAccount(sub, req.user.id, userRoleIds))
  );

  if (results.length === 0) return { results };

  const context = await loadBalanceContext(filter.site);
  const usage = await findReferencesTo([...context.meta.keys()]);
  // a sub account nested under its head carries the same computed fields as a top level account
  const decorate = (account) => {
    const json = account.toJSON ? account.toJSON() : account;
    return {
      ...json,
      ...describeAccount(json.id || json._id, context, json.defaultTax || null),
      isInUse: usage.has(String(json.id || json._id)),
      referenceDescription: describeReferences(usage.get(String(json.id || json._id)) || []),
      subAccount: (json.subAccount || []).map((sub) => (sub && typeof sub === 'object' ? decorate(sub) : sub)),
    };
  };
  return { results: results.map(decorate) };
};

/**
 * Get user by id
 * @param {ObjectId} id
 * @param {ObjectId} site
 * @returns {Promise<Account>}
 */
module.exports.getAccountById = async (id, site) => {
  const account = await Account.findOne({ _id: id, site });
  if (!account) return null;

  // the one header (head) account this account sits under, if any
  const context = await loadBalanceContext(site);
  const usage = await findReferencesTo([account._id]);
  const header = await Account.findOne({ subAccount: account._id, site })
    .setOptions({ autopopulate: false })
    .select('name accountNumber level');

  return {
    ...account.toJSON(),
    ...describeAccount(account.id, context, account.defaultTax || null),
    isInUse: usage.has(String(account._id)),
    referenceDescription: describeReferences(usage.get(String(account._id)) || []),
    headerAccount: header ? { id: header.id, name: header.name, accountNumber: header.accountNumber } : null,
  };
};

/**
 * A default tax must be a tax of the same site, and only a postable account can have one.
 * @param {*} defaultTax tax id; empty means none
 * @param {Object} options
 * @param {ObjectId} options.site
 * @param {boolean} [options.isHead] the account is (or becomes) a head account
 * @param {ClientSession} [options.session]
 * @returns {Promise<ObjectId|null>} the id to store
 */
const resolveDefaultTax = async (defaultTax, { site, isHead = false, session = null }) => {
  if (!defaultTax) return null;
  if (isHead) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun induk (head account) tidak dapat memiliki default tax');
  }
  const tax = await Tax.findOne({ _id: defaultTax, site })
    .setOptions({ autopopulate: false })
    .select('_id')
    .session(session);
  if (!tax) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Default tax tidak ditemukan pada pengaturan pajak');
  }
  return tax._id;
};

/**
 * Run `work(session)` in a transaction, or inside the caller's session when one is given.
 */
const LOCKED_EDITABLE_FIELDS = ['defaultTax', 'isBankAccount', 'depositMaturityDate'];

const runInTransaction = async (externalSession, work) => {
  if (externalSession) return work(externalSession);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const result = await work(session);
    await session.commitTransaction();
    return result;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const ACCOUNT_NUMBER_TAKEN = (accountNumber) => `Nomor akun ${accountNumber} sudah dipakai akun lain`;

/**
 * The first digit of an account number is its class (1 aset ... 8 beban lainnya) and must match the category,
 * otherwise reports place the account in the wrong section.
 * @param {string} accountNumber
 * @param {ObjectId|Object} category id or document
 * @param {ClientSession} [session]
 */
const assertNumberMatchesCategory = async (accountNumber, category, session = null) => {
  if (!accountNumber || !category) return;
  const doc =
    category.categoryID !== undefined
      ? category
      : await CategoryAccount.findById(idOf(category)).setOptions({ autopopulate: false }).session(session).lean();
  const error = accountNumberCategoryError(accountNumber, doc);
  if (error) throw new ApiError(httpStatus.BAD_REQUEST, error);
};

const hasJournalHistory = async (accountId, session = null) =>
  !!(await JournalTransactionDetail.findOne({ account: accountId }).select('_id').session(session));

const sameValue = (current, next) => {
  const normalize = (value) => {
    if (Array.isArray(value)) return JSON.stringify(value.map(idOf).sort());
    if (value && typeof value === 'object') return idOf(value);
    return value === undefined || value === '' ? null : value;
  };
  return normalize(current) === normalize(next);
};

/**
 * Head/sub structure of every account of a site.
 * @returns {Promise<{childrenOf: Map<string, string[]>, headOf: Map<string, string>}>}
 */
const loadHierarchy = async (site, session = null) => {
  const accounts = await Account.find({ site }, 'subAccount').setOptions({ autopopulate: false }).session(session).lean();
  return { childrenOf: buildAccountTree(accounts).childrenOf, headOf: buildHeadOf(accounts) };
};

/**
 * Check that `headId` can hold sub accounts: an existing, active account of the same category that has no journal
 * history of its own (a head only sums its sub accounts). The head may itself be a sub account (nested hierarchy, at
 * most MAX_ACCOUNT_DEPTH levels), but never the moved account or one of its sub accounts.
 * @param {ObjectId} headId
 * @param {Object} options
 * @param {ObjectId} options.site
 * @param {ObjectId} [options.categoryId] category the new sub account has
 * @param {ObjectId} [options.selfId] the account being moved, together with its sub accounts
 * @param {ClientSession} [options.session]
 * @returns {Promise<Account>} the head account
 */
const assertValidHead = async (headId, { site, categoryId, selfId = null, session = null }) => {
  const head = await Account.findOne({ _id: headId, site }).setOptions({ autopopulate: false }).session(session);
  if (!head) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Head Account not found');
  }
  if (head.isArchived) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Akun induk "${head.name}" sudah diarsipkan`);
  }
  const placementError = checkHeadPlacement({
    headId: idOf(head._id),
    movingId: selfId ? idOf(selfId) : null,
    ...(await loadHierarchy(site, session)),
  });
  if (placementError === HEAD_PLACEMENT_ERROR.SELF) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun tidak dapat menjadi sub akun dari dirinya sendiri');
  }
  if (placementError === HEAD_PLACEMENT_ERROR.CYCLE) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Akun "${head.name}" adalah turunan dari akun yang dipindah. Akun tidak dapat dipindah ke bawah sub akunnya sendiri`
    );
  }
  if (placementError === HEAD_PLACEMENT_ERROR.TOO_DEEP) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Hierarki akun maksimal ${MAX_ACCOUNT_DEPTH} level. Akun tidak dapat ditempatkan di bawah "${head.name}"`
    );
  }
  if (categoryId && idOf(head.category) !== idOf(categoryId)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Kategori akun harus sama dengan kategori akun induk "${head.name}"`);
  }
  // an account that is used somewhere (default account, tax, product, payment method, contact, documents...) must
  // stay postable, so it cannot become a head
  const references = (await findReferencesTo([head._id], { session })).get(String(head._id));
  if (references && references.length > 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Akun "${head.name}" sedang dipakai di: ${describeReferences(
        references
      )}. Akun yang dipakai tidak dapat dijadikan akun induk`
    );
  }
  if (await hasJournalHistory(head._id, session)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Akun "${head.name}" sudah memiliki riwayat jurnal sehingga tidak dapat dijadikan akun induk. Pindahkan riwayatnya ke sub akun terlebih dahulu`
    );
  }
  return head;
};

/**
 * Add `subId` to the head's sub accounts. A head is always open to every user.
 */
const attachToHead = async (head, subId, session) => {
  await Account.updateOne(
    { _id: head._id },
    {
      $addToSet: { subAccount: subId },
      $set: { isAllUser: true, allowedUsers: [], allowedRoles: [], defaultTax: null },
    },
    { session }
  );
  await Account.updateOne({ _id: subId }, { $set: { headAccount: head._id, level: 'sub' } }, { session });
};

/**
 * Move an account, together with its sub accounts, under another head (or detach it with `headId = null`).
 */
const moveUnderHead = async (account, headId, site, session) => {
  const currentHead = await Account.findOne({ subAccount: account._id, site })
    .setOptions({ autopopulate: false })
    .session(session);

  if (!headId) {
    if (currentHead) {
      await Account.updateOne({ _id: currentHead._id }, { $pull: { subAccount: account._id } }, { session });
      await Account.updateOne({ _id: account._id }, { $set: { headAccount: null, level: 'master' } }, { session });
      logger.info('Account detached from head account', { accountId: account.id, headId: currentHead.id });
    }
    return;
  }
  if (currentHead && idOf(currentHead._id) === idOf(headId)) return;

  const head = await assertValidHead(headId, { site, categoryId: account.category, selfId: account._id, session });

  if (currentHead) {
    await Account.updateOne({ _id: currentHead._id }, { $pull: { subAccount: account._id } }, { session });
  }
  await attachToHead(head, account._id, session);
  logger.info('Account moved under head account', { accountId: account.id, headId: head.id });
};

/**
 * Changing the contra flag or the category flips the normal balance. A mapping (default account) expects a side,
 * so the change must keep every mapping that uses this account valid.
 */
const assertMappingsStayValid = async (account, { isContra, category }, site, session) => {
  const mappings = await AccountMapping.find({ site, account: account._id })
    .setOptions({ autopopulate: false })
    .session(session);
  if (mappings.length === 0) return;
  const nextCategory = category ? await CategoryAccount.findById(category).session(session) : account.category;
  const nextIsDebit = getNormalBalance({ category: nextCategory, isContra }) === NORMAL_BALANCE.DEBIT;
  const invalid = mappings.filter((m) => m.isDebit !== nextIsDebit);
  if (invalid.length > 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Perubahan ini membuat pengaturan akun default tidak valid: ${invalid.map((m) => `"${m.label}"`).join(', ')}`
    );
  }
};

/** Reject blank and duplicate names within a site, including internal/import callers. */
const assertUniqueAccountName = async (value, site, excludeId = null, session = null) => {
  const name = String(value || '').trim();
  if (!name) throw new ApiError(httpStatus.BAD_REQUEST, 'Nama akun wajib diisi');
  if (name.length > MAX_ACCOUNT_NAME_LENGTH)
    throw new ApiError(httpStatus.BAD_REQUEST, `Nama akun maksimal ${MAX_ACCOUNT_NAME_LENGTH} karakter`);
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const duplicate = await Account.findOne({
    site,
    deleted: false,
    name: { $regex: `^${escaped}$`, $options: 'i' },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  })
    .setOptions({ autopopulate: false })
    .select('name accountNumber')
    .session(session);
  if (duplicate)
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Nama akun "${name}" sudah dipakai (${duplicate.accountNumber}). Gunakan nama berbeda`
    );
  return name;
};

/**
 * Update account by id.
 * - `headAccountId` moves the account (with its sub accounts) under another account (omitted or `null` detaches it); the
 *   target becomes a head through `assertValidHead`. The account itself never becomes a head here. A locked account
 *   accepts this change.
 * @param {ObjectId} accountId
 * @param {Object} updateBody
 * @param {ObjectId} site
 * @returns {Promise<Account>}
 */
module.exports.updateAccountById = async (accountId, updateBody, site) => {
  const { headAccountId = null, ...fields } = updateBody;

  await runInTransaction(null, async (session) => {
    const account = await Account.findOne({ _id: accountId, site }).session(session);
    if (!account) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
    }

    const accessError = accountAccessError({
      isAllUser: account.isAllUser,
      allowedUsers: account.allowedUsers,
      allowedRoles: account.allowedRoles,
      ...fields,
    });
    if (accessError) throw new ApiError(httpStatus.BAD_REQUEST, accessError);
    if (fields.name !== undefined && fields.name !== account.name) {
      fields.name = await assertUniqueAccountName(fields.name, site, accountId, session);
    }

    // the form may send every field back: only real changes count
    const changed = Object.keys(fields).filter((key) => !sameValue(account[key], fields[key]));
    // the default tax does not touch any posting, so a locked account may still change it
    if (account.isLocked && changed.some((key) => !LOCKED_EDITABLE_FIELDS.includes(key))) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun yang ter-lock tidak dapat diubah');
    }
    if (fields.accountNumber && (await Account.isAccountNumberExist(fields.accountNumber, account.site, accountId))) {
      throw new ApiError(httpStatus.BAD_REQUEST, ACCOUNT_NUMBER_TAKEN(fields.accountNumber));
    }

    const changesCategory = changed.includes('category');
    if (changesCategory || changed.includes('accountNumber')) {
      await assertNumberMatchesCategory(
        changed.includes('accountNumber') ? fields.accountNumber : account.accountNumber,
        changesCategory ? fields.category : account.category,
        session
      );
    }
    if (
      changesCategory &&
      (isHeadAccount(account) || (await Account.exists({ subAccount: account._id, site }).session(session)))
    ) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Kategori akun yang berada dalam hierarki induk/sub tidak dapat diubah. Lepaskan dari hierarki terlebih dahulu'
      );
    }
    if (changesCategory || changed.includes('isContra')) {
      await assertMappingsStayValid(
        account,
        {
          isContra: fields.isContra !== undefined ? fields.isContra : account.isContra,
          category: changesCategory ? fields.category : null,
        },
        site,
        session
      );
    }

    if (changed.includes('defaultTax')) {
      fields.defaultTax = await resolveDefaultTax(fields.defaultTax, { site, isHead: isHeadAccount(account), session });
    }

    if (changed.length > 0) {
      Object.assign(account, pick(fields, changed));
      // a header account (one that has sub accounts) is always open to everyone
      if (isHeadAccount(account)) {
        account.isAllUser = true;
        account.allowedUsers = [];
        account.allowedRoles = [];
      }
      await account.save({ session });
    }

    await moveUnderHead(account, headAccountId, site, session);
  });

  return Account.findOne({ _id: accountId, site });
};

const createSubAccount = async (requestBody, externalSession = null) =>
  runInTransaction(externalSession, async (session) => {
    const head = await assertValidHead(requestBody.headAccountId, {
      site: requestBody.site,
      categoryId: requestBody.category,
      session,
    });

    const defaultTax = await resolveDefaultTax(requestBody.defaultTax, { site: requestBody.site, session });
    const [createdAccount] = await Account.create([{ ...requestBody, defaultTax, level: 'sub', headAccount: head._id }], {
      session,
    });
    await attachToHead(head, createdAccount._id, session);
    return createdAccount;
  });

/**
 * Create a new head account over an existing account (which becomes its first sub account).
 */
const createHeadAccount = async (requestBody, externalSession = null) =>
  runInTransaction(externalSession, async (session) => {
    const subAccount = await Account.findOne({ _id: requestBody.subAccountId, site: requestBody.site }).session(session);
    if (!subAccount) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Sub Account not found');
    }
    if (isHeadAccount(subAccount)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Akun "${subAccount.name}" memiliki sub akun sehingga tidak dapat menjadi sub akun`
      );
    }
    await resolveDefaultTax(requestBody.defaultTax, { site: requestBody.site, isHead: true, session });
    const category = requestBody.category || subAccount.category;
    if (idOf(category) !== idOf(subAccount.category)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Kategori akun induk harus sama dengan kategori sub akun');
    }

    // Make sure sub account id is not in any master account subAccount
    const masterAccount = await Account.findOne({ subAccount: subAccount._id, site: requestBody.site }).session(session);
    if (masterAccount) {
      await Account.updateOne({ _id: masterAccount._id }, { $pull: { subAccount: subAccount._id } }, { session });
      logger.info(`Sub account ${requestBody.subAccountId} removed from master account ${masterAccount.id}`);
    }

    const [createdAccount] = await Account.create(
      [
        {
          ...requestBody,
          category,
          level: 'master',
          subAccount: [subAccount._id],
          isAllUser: true,
          allowedUsers: [],
          allowedRoles: [],
        },
      ],
      { session }
    );

    await Account.updateOne(
      { _id: subAccount._id },
      { $set: { level: 'sub', headAccount: createdAccount._id } },
      { session }
    );
    return createdAccount;
  });

/**
 * Create an account: standalone, a sub account (`headAccountId`) or a new head over an existing account (`subAccountId`).
 * @param {Object} requestBody
 * @param {ClientSession} [externalSession] run inside the caller's transaction (import)
 * @returns {Promise<Account>}
 */
module.exports.createAccount = async (requestBody, externalSession = null) => {
  const accessError = accountAccessError(requestBody);
  if (accessError) throw new ApiError(httpStatus.BAD_REQUEST, accessError);
  requestBody.name = await assertUniqueAccountName(requestBody.name, requestBody.site, null, externalSession);
  if (requestBody.accountNumber && (await Account.isAccountNumberExist(requestBody.accountNumber, requestBody.site))) {
    throw new ApiError(httpStatus.BAD_REQUEST, ACCOUNT_NUMBER_TAKEN(requestBody.accountNumber));
  }

  // a new head takes the category of its first sub account when none is sent
  let categoryId = requestBody.category;
  if (!categoryId && requestBody.subAccountId) {
    const sub = await Account.findOne({ _id: requestBody.subAccountId, site: requestBody.site })
      .setOptions({ autopopulate: false })
      .select('category')
      .session(externalSession);
    categoryId = sub ? sub.category : null;
  }
  await assertNumberMatchesCategory(requestBody.accountNumber, categoryId, externalSession);

  if (requestBody.headAccountId) {
    return createSubAccount(requestBody, externalSession);
  }

  if (requestBody.subAccountId) {
    return createHeadAccount(requestBody, externalSession);
  }

  return runInTransaction(externalSession, async (session) => {
    const defaultTax = await resolveDefaultTax(requestBody.defaultTax, { site: requestBody.site, session });
    const [createdAccount] = await Account.create([{ ...requestBody, defaultTax }], { session });

    const accountDraftExist = await AccountDraft.findOne({ site: requestBody.site, deleted: false }).session(session);
    if (accountDraftExist) {
      accountDraftExist.accounts = [
        ...accountDraftExist.accounts,
        {
          account: createdAccount.id,
          debit: 0,
          credit: 0,
        },
      ];
      await accountDraftExist.save({ session });
    }

    return createdAccount;
  });
};

/**
 * Delete accounts by ids
 * - Accounts must not have journal transaction history
 * - Accounts must not be locked
 * - Accounts with active children must be detached or have their children removed first
 * @param {ObjectId[]} accountIds
 * @param {ObjectId} site
 * @returns {Promise<void>}
 */
module.exports.deleteAccountByIds = async (accountIds, site) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const accounts = await Account.find({ _id: { $in: accountIds }, site }).session(session);
    if (accounts.length !== accountIds.length) throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
    const { detailIds } = await loadSupersededOpeningBalance(JournalTransaction, site, session);
    const allIdsToDelete = accounts.map((account) => String(account._id));
    // Both directions are checked: legacy data may only have headAccount on the child.
    // Sequential DB operations keep the transaction session supported by MongoDB.
    // eslint-disable-next-line no-restricted-syntax
    for (const account of accounts) {
      // eslint-disable-next-line no-await-in-loop
      const child = await Account.findOne({
        site,
        deleted: false,
        $or: [{ headAccount: account._id }, { _id: { $in: account.subAccount || [] } }],
      })
        .setOptions({ autopopulate: false })
        .session(session);
      // eslint-disable-next-line no-await-in-loop
      const hasJournal = await JournalTransactionDetail.findOne({
        account: account._id,
        ...postingFilter(detailIds),
      }).session(session);
      const error = accountLifecycleError(
        { name: account.name, isLocked: account.isLocked },
        {
          action: 'dihapus',
          hasChildren: Boolean(child),
          hasJournal: Boolean(hasJournal),
        }
      );
      if (error) throw new ApiError(httpStatus.BAD_REQUEST, error);
    }

    // an account still used by configuration or documents (default mapping, tax, product, ...) cannot be deleted,
    // otherwise those settings point to a deleted account
    const references = await findReferencesTo(allIdsToDelete, { session });
    if (references.size > 0) {
      const usedIds = [...references.keys()];
      const used = await Account.find({ _id: { $in: usedIds } }, 'name')
        .setOptions({ autopopulate: false })
        .session(session)
        .lean();
      const nameOf = new Map(used.map((a) => [String(a._id), a.name]));
      const details = usedIds.map((id) => `"${nameOf.get(id) || id}" (${describeReferences(references.get(id))})`);
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Akun sedang dipakai sehingga tidak dapat dihapus: ${details.join(
          '; '
        )}. Ganti akun di pengaturan tersebut terlebih dahulu`
      );
    }

    // Remove from AccountDraft
    const accountDraftF = await AccountDraft.findOne({ site }).session(session);
    if (accountDraftF) {
      accountDraftF.accounts = accountDraftF.accounts.filter(
        (item) => !allIdsToDelete.includes(item.account._id.toString())
      );
      await accountDraftF.save({ session });
    }

    // a deleted sub account must not stay in the sub accounts of its head
    await Account.updateMany(
      { subAccount: { $in: allIdsToDelete }, site },
      { $pull: { subAccount: { $in: allIdsToDelete } } },
      { session }
    );

    // Soft-delete all collected accounts (using updateMany to support session)
    await Account.updateMany({ _id: { $in: allIdsToDelete } }, { deleted: true, deletedAt: new Date() }, { session });

    logger.info('Accounts deleted', { accountIds: allIdsToDelete, site });

    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

// Legacy export columns remain supported by the import, which reads fields by header name.
const IMPORT_HEADERS = [
  'Account Number',
  'Account Name',
  'Category ID',
  'Is Contra (Ya/Tidak)',
  'Default Tax (nama/kode pajak)',
  'Description',
  'Head Account Number',
];

const cellText = (value) => (value === undefined || value === null ? '' : String(value).trim());

/**
 * @param {*} value cell text such as Ya/Tidak, Yes/No, true/false, 1/0 (empty = No)
 * @returns {boolean|undefined} undefined when the text is not a yes/no value
 */
const parseYesNo = (value) => {
  const text = cellText(value).toLowerCase();
  if (['', 'tidak', 'no', 'n', 'false', '0'].includes(text)) return false;
  if (['ya', 'yes', 'y', 'true', '1'].includes(text)) return true;
  return undefined;
};

/**
 * Preview an account import. Every rule of `createAccount` is checked here so the commit step does not fail halfway:
 * unique number and name, category, contra flag, default tax and the head account (same category, no journals, at most
 * MAX_ACCOUNT_DEPTH levels, no cycle between rows).
 * @param {Object} file uploaded Excel or UTF-8 CSV
 * @param {ObjectId} site
 * @returns {Promise<Array>} [{totalData}, {correctData}, {wrongData}, {wrongMessages}]
 */
module.exports.importAccount = async (file, site, performedBy = null) => {
  if (!file) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'File wajib diunggah.', true);
  }

  try {
    const bytes = readFile(file.path);
    const fileFingerprint = fingerprint(bytes);
    await importBatchService.assertAvailable('ACCOUNT', site, fileFingerprint);
    const workbook = readAccountWorkbook(file.originalname, bytes);
    const sheet =
      workbook.Sheets[SHEET_NAME] || workbook.Sheets['Account Template'] || workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet || !sheet['!ref'] || XLSX.utils.decode_range(sheet['!ref']).e.r > MAX_IMPORT_ROWS + 10) {
      throw new ApiError(400, 'File harus berisi data akun, maksimal 5000 baris.');
    }
    const allRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: true, range: 0 });
    // columns are found by header name, so a file with other or reordered columns is not read into the wrong field
    const headerIndex = allRows.slice(0, 10).findIndex((row) => {
      const { columns: found } = resolveImportColumns(row);
      return ['accountNumber', 'name', 'categoryID'].every((key) => found[key] !== undefined);
    });
    const { columns, categoryByName, error: headerError } = resolveImportColumns(allRows[Math.max(0, headerIndex)]);
    if (headerError) throw new ApiError(httpStatus.BAD_REQUEST, headerError);
    const sheetRows = allRows.slice(headerIndex + 1);

    // Keep the actual Excel row for both styled and legacy templates; blank lines are skipped.
    const items = sheetRows
      .map((row, i) => ({
        id: i,
        rowNumber: headerIndex + i + 2,
        accountNumber: String(cellOf(row, columns, 'accountNumber') ?? ''),
        name: cellText(cellOf(row, columns, 'name')),
        categoryID: cellText(cellOf(row, columns, 'categoryID')),
        isContraText: cellText(cellOf(row, columns, 'isContraText')),
        defaultTaxText: cellText(cellOf(row, columns, 'defaultTaxText')),
        desc: cellText(cellOf(row, columns, 'desc')),
        headAccountNumber: cellText(cellOf(row, columns, 'headAccountNumber')),
      }))
      .filter(
        (item) =>
          // A formula without a cached result reads as blank; keep the row so the formula is rejected.
          Object.values(columns).some((col) => sheet[XLSX.utils.encode_cell({ r: item.rowNumber - 1, c: col })]?.f) ||
          item.accountNumber ||
          item.name ||
          item.categoryID ||
          item.headAccountNumber ||
          item.isContraText ||
          item.defaultTaxText ||
          item.desc
      );
    if (!items.length) throw new ApiError(400, 'File belum berisi data akun.');
    if (items.length > MAX_IMPORT_ROWS) throw new ApiError(400, `Maksimal ${MAX_IMPORT_ROWS} baris data per import.`);

    const [siteAccounts, taxes, categories] = await Promise.all([
      Account.find({ site }, 'accountNumber name level category isArchived subAccount')
        .setOptions({ autopopulate: false })
        .lean(),
      Tax.find({ site }, 'name taxCode').setOptions({ autopopulate: false }).lean(),
      CategoryAccount.find({}).setOptions({ autopopulate: false }).lean(),
    ]);
    const categoryByKey = new Map();
    categories.forEach((category) => {
      if (categoryByName) {
        categoryByKey.set(categoryImportLabel(category).toLowerCase(), category);
        categoryByKey.set(category.name.toLowerCase(), category);
      } else categoryByKey.set(category.categoryID, category);
    });
    const findCategory = (text) => categoryByKey.get(categoryByName ? text.toLowerCase() : text) || null;
    const dbByNumber = new Map(siteAccounts.map((a) => [a.accountNumber, a]));
    const dbNames = new Set(siteAccounts.map((a) => a.name.toLowerCase()));
    const taxByKey = new Map();
    taxes.forEach((tax) => {
      taxByKey.set(tax.name.toLowerCase(), tax);
      if (tax.taxCode) taxByKey.set(tax.taxCode.toLowerCase(), tax);
    });
    const countBy = (key) => items.reduce((map, item) => map.set(item[key], (map.get(item[key]) || 0) + 1), new Map());
    const numberCount = countBy('accountNumber');
    const nameCount = new Map();
    items.forEach((item) => nameCount.set(item.name.toLowerCase(), (nameCount.get(item.name.toLowerCase()) || 0) + 1));
    const fileByNumber = new Map(items.map((item) => [item.accountNumber, item]));
    const headNumbersInFile = new Set(items.map((item) => item.headAccountNumber).filter(Boolean));
    const dbHeadOf = buildHeadOf(siteAccounts);
    const existingHeadIds = siteAccounts
      .filter((account) => headNumbersInFile.has(account.accountNumber))
      .map((account) => account._id);
    const headReferences = await findReferencesTo(existingHeadIds);

    // level of a row in the hierarchy (1 = top level), following its head through the file and then the database;
    // null when the heads of the file form a cycle
    const levelOf = (item) => {
      let level = 1;
      const seen = new Set([item.accountNumber]);
      let headNumber = item.headAccountNumber;
      while (headNumber) {
        if (seen.has(headNumber)) return null;
        seen.add(headNumber);
        level += 1;
        const fileHead = fileByNumber.get(headNumber);
        if (fileHead) {
          headNumber = fileHead.headAccountNumber;
        } else {
          const dbHead = dbByNumber.get(headNumber);
          if (dbHead) level += getAncestorIds(String(dbHead._id), dbHeadOf).length;
          headNumber = null;
        }
      }
      return level;
    };

    const correctData = [];
    const wrongData = [];
    const wrongMessages = [];

    // sequential: rows are checked against each other and the result keeps the order of the sheet
    // eslint-disable-next-line no-restricted-syntax
    for (const item of items) {
      const errorMessages = [];
      const errorItem = [];
      const fail = (column, message) => {
        errorMessages.push(`Baris ${item.rowNumber}, ${message}`);
        if (!errorItem.includes(column)) errorItem.push(column);
      };

      Object.entries(columns).forEach(([field, col]) => {
        const cell = sheet[XLSX.utils.encode_cell({ r: item.rowNumber - 1, c: col })];
        if (cell && cell.f) fail(field, 'Gunakan nilai, bukan rumus Excel.');
      });
      if (!item.accountNumber) fail('accountNumber', 'Nomor akun wajib diisi.');
      else if (accountImportNumberError(item.accountNumber))
        fail('accountNumber', accountImportNumberError(item.accountNumber));
      else if (dbByNumber.has(item.accountNumber)) fail('accountNumber', ACCOUNT_NUMBER_TAKEN(item.accountNumber));
      else if (numberCount.get(item.accountNumber) > 1) fail('accountNumber', 'Nomor akun ganda di dalam file.');

      if (!item.name) fail('name', 'Nama akun wajib diisi.');
      else if (item.name.length > MAX_ACCOUNT_NAME_LENGTH)
        fail('name', `Nama akun maksimal ${MAX_ACCOUNT_NAME_LENGTH} karakter`);
      else if (dbNames.has(item.name.toLowerCase())) fail('name', 'Nama akun sudah terdaftar.');
      else if (nameCount.get(item.name.toLowerCase()) > 1) fail('name', 'Nama akun ganda di dalam file.');

      const category = findCategory(item.categoryID);
      if (!category) fail('categoryID', 'Kategori tidak valid. Pilih kategori dari daftar Kategori.');
      else if (item.accountNumber) {
        const numberError = accountNumberCategoryError(item.accountNumber, category);
        if (numberError) fail('accountNumber', numberError);
      }

      const isContra = parseYesNo(item.isContraText);
      if (isContra === undefined) fail('isContra', 'Akun Kontra harus diisi Ya atau Tidak.');

      let defaultTax = null;
      if (item.defaultTaxText) {
        defaultTax = taxByKey.get(item.defaultTaxText.toLowerCase()) || null;
        if (!defaultTax) fail('defaultTax', 'Pajak default tidak ditemukan di pengaturan pajak.');
        else if (headNumbersInFile.has(item.accountNumber))
          fail('defaultTax', 'Akun induk tidak boleh memiliki pajak default.');
      }

      // head account: an account of the database or another row of the file
      let headAccountId = null;
      if (item.headAccountNumber) {
        const fileHead = fileByNumber.get(item.headAccountNumber);
        const dbHead = dbByNumber.get(item.headAccountNumber);
        const level = levelOf(item);
        if (item.headAccountNumber === item.accountNumber) {
          fail('headAccountNumber', 'Akun tidak boleh menjadi induk bagi dirinya sendiri.');
        } else if (level === null) {
          fail('headAccountNumber', 'Hubungan akun induk di dalam file membentuk siklus.');
        } else if (level > MAX_ACCOUNT_DEPTH) {
          fail('headAccountNumber', `Hierarki akun maksimal ${MAX_ACCOUNT_DEPTH} level.`);
        } else if (fileHead) {
          if (category && findCategory(fileHead.categoryID) !== category)
            fail('headAccountNumber', 'Kategori harus sama dengan akun induk.');
        } else if (dbHead) {
          headAccountId = dbHead._id.toString();
          if (dbHead.isArchived) fail('headAccountNumber', `Akun induk ${dbHead.accountNumber} sudah diarsipkan.`);
          else if (category && String(dbHead.category) !== String(category._id))
            fail('headAccountNumber', 'Kategori harus sama dengan akun induk.');
          else if ((headReferences.get(String(dbHead._id)) || []).length)
            fail('headAccountNumber', 'Akun induk sedang dipakai oleh pengaturan atau dokumen. Gunakan akun lain.');
          // eslint-disable-next-line no-await-in-loop
          else if (await hasJournalHistory(dbHead._id))
            fail(
              'headAccountNumber',
              `Akun ${dbHead.accountNumber} sudah memiliki riwayat jurnal dan tidak dapat menjadi akun induk.`
            );
        } else {
          fail('headAccountNumber', 'Nomor akun induk tidak ditemukan.');
        }
      }

      const row = {
        id: item.id,
        rowNumber: item.rowNumber,
        accountNumber: item.accountNumber,
        name: item.name,
        categoryID: category ? category.categoryID : item.categoryID,
        category: category ? String(category._id || category.id) : null,
        categoryName: category ? category.name : null,
        isContra: isContra === true,
        defaultTax: defaultTax ? defaultTax._id.toString() : null,
        defaultTaxName: defaultTax ? defaultTax.name : null,
        desc: item.desc || null,
        headAccountNumber: item.headAccountNumber || null,
        headAccountId,
      };
      if (errorMessages.length > 0) wrongData.push({ item: row, errorItem });
      else correctData.push(row);
      wrongMessages.push(errorMessages);
    }

    invalidateDependentAccounts(correctData, wrongData, wrongMessages);
    const summary = {
      totalRows: items.length,
      validRows: correctData.length,
      invalidRows: wrongData.length,
      canImport: items.length > 0 && wrongData.length === 0,
      previewToken:
        wrongData.length === 0
          ? signPreview(
              {
                kind: 'ACCOUNT',
                site: String(site),
                actor: String(performedBy),
                fingerprint: fileFingerprint,
                rowsDigest: fingerprint(correctData),
              },
              config.jwt.secret
            )
          : null,
    };
    return [{ totalData: items }, { correctData }, { wrongData }, { wrongMessages }, { summary }];
  } catch (error) {
    if (error instanceof ApiError) throw error;
    logger.error('Import account failed', { error: error.message });
    throw new ApiError(httpStatus.BAD_REQUEST, 'File import tidak dapat dibaca. Gunakan template import terbaru');
  } finally {
    removeFile(file.path);
  }
};

/**
 * Create the accounts of a previewed import in one transaction. Rows are created with `createAccount`, so every rule of
 * the create form applies. A head is created before the rows under it (heads of the file can be nested).
 * @param {Array} data correctData of the preview
 * @param {ObjectId} site
 * @param {Object} options authenticated actor, signed preview and optional reuploaded Excel file
 * @returns {Promise<Array>}
 */
module.exports.confirmImportAccount = async (data, site, options = {}) => {
  const { performedBy, performedByName, file } = options;
  let { previewToken } = options;
  if (file) {
    try {
      const fileFingerprint = fingerprint(readFile(file.path));
      verifyPreview(
        previewToken,
        { kind: 'ACCOUNT', site: String(site), actor: String(performedBy), fingerprint: fileFingerprint },
        config.jwt.secret
      );
      const preview = await module.exports.importAccount(file, site, performedBy);
      const { summary } = preview.find((part) => part.summary);
      if (!summary.canImport)
        throw new ApiError(400, 'Data berubah atau file memiliki kesalahan. Jalankan pratinjau kembali.', {
          details: preview.find((part) => part.wrongMessages).wrongMessages.flat(),
        });
      data = preview.find((part) => part.correctData).correctData;
      previewToken = summary.previewToken;
    } finally {
      removeFile(file.path);
    }
  }
  if (!Array.isArray(data) || !data.length) throw new ApiError(400, 'Tidak ada akun yang valid untuk diimport.');
  const context = verifyPreview(
    previewToken,
    { kind: 'ACCOUNT', site: String(site), actor: String(performedBy), rowsDigest: fingerprint(data) },
    config.jwt.secret
  );
  await importBatchService.ensureIndexes();
  const importInfo = { performedBy, performedByName: performedByName || String(performedBy), importedAt: new Date() };
  const byNumber = new Map(data.map((item) => [item.accountNumber, item]));
  // number of heads of a row that are rows of the file too
  const depthInFile = (item) => {
    let depth = 0;
    const seen = new Set([item.accountNumber]);
    let head = byNumber.get(item.headAccountNumber);
    while (head && !seen.has(head.accountNumber)) {
      depth += 1;
      seen.add(head.accountNumber);
      head = byNumber.get(head.headAccountNumber);
    }
    return depth;
  };
  const ordered = data
    .map((item) => ({ item, depth: depthInFile(item) }))
    .sort((a, b) => a.depth - b.depth)
    .map(({ item }) => item);
  await runInTransaction(null, async (session) => {
    await importBatchService.assertAvailable('ACCOUNT', site, context.fingerprint, session);
    await importBatchService.claim(
      {
        kind: 'ACCOUNT',
        site,
        fingerprint: context.fingerprint,
        performedBy,
        imported: data.length,
        importedLines: data.length,
      },
      session
    );
    // sequential: a sub account needs its head to exist, and creating accounts of one head must not race
    // eslint-disable-next-line no-restricted-syntax
    for (const item of ordered) {
      const body = {
        site,
        accountNumber: item.accountNumber,
        name: item.name,
        category: item.category,
        isContra: Boolean(item.isContra),
        defaultTax: item.defaultTax || null,
        desc: item.desc || null,
        importInfo,
      };
      if (item.headAccountNumber) {
        // eslint-disable-next-line no-await-in-loop
        const head = await Account.findOne({ site, accountNumber: item.headAccountNumber })
          .setOptions({ autopopulate: false })
          .select('_id')
          .session(session);
        if (!head) {
          throw new ApiError(httpStatus.BAD_REQUEST, `Akun induk ${item.headAccountNumber} tidak ditemukan.`);
        }
        body.headAccountId = head._id;
      }
      // eslint-disable-next-line no-await-in-loop
      await module.exports.createAccount(body, session);
    }
  });

  logger.info('Accounts imported', { site, performedBy, total: data.length });
  return data;
};

module.exports.migrateAccount = async (site, session = null) => {
  try {
    const subAccounts = accountList.filter((account) => account.level === 'sub');

    const newSubAccounts = await mapSequential(subAccounts, async (account) => ({
      ...account,
      site,
      category: (await categoryAccountService.findByCategoryID(account.categoryId)).id,
    }));

    await Account.create(newSubAccounts, { session, ordered: true });

    const masterAccounts = accountList.filter((account) => account.level === 'master');

    const newMasterAccounts = await mapSequential(masterAccounts, async (account) => {
      const masterSubAccounts = newSubAccounts.filter((sub) => sub.parentAccountNumber === account.accountNumber);

      const subAccountData = await Account.find({
        accountNumber: { $in: masterSubAccounts.map((sub) => sub.accountNumber) },
        site,
      })
        .session(session)
        .lean();

      return {
        ...account,
        site,
        category: (await categoryAccountService.findByCategoryID(account.categoryId)).id,
        subAccount: subAccountData.map((sub) => sub._id),
      };
    });

    await Account.create(newMasterAccounts, { session, ordered: true });

    return masterAccounts;
  } catch (error) {
    throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, error);
  }
};

/**
 * First regular (non opening-balance) active journal of the site, or null.
 * @param {string} site
 * @param {Object} [session]
 * @returns {Promise<{transactionDate: Date, transactionNumber: number}|null>}
 */
const findFirstRegularTransaction = async (site, session = null) =>
  JournalTransaction.findOne({
    site,
    deleted: false,
    status: 'ACTIVE',
    transactionType: { $ne: 'OPENING_BALANCE' },
  })
    .setOptions({ autopopulate: false })
    .sort({ transactionDate: 1 })
    .select('transactionDate transactionNumber')
    .session(session)
    .lean();

/**
 * Opening balance date rules: it cannot fall in a locked/closed accounting period, and it cannot be
 * later than the first regular transaction (otherwise that history would run without a starting balance).
 * @param {Date|string} date
 * @param {string} site
 * @param {Object} [session]
 * @throws {ApiError} 400
 */
const assertOpeningBalanceDate = async (date, site, session = null) => {
  const targetDate = moment(date).startOf('day').toDate();

  const period = await AccountingPeriod.findOne({
    site,
    isActive: true,
    deleted: false,
    startDate: { $lte: moment(date).endOf('day').toDate() },
    endDate: { $gte: targetDate },
  }).session(session);
  if (period) {
    const label = period.type === 'CLOSE' ? 'Tutup Buku' : 'Lock Period';
    throw new ApiError(httpStatus.BAD_REQUEST, `Tanggal saldo awal berada dalam periode ${label} (${period.name})`);
  }

  // books already closed up to a later date: an opening balance dated before that would rewrite closed history
  const closedPeriod = await AccountingPeriod.findOne({
    site,
    isActive: true,
    deleted: false,
    type: 'CLOSE',
    endDate: { $gte: targetDate },
  }).session(session);
  if (closedPeriod) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Tanggal saldo awal tidak boleh sebelum akhir periode Tutup Buku (${closedPeriod.name})`
    );
  }

  const firstTransaction = await findFirstRegularTransaction(site, session);
  if (firstTransaction && moment(firstTransaction.transactionDate).isBefore(targetDate)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Tanggal saldo awal tidak boleh setelah transaksi pertama (${moment(firstTransaction.transactionDate).format(
        'YYYY-MM-DD'
      )}, jurnal #${firstTransaction.transactionNumber})`
    );
  }
};

/**
 * Resolve the opening balance equity account from the account mapping.
 * @param {string} site
 * @param {Object} [session]
 * @returns {Promise<string>} account id
 */
const getOpeningBalanceEquityAccountId = async (site, session = null) => {
  const mapping = await AccountMapping.findOne({ site, key: 'opening_balance_equity' }).session(session);
  const accountId = mapping && mapping.account && (mapping.account._id || mapping.account);
  if (!accountId) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Akun Ekuitas Saldo Awal belum diatur pada Mapping Akun. Atur terlebih dahulu pada Pengaturan.'
    );
  }
  return accountId;
};

module.exports.getDraftCashAccount = async (filter) => {
  const draftAccount = await AccountDraft.findOne(filter);

  if (!draftAccount) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Draft account not found');
  }

  const savedAccounts = draftAccount.accounts || [];
  const allAccounts = await Account.find(
    { site: filter.site },
    'name accountNumber credit debit level subAccount isContra category'
  )
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'isDebit categoryID name', options: { autopopulate: false } })
    .lean();

  const joinedAccounts = allAccounts.map(({ subAccount, category, ...account }) => {
    const savedAccount = savedAccounts.find((saved) => saved.account._id.toString() === account._id.toString());
    // After publish the draft rows are cleared; the published balances live on the account (debit/credit snapshot)
    const publishedFallback = draftAccount.publishedDate ? account : null;
    return {
      ...account,
      isContra: !!account.isContra,
      categoryID: category ? category.categoryID : null,
      categoryName: category ? category.name : null,
      debit: savedAccount?.debit ?? publishedFallback?.debit ?? 0,
      credit: savedAccount?.credit ?? publishedFallback?.credit ?? 0,
      // normal balance side: the category side, flipped for a contra account (e.g. allowance for doubtful accounts)
      ...accountFlags({ level: account.level, subAccount, category, isContra: account.isContra }),
    };
  });

  // Total includes both draft-saved values and previously published account balances
  const firstTransaction = await findFirstRegularTransaction(filter.site);
  const totalDebit = joinedAccounts.reduce((a, b) => a + (b.debit || 0), 0);
  const totalCredit = joinedAccounts.reduce((a, b) => a + (b.credit || 0), 0);

  return {
    id: draftAccount.id,
    period: draftAccount.period,
    publishedDate: draftAccount.publishedDate,
    isPublished: !!draftAccount.publishedDate,
    totalDebit,
    totalCredit,
    // opening balance date must not be later than this (null when there are no regular transactions yet)
    firstTransactionDate: firstTransaction ? firstTransaction.transactionDate : null,
    accounts: joinedAccounts,
  };
};

module.exports.draftCashAccount = async ({ balances, period }, site, session = null) => {
  // Prevent drafting if opening balance has already been published
  const existingDraft = await AccountDraft.findOne({ site, deleted: false }).session(session);
  if (existingDraft && existingDraft.publishedDate) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Saldo awal sudah dipublish dan tidak dapat di-draft ulang');
  }

  await assertOpeningBalanceDate(period, site, session);

  const currentAccounts = await Account.find({ _id: { $in: balances.map(accountMap) }, site }, '_id')
    .session(session)
    .lean();
  if (currentAccounts.length !== balances.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid account data');
  }
  // a head account only sums its sub accounts: its opening balance is the total of the sub accounts
  await assertPostableAccounts(balances.filter((b) => (b.debit || 0) > 0 || (b.credit || 0) > 0).map(accountMap), {
    session,
  });

  if (!existingDraft) {
    const createdAccountDraft = new AccountDraft({ accounts: balances, period, site });
    return createdAccountDraft.save({ session });
  }

  existingDraft.accounts = balances;
  existingDraft.period = period;
  await existingDraft.save({ session });
  return existingDraft;
};

module.exports.resetDraftCashAccount = async (data, site) => {
  const deleteAccountDraft = await AccountDraft.delete({ period: data.period, site });

  return deleteAccountDraft;
};

/**
 * Publish or replace opening balances atomically. Empty balances may reset a published snapshot;
 * its audit records remain, while no empty replacement journal is created.
 * @param {Object} data balances and conversion period
 * @param {string} site
 * @param {string|null} userId
 * @returns {Promise<Array<Object>>} accounts included in the replacement
 */
module.exports.commitCashAccount = async ({ balances, period }, site, userId = null) => {
  // Validate before opening a transaction: unique accounts, non-negative, one side each
  const { lines: inputLines, difference } = buildOpeningBalanceLines(balances, { allowEmpty: true });

  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    // Check if already published
    const existingDraft = await AccountDraft.findOne({ site, deleted: false }).session(session);
    const isUpdate = !!(existingDraft && existingDraft.publishedDate);
    if (!isUpdate && inputLines.length === 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Saldo awal tidak boleh kosong');
    }

    await assertOpeningBalanceDate(period, site, session);

    // Any debit/credit difference goes to the opening balance equity account
    let lines = inputLines;
    if (difference !== 0) {
      const equityAccountId = await getOpeningBalanceEquityAccountId(site, session);
      lines = balanceWithEquity(inputLines, difference, equityAccountId);
    }

    const accountIds = lines.map((line) => line.account);
    const accounts = await Account.find({ _id: { $in: accountIds }, site }).session(session);

    if (accounts.length !== accountIds.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid account data');
    }
    if (accounts.some((account) => account.category?.isDebit === undefined)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun tidak memiliki tipe akun (debit/kredit)');
    }
    await assertPostableAccounts(accountIds, { session });

    // Republish: void the previous opening balance journal(s). The reversal restores account amounts,
    // so the new journal replaces the old balances instead of stacking on top of them.
    const previousJournals = await JournalTransaction.find({
      site,
      transactionType: 'OPENING_BALANCE',
      status: 'ACTIVE',
      deleted: false,
    })
      .setOptions({ autopopulate: false })
      .select('_id')
      .session(session)
      .lean();
    // sequential on purpose: reversals touch the same account documents
    // eslint-disable-next-line no-restricted-syntax
    for (const previous of previousJournals) {
      // eslint-disable-next-line no-await-in-loop
      await journal.service.voidJournalTransaction(previous._id, userId, { session, allowOpeningBalanceReset: true });
    }

    // Keep the debit/credit snapshot on the account; the amount itself is moved by the journal below
    await Account.updateMany({ site }, { $set: { debit: 0, credit: 0 } }, { session });
    if (lines.length)
      await Account.bulkWrite(
        lines.map((line) => ({
          updateOne: {
            filter: { _id: line.account, site },
            update: { $set: { debit: line.debit || 0, credit: line.credit || 0 } },
          },
        })),
        { session }
      );

    // One balanced journal for all accounts
    if (lines.length)
      await journal.service.createJournalTransaction(
        {
          transactionDate: period,
          transactionType: 'OPENING_BALANCE',
          isOpeningBalance: true,
          notes: 'Saldo awal',
          sourceType: 'OPENING_BALANCE',
          site,
          transactionDetail: lines.map((line) => ({
            ...line,
            description: 'Opening balance',
            transactionType: 'OPENING_BALANCE',
          })),
        },
        session,
        userId
      );

    // Unlock only accounts whose entire history consists of replaced opening balances.
    // Operational journals (including ordinary void/reversal history) still require a lock.
    const { detailIds } = await loadSupersededOpeningBalance(JournalTransaction, site, session);
    if (detailIds.length) {
      const affectedIds = await JournalTransactionDetail.distinct('account', {
        site,
        _id: { $in: detailIds },
      }).session(session);
      const usedIds = await JournalTransactionDetail.distinct('account', {
        site,
        account: { $in: affectedIds },
        ...postingFilter(detailIds),
      }).session(session);
      await Account.updateMany(
        { site, _id: { $in: affectedIds, $nin: usedIds }, amount: 0, debit: 0, credit: 0 },
        { $set: { isLocked: false } },
        { session }
      );
    }

    // Update or create initial balance draft
    let accountDraft = existingDraft;
    if (!accountDraft) {
      accountDraft = await module.exports.draftCashAccount({ balances, period }, site, session);
    }

    const publishedDate = moment().toDate();
    accountDraft.publishedDate = publishedDate;
    accountDraft.period = period;
    accountDraft.accounts = [];
    await accountDraft.save({ session });

    // Write audit log
    const logAction = isUpdate ? 'UPDATE' : 'PUBLISH';
    await AccountDraftLog.create(
      [
        {
          action: logAction,
          accountDraft: accountDraft._id,
          period,
          publishedDate,
          performedBy: userId,
          balances: lines,
          site,
        },
      ],
      { session }
    );

    logger.info(`Opening balance ${logAction === 'PUBLISH' ? 'published' : 'updated'}`, {
      site,
      period,
      performedBy: userId,
    });

    await session.commitTransaction();
    return accounts;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

module.exports.getAccountDraftLogs = async (site) => {
  return AccountDraftLog.find({ site })
    .setOptions({ autopopulate: false })
    .populate({ path: 'performedBy', select: 'name email' })
    .populate({ path: 'balances.account', select: 'name accountNumber', options: { autopopulate: false } })
    .sort({ createdAt: -1 });
};

/**
 * Update amount account and lock it after journal transaction
 * @param {Array<Object>} transactionDetail
 * @param {Object} [session]
 * @returns {Promise<void>}
 */
module.exports.journalUpdateAmountAccount = async (transactionDetail, session = null) => {
  // Lines on the same account are applied together: handling them in parallel let each line read the
  // same starting amount, so the last save won and the other lines were lost.
  const linesByAccount = new Map();
  transactionDetail.forEach((trans) => {
    // callers may pass a populated account (e.g. AccountMapping.account); String() of a document is not its id
    const accountId = (trans.account && trans.account._id) || trans.account;
    // Legacy journal details can have a missing/orphaned account. Keep their amounts in the journal (especially
    // when creating a reversal), but there is no account balance to update for a reference that is not an ObjectId.
    if (!mongoose.isValidObjectId(accountId)) return;
    const key = String(accountId);
    if (!linesByAccount.has(key)) linesByAccount.set(key, []);
    linesByAccount.get(key).push(trans);
  });

  // Guard every cash/bank outflow. The conditional update prevents concurrent journals from
  // spending the same balance; a read-then-check outside the update would allow an overdraft.
  const entries = [...linesByAccount.entries()];
  // eslint-disable-next-line no-restricted-syntax
  for (const [accountId, lines] of entries) {
    // eslint-disable-next-line no-await-in-loop
    const account = await Account.findById(accountId).session(session);
    if (account) {
      const { total } = applyLinesToAmount(lines, account, 0);
      // $inc so a journal saved at the same time on this account is not lost either
      const guard = account.isBankAndCash && total < 0 ? { amount: { $gte: -total } } : {};
      // eslint-disable-next-line no-await-in-loop
      const updated = await Account.findOneAndUpdate(
        { _id: account._id, ...guard },
        { $inc: { amount: total }, $set: { isLocked: true } }, // lock account once it has a journal transaction
        { new: true, session, autopopulate: false }
      );
      if (!updated && account.isBankAndCash && total < 0) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Saldo akun ${account.accountNumber} - ${account.name} tidak cukup untuk transaksi ini`
        );
      }

      // Attach the balance snapshot after each line to the transaction detail
      const { balances } = applyLinesToAmount(lines, account, (updated ? updated.amount : account.amount + total) - total);
      lines.forEach((trans, i) => {
        // eslint-disable-next-line no-param-reassign
        trans.balance = balances[i];
      });
    }
  }
};

module.exports.sumAmountByType = async (site, type) => {
  try {
    const result = await Account.aggregate([
      {
        $match: {
          site: new mongoose.Types.ObjectId(site),
          type,
        },
      },
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$amount' },
        },
      },
    ]);
    return result.length > 0 ? result[0].totalAmount : 0;
  } catch (err) {
    logger.error('Error calculating sum:', err);
    throw err;
  }
};

module.exports.getAccountsGroupedByCategory = async (filter) => {
  const { userId, userRoleIds } = filter;
  const siteId = filter.site;

  const accounts = await Account.find({
    $and: [
      { site: siteId, isArchived: { $ne: true } },
      {
        $or: [{ isAllUser: true }, { allowedUsers: userId }, { allowedRoles: { $in: userRoleIds } }],
      },
    ],
  }).sort({ accountNumber: 1 });
  const context = await loadBalanceContext(siteId);

  // Group by category
  const grouped = {};
  // eslint-disable-next-line no-restricted-syntax
  for (const account of accounts) {
    const catKey = account.category?.id || 'uncategorized';
    const catName = account.category?.name || 'Uncategorized';
    const catIsDebit = account.category?.isDebit ?? null;

    if (!grouped[catKey]) {
      grouped[catKey] = {
        categoryId: catKey,
        categoryName: catName,
        isDebit: catIsDebit,
        accounts: [],
      };
    }
    grouped[catKey].accounts.push({
      ...account.toJSON(),
      ...describeAccount(account.id, context, account.defaultTax || null),
    });
  }

  return Object.values(grouped);
};

/**
 * Archive or unarchive an account
 * @param {ObjectId} accountId
 * @param {boolean} isArchived
 * @returns {Promise<Account>}
 */
module.exports.archiveAccount = async (accountId, site) => {
  await runInTransaction(null, async (session) => {
    const account = await Account.findOne({ _id: accountId, site }).session(session);
    if (!account) throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
    if (account.isLocked) throw new ApiError(httpStatus.BAD_REQUEST, 'Akun yang ter-lock tidak dapat diarsipkan');
    if (!account.isArchived) {
      const child = await Account.findOne({
        site,
        deleted: false,
        $or: [{ headAccount: account._id }, { _id: { $in: account.subAccount || [] } }],
      })
        .setOptions({ autopopulate: false })
        .session(session);
      const references = await findReferencesTo([account._id], { session });
      const totals = await JournalTransactionDetail.aggregate([
        { $match: { account: account._id } },
        { $group: { _id: null, debit: { $sum: '$debit' }, credit: { $sum: '$credit' } } },
      ]).session(session);
      const total = totals[0] || {};
      const error = accountLifecycleError(
        { name: account.name },
        {
          action: 'diarsipkan',
          hasChildren: Boolean(child),
          balance: computeBalance(total.debit, total.credit, account),
          references: describeReferences(references.get(String(account._id)) || []),
        }
      );
      if (error) throw new ApiError(httpStatus.BAD_REQUEST, error);
    }
    account.isArchived = !account.isArchived;
    await account.save({ session });
  });
  const account = await Account.findOne({ _id: accountId, site });
  logger.info(`Account ${account.isArchived ? 'archived' : 'unarchived'}`, { accountId });
  return account;
};

module.exports.getAccountsFilteredByMappingCategory = async (siteId, category) => {
  // the mapping category (AR / AP) is the category id itself
  if (!['AR', 'AP'].includes(category)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid category, use AR or AP');
  }

  const categoryDoc = await CategoryAccount.findOne({ categoryID: category });
  if (!categoryDoc) {
    return [];
  }

  const accounts = await Account.find({
    site: siteId,
    category: categoryDoc.id,
    isArchived: { $ne: true },
    // a head account only groups its sub accounts
    level: { $ne: 'header' },
    'subAccount.0': { $exists: false },
  }).sort({ accountNumber: 1 });

  return accounts.map((account) => ({
    id: account.id,
    accountNumber: account.accountNumber,
    name: account.name,
    category,
  }));
};

/**
 * Accounts as a flat lookup list (dropdowns). Head accounts and petty cash accounts are left out by default: the
 * first cannot be posted to, the second only moves through the petty cash module.
 * @param {ObjectId} siteId
 * @param {Object} [options]
 * @param {'debit'|'credit'|'sales'|'purchase'|'inventory'|'receivable'|'tax_sales'|'tax_purchase'} [options.type]
 *   debit / credit: normal balance (a contra account is the opposite of its category);
 *   sales / purchase / inventory / receivable: categories a product account may use;
 *   tax_sales / tax_purchase: accounts a tax may use, the usual ones first with `isSuggested: true`
 * @param {boolean} [options.isBankAndCash]
 * @param {boolean} [options.excludeClearingAccounts] also excludes internal transit accounts
 * @param {boolean} [options.includePettyCashAccount]
 * @param {boolean} [options.includeHeadAccount]
 * @returns {Promise<Array<Object>>}
 */
module.exports.getSimpleAccounts = async (
  siteId,
  { type, isBankAndCash, includePettyCashAccount = false, includeHeadAccount = false, excludeClearingAccounts = false } = {}
) => {
  const query = { site: new mongoose.Types.ObjectId(siteId), isArchived: { $ne: true } };

  // Product types use the same category rules as product create/update (receivable = AR).
  // type fixed_asset / accumulated_depreciation / depreciation_expense: the same for the asset form
  const allowedCategories = (PRODUCT_ACCOUNT_RULES[type] || {}).categories || ASSET_ACCOUNT_CATEGORIES[type];
  if (allowedCategories) {
    const categories = await CategoryAccount.find({ categoryID: { $in: allowedCategories } }, { _id: 1 })
      .setOptions({ autopopulate: false })
      .lean();
    query.category = { $in: categories.map((c) => c._id) };
  }

  // type tax_sales / tax_purchase: every category except the ones a tax must not post to (see tax.rules.js)
  const isTaxType = Object.prototype.hasOwnProperty.call(TAX_ACCOUNT_TYPES, type);
  if (isTaxType) {
    const forbidden = await CategoryAccount.find(
      { categoryID: { $in: Object.keys(FORBIDDEN_TAX_ACCOUNT_CATEGORIES) } },
      { _id: 1 }
    )
      .setOptions({ autopopulate: false })
      .lean();
    query.category = { $nin: forbidden.map((c) => c._id) };
  }

  if (isBankAndCash !== undefined) {
    query.isBankAndCash = isBankAndCash;
  }
  if (!includeHeadAccount) {
    query.level = { $ne: 'header' };
    query['subAccount.0'] = { $exists: false };
  }
  if (!includePettyCashAccount) {
    const funds = await PettyCashFund.find({ site: siteId, status: { $ne: FUND_STATUS.CLOSED } }, { account: 1 }).lean();
    Object.assign(query, pettyCashAccountFilter({ fundAccountIds: funds.map((fund) => fund.account) }));
  }

  const accounts = await Account.find(query)
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'isDebit categoryID name', options: { autopopulate: false } })
    .sort({ accountNumber: 1 })
    .lean();

  let visibleAccounts = accounts;
  if (excludeClearingAccounts) {
    const saved = await CashFlowConfig.findOne({ site: siteId }).lean();
    const mappings = resolveMappings(accounts, saved?.entries);
    visibleAccounts = accounts.filter((account) => {
      const role = mappings.get(cashFlowAccountIdOf(account))?.role;
      return !isClearingAccount(account, role);
    });
  }

  if (isTaxType) {
    const rows = visibleAccounts.map((account) => ({
      id: account._id.toString(),
      name: account.name,
      accountNumber: account.accountNumber,
      type: getNormalBalance(account),
      normalBalance: getNormalBalance(account),
      isContra: account.isContra,
      categoryID: account.category ? account.category.categoryID : null,
      categoryName: account.category ? account.category.name : null,
      isSuggested: isSuggestedTaxCategory(type, account.category && account.category.categoryID),
      ...accountFlags(account),
    }));
    // stable sort: suggested accounts first, each group still by account number
    return [...rows.filter((a) => a.isSuggested), ...rows.filter((a) => !a.isSuggested)];
  }

  return (
    visibleAccounts
      .map((account) => ({
        id: account._id.toString(),
        name: account.name,
        accountNumber: account.accountNumber,
        // normal balance side: the category side, flipped for a contra account
        type: getNormalBalance(account),
        normalBalance: getNormalBalance(account),
        isContra: account.isContra,
        ...accountFlags(account),
      }))
      // debit / credit filter on the normal balance; the category types (sales, purchase, asset) were already applied in the query
      .filter((account) => !type || allowedCategories || account.type === type)
  );
};

/**
 * Get category info: possible sub-accounts, possible head accounts, suggested account number
 * @param {ObjectId} categoryId
 * @param {ObjectId} siteId
 * @param {ObjectId} [excludeAccountId] - account ID to exclude from results (for edit mode)
 * @returns {Promise<Object>}
 */
module.exports.getCategoryInfo = async (categoryId, siteId, excludeAccountId = null) => {
  const baseFilter = {
    category: categoryId,
    site: siteId,
    isLocked: false,
    isArchived: { $ne: true },
    deleted: false,
  };

  if (excludeAccountId) {
    baseFilter._id = { $ne: excludeAccountId };
  }

  // Possible sub-accounts: same category, not locked, currently at master level
  const possibleSubAccounts = await Account.find({
    ...baseFilter,
    level: 'master',
  })
    .setOptions({ autopopulate: false })
    .select('name accountNumber level')
    .sort({ accountNumber: 1 });

  // Possible head accounts: same category, not locked, at any level of the hierarchy (a sub account can hold sub
  // accounts too) as long as the result stays within MAX_ACCOUNT_DEPTH levels. Left out: the edited account and its
  // own sub accounts (cycle), accounts used somewhere (account mapping, tax, product...) or with journal history,
  // which must stay postable (same rules as `assertValidHead`).
  const headCandidates = await Account.find(baseFilter)
    .setOptions({ autopopulate: false })
    .select('name accountNumber level')
    .sort({ accountNumber: 1 });
  const candidateIds = headCandidates.map((account) => account._id);
  const [usedAccountIds, postedAccountIds, hierarchy] = await Promise.all([
    findReferencesTo(candidateIds),
    JournalTransactionDetail.distinct('account', { account: { $in: candidateIds } }),
    loadHierarchy(siteId),
  ]);
  const posted = new Set(postedAccountIds.map(String));
  const possibleHeadAccounts = headCandidates.filter(
    (account) =>
      !usedAccountIds.has(account.id) &&
      !posted.has(account.id) &&
      !checkHeadPlacement({ headId: account.id, movingId: excludeAccountId ? String(excludeAccountId) : null, ...hierarchy })
  );

  // Suggested account number: max account number in category + 1
  const maxAccountNumber = await Account.getMaxAccountNumber(categoryId, siteId);
  let suggestedAccountNumber = '1';
  if (maxAccountNumber) {
    // example account number is "1-10099" or 1100099, we want to parse the last part as integer and add 1
    const parsed = parseInt(maxAccountNumber.toString().split('-').slice(-1)[0], 10);
    if (!Number.isNaN(parsed)) {
      suggestedAccountNumber = (parsed + 1).toString();
    } else {
      suggestedAccountNumber = '1';
    }

    // If the max account number has a prefix (e.g. "1-10099"), we should keep the prefix in the suggested account number
    const prefix = maxAccountNumber.toString().split('-').slice(0, -1).join('-');
    if (prefix) {
      suggestedAccountNumber = `${prefix}-${suggestedAccountNumber}`;
    }
  }

  return {
    suggestedAccountNumber,
    possibleSubAccounts,
    possibleHeadAccounts,
  };
};

const yesNo = (value) => (value ? 'Ya' : 'Tidak');
const sheetFrom = (headers, rows, widths) => {
  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  worksheet['!cols'] = widths.map((wch) => ({ wch }));
  return worksheet;
};

/**
 * Export all accounts for a site as an XLSX buffer. The first columns are the same as the import template, so the
 * file can be imported again; the columns after them are information only.
 * @param {ObjectId} siteId
 * @returns {Promise<Buffer>}
 */
module.exports.exportAccounts = async (siteId) => {
  const [accounts, context] = await Promise.all([
    Account.find({ site: siteId })
      .setOptions({ autopopulate: false })
      .populate({ path: 'category', select: 'categoryID name isDebit', options: { autopopulate: false } })
      .sort({ accountNumber: 1 })
      .lean(),
    loadBalanceContext(siteId),
  ]);
  const headOf = new Map();
  accounts.forEach((head) => (head.subAccount || []).forEach((sub) => headOf.set(String(sub), head)));

  const rows = accounts.map((acc) => {
    const head = headOf.get(String(acc._id));
    const tax = acc.defaultTax ? context.taxes.get(String(acc.defaultTax)) : null;
    const balance = context.balances.get(String(acc._id));
    let accountType = 'Mandiri';
    if (isHeadAccount(acc)) accountType = 'Head';
    else if (head) accountType = 'Sub';
    return [
      acc.accountNumber,
      acc.name,
      acc.category?.categoryID || '',
      yesNo(acc.isContra),
      tax ? tax.name : '',
      acc.desc || '',
      head ? head.accountNumber : '',
      // information only
      acc.category?.name || '',
      accountType,
      getNormalBalance(acc) === NORMAL_BALANCE.DEBIT ? 'Debit' : 'Kredit',
      head ? head.name : '',
      yesNo(acc.isBankAndCash),
      yesNo(acc.isLocked),
      yesNo(acc.isArchived),
      balance ? balance.amount : 0,
    ];
  });
  const worksheet = sheetFrom(
    [
      ...IMPORT_HEADERS,
      'Category Name',
      'Account Type',
      'Normal Balance',
      'Head Account Name',
      'Kas & Bank',
      'Locked',
      'Archived',
      'Balance',
    ],
    rows,
    [20, 40, 14, 20, 28, 30, 20, 28, 14, 16, 36, 12, 10, 10, 18]
  );

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Accounts');

  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
};

/**
 * Generate the styled COA workbook with category/tax choices and eligible head accounts of the current site.
 * @param {ObjectId} site
 * @returns {Promise<Buffer>}
 */
module.exports.downloadImportTemplate = async (site) => {
  if (!site) throw new ApiError(httpStatus.BAD_REQUEST, 'ID site wajib diisi.');
  const [categories, taxes, accounts] = await Promise.all([
    CategoryAccount.find({}).setOptions({ autopopulate: false }).sort({ categoryID: 1 }).lean(),
    Tax.find({ site }, 'name taxCode').setOptions({ autopopulate: false }).sort({ name: 1 }).lean(),
    Account.find({ site }, 'accountNumber name category subAccount isArchived')
      .setOptions({ autopopulate: false })
      .sort({ accountNumber: 1 })
      .lean(),
  ]);
  const categoriesById = new Map(categories.map((category) => [idOf(category), category]));
  // Every active account is listed as a reference; only some of them may become a parent.
  const activeAccounts = accounts.filter((account) => !account.isArchived && categoriesById.has(idOf(account.category)));
  let referenceAccounts = [];
  if (activeAccounts.length) {
    const activeIds = activeAccounts.map((account) => account._id);
    const [usedAccounts, postedIds] = await Promise.all([
      findReferencesTo(activeIds),
      JournalTransactionDetail.distinct('account', { account: { $in: activeIds } }),
    ]);
    const posted = new Set(postedIds.map(String));
    const hierarchy = { childrenOf: buildAccountTree(accounts).childrenOf, headOf: buildHeadOf(accounts) };
    referenceAccounts = activeAccounts.map((account) => {
      const id = idOf(account);
      const references = usedAccounts.get(id) || [];
      const reasons = [];
      if (references.length) reasons.push(`Dipakai ${describeReferences(references)}`);
      if (posted.has(id)) reasons.push('Sudah diposting');
      if (checkHeadPlacement({ headId: id, ...hierarchy })) reasons.push(`Melebihi ${MAX_ACCOUNT_DEPTH} level`);
      return {
        ...account,
        category: categoriesById.get(idOf(account.category)),
        canBeHead: !reasons.length,
        headBlockReason: reasons.join('. '),
      };
    });
  }
  return createTemplateWorkbook(categories, taxes, referenceAccounts).xlsx.writeBuffer();
};

/** Read-only reset preflight, scoped to the same site used by the reset transaction. */
module.exports.getAccountResetStatus = async (site, session = null) => {
  if (!site) throw new ApiError(httpStatus.BAD_REQUEST, 'Site ID is required');
  const filter = { site, deleted: false };
  const header = await JournalTransaction.findOne(filter).setOptions({ autopopulate: false }).select('_id').session(session);
  const detail = header
    ? null
    : await JournalTransactionDetail.findOne(filter).setOptions({ autopopulate: false }).select('_id').session(session);
  const canReset = !header && !detail;
  return {
    canReset,
    reason: canReset
      ? null
      : 'Site ini sudah memiliki transaksi jurnal. Atur ulang akun hanya tersedia sebelum ada transaksi jurnal.',
  };
};

/**
 * Reset all accounts to default accounts from migration data
 * - Only allowed if no journal transactions exist
 * - Deletes all non-default accounts
 * - Re-creates default accounts
 * @param {ObjectId} site
 * @returns {Promise<Object>}
 */
module.exports.resetAccount = async (site) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    // Recheck even after a successful preflight; a different site's journal must never block this reset.
    const status = await module.exports.getAccountResetStatus(site, session);
    if (!status.canReset) throw new ApiError(httpStatus.BAD_REQUEST, status.reason);

    // Get all existing accounts for the site
    const existingAccounts = await Account.find({ site, deleted: false }).session(session).lean();

    // Get default account numbers from migration data
    const defaultAccountNumbers = accountList.map((acc) => acc.accountNumber);

    // Find non-default accounts to delete
    const accountsToDelete = existingAccounts.filter((acc) => !defaultAccountNumbers.includes(acc.accountNumber));

    // Delete non-default accounts
    if (accountsToDelete.length > 0) {
      const idsToDelete = accountsToDelete.map((acc) => acc._id.toString());
      await Account.updateMany({ _id: { $in: idsToDelete } }, { deleted: true, deletedAt: new Date() }, { session });
    }

    // Remove non-default accounts from AccountDraft
    const accountDraft = await AccountDraft.findOne({ site, deleted: false }).session(session);
    if (accountDraft && accountsToDelete.length > 0) {
      const idsToDelete = accountsToDelete.map((acc) => acc._id.toString());
      accountDraft.accounts = accountDraft.accounts.filter((item) => !idsToDelete.includes(item.account._id.toString()));
      await accountDraft.save({ session });
    }

    // Restore deleted default accounts
    const deletedDefaultAccounts = await Account.find({
      site,
      accountNumber: { $in: defaultAccountNumbers },
      deleted: true,
    })
      .session(session)
      .lean();

    if (deletedDefaultAccounts.length > 0) {
      const idsToRestore = deletedDefaultAccounts.map((acc) => acc._id);
      await Account.updateMany({ _id: { $in: idsToRestore } }, { deleted: false, deletedAt: null }, { session });
    }

    // Check if default accounts exist, if not, create them
    const existingDefaultAccounts = await Account.find({
      site,
      accountNumber: { $in: defaultAccountNumbers },
      deleted: false,
    })
      .session(session)
      .lean();

    const existingDefaultAccountNumbers = existingDefaultAccounts.map((acc) => acc.accountNumber);
    const missingDefaultAccounts = accountList.filter((acc) => !existingDefaultAccountNumbers.includes(acc.accountNumber));

    // Create missing default accounts
    if (missingDefaultAccounts.length > 0) {
      await module.exports.migrateAccount(site, session);
    }

    logger.info('Accounts reset to default', { site, deletedCount: accountsToDelete.length });

    await session.commitTransaction();

    return {
      message: 'Akun berhasil direset ke default',
      deletedAccountsCount: accountsToDelete.length,
      restoredAccountsCount: deletedDefaultAccounts.length,
      createdAccountsCount: missingDefaultAccounts.length,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};
