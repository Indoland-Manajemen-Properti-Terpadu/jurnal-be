/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const moment = require('moment');
const XLSX = require('xlsx');
const { groupBy } = require('lodash');
const { default: mongoose } = require('mongoose');

const { Account } = require('./account.model');
const { canUserAccessAccount } = require('./account.access');
const ApiError = require('../../utils/ApiError');
const { AccountDraft } = require('./accountDraft.model');
const { AccountDraftLog } = require('./accountDraftLog.model');
const { idMap, accountMap } = require('../../utils/arrayMap');
const { removeFile } = require('../../utils/multer');
const categoryAccountService = require('../categoryAccount/categoryAccount.service'); // temporary
const accountList = require('../../models/migrations/account_migrations_data.json');
const journal = require('../journal');
const logger = require('../../config/logger');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');

const { buildOpeningBalanceLines, balanceWithEquity } = require('./openingBalance.util');
const { AccountingPeriod } = require('../accountingPeriod/accountingPeriod.model');
const { AccountMapping } = require('../setting/setting.model');

const { JournalTransactionDetail } = journal.modelDetail;
const { JournalTransaction } = journal.model;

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
    // Get all sub-account IDs from master accounts
    const allSubAccountIds = results
      .filter((acc) => acc.subAccount && acc.subAccount.length > 0)
      .flatMap((acc) => acc.subAccount.map((sub) => (sub._id || sub).toString()));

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
          // If this is a master account, filter its sub-accounts
          if (account.subAccount && account.subAccount.length > 0) {
            account.subAccount = account.subAccount.filter((sub) => !archivedSubIdSet.has((sub._id || sub).toString()));
          }
          return account;
        });
    }
  }

  // A sub account restricted to certain users/roles must not show up under its header for everyone else
  results = results.map((account) => {
    if (account.subAccount && account.subAccount.length > 0) {
      account.subAccount = account.subAccount.filter((sub) => canUserAccessAccount(sub, req.user.id, userRoleIds));
    }
    return account;
  });

  if (results.length > 0) {
    const transactions = groupBy(
      await JournalTransactionDetail.find({
        account: { $in: results.map(idMap) },
      }),
      'account.id'
    );

    if (Object.keys(transactions).length > 0) {
      return {
        results: results.map((account) => {
          const trans = transactions[account.id] || [];
          const { credit, debit } = trans
            .map((e) => ({ credit: e.credit || 0, debit: e.debit || 0 }))
            .reduce((a, b) => ({ credit: a.credit + b.credit, debit: a.debit + b.debit }), { credit: 0, debit: 0 });
          let amount = 0;
          if (account.category.isDebit) {
            amount = account.isContra ? credit - debit : debit - credit;
          } else {
            amount = account.isContra ? debit - credit : credit - debit;
          }
          return {
            ...account.toJSON(),
            amount,
          };
        }),
      };
    }
  }

  return { results };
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
  const header = await Account.findOne({ subAccount: account._id, site })
    .setOptions({ autopopulate: false })
    .select('name accountNumber level');

  return {
    ...account.toJSON(),
    headerAccount: header ? { id: header.id, name: header.name, accountNumber: header.accountNumber } : null,
  };
};

/**
 * Update account by id
 * @param {ObjectId} accountId
 * @param {Object} updateBody
 * @param {ObjectId} site
 * @returns {Promise<Account>}
 */
module.exports.updateAccountById = async (accountId, updateBody, site) => {
  const account = await Account.findOne({ _id: accountId, site });
  if (!account) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
  }
  if (account.isLocked) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun yang ter-lock tidak dapat diubah');
  }
  if (updateBody.accountNumber && (await Account.isAccountNumberExist(updateBody.accountNumber, account.site, accountId))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account number already taken');
  }
  Object.assign(account, updateBody);
  // a header account (one that has sub accounts) is always open to everyone
  if (account.subAccount && account.subAccount.length > 0) {
    account.isAllUser = true;
    account.allowedUsers = [];
    account.allowedRoles = [];
  }
  await account.save();
  return account;
};

/**
 * Insert sub account into master account
 * @param {ObjectId} subAccountId
 * @param {ObjectId} masterId
 * @param {ObjectId} site
 * @returns {Promise<Account>}
 */
const insertIntoSubAccountMaster = async (subAccountId, masterId, site) => {
  const masterAccount = await Account.findOne({ _id: masterId, site });
  const subAccount = [...masterAccount.subAccount, subAccountId];
  // becoming a header makes the account open to everyone, even if it was restricted while standalone
  const updateMaster = await Account.findOneAndUpdate(
    { _id: masterId, site },
    { subAccount, isAllUser: true, allowedUsers: [], allowedRoles: [] }
  );

  return updateMaster;
};

const createSubAccount = async (requestBody) => {
  const headAccount = await Account.findOne({ _id: requestBody.headAccountId, site: requestBody.site });
  if (!headAccount) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Head Account not found');
  }

  const createdAccount = await Account.create({
    ...requestBody,
    level: 'sub',
  });
  await insertIntoSubAccountMaster(createdAccount.id, requestBody.headAccountId, requestBody.site);
  return createdAccount;
};

const createHeadAccount = async (requestBody) => {
  const subAccount = await Account.findOne({ _id: requestBody.subAccountId, site: requestBody.site });
  if (!subAccount) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sub Account not found');
  }

  // Make sure sub account id is not in any master account subAccount
  const masterAccount = await Account.findOne({ subAccount: requestBody.subAccountId, site: requestBody.site });
  if (masterAccount) {
    masterAccount.subAccount = masterAccount.subAccount.filter((id) => id.toString() !== requestBody.subAccountId);
    await masterAccount.save();

    logger.info(`Sub account ${requestBody.subAccountId} removed from master account ${masterAccount.id}`);
  }

  const createdAccount = await Account.create({
    ...requestBody,
    level: 'master',
    subAccount: [requestBody.subAccountId],
    isAllUser: true,
    allowedUsers: [],
    allowedRoles: [],
  });

  // Make sure sub account level is sub
  await Account.findOneAndUpdate({ _id: requestBody.subAccountId, site: requestBody.site }, { level: 'sub' });

  return createdAccount;
};

module.exports.createAccount = async (requestBody) => {
  if (requestBody.accountNumber && (await Account.isAccountNumberExist(requestBody.accountNumber, requestBody.site))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account Number already registered!');
  }

  if (requestBody.headAccountId) {
    return createSubAccount(requestBody);
  }

  if (requestBody.subAccountId) {
    return createHeadAccount(requestBody);
  }

  const createdAccount = await Account.create(requestBody);

  const accountDraftExist = await AccountDraft.findOne({ site: requestBody.site, deleted: false });
  if (accountDraftExist) {
    accountDraftExist.accounts = [
      ...accountDraftExist.accounts,
      {
        account: createdAccount.id,
        debit: 0,
        credit: 0,
      },
    ];
    accountDraftExist.save();
  }

  return createdAccount;
};

/**
 * Delete accounts by ids
 * - Accounts must not have journal transaction history
 * - Accounts must not be locked
 * - If a master/header account is deleted, all sub-accounts are deleted too
 *   (unless a sub-account has journal history — in that case the whole operation is blocked)
 * @param {ObjectId[]} accountIds
 * @param {ObjectId} site
 * @returns {Promise<void>}
 */
module.exports.deleteAccountByIds = async (accountIds, site) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const accounts = await Account.find({ _id: { $in: accountIds }, site }).session(session);

    // Collect all IDs to delete (including sub-accounts of master accounts)
    const allIdsToDelete = [...accountIds];

    await Promise.all(
      accounts.map(async (account) => {
        if (account.isLocked) {
          throw new ApiError(httpStatus.BAD_REQUEST, `Akun "${account.name}" ter-lock dan tidak dapat dihapus`);
        }

        // Check if this account has journal transaction history
        const hasJournal = await JournalTransactionDetail.findOne({ account: account._id }).session(session);
        if (hasJournal) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            `Akun "${account.name}" memiliki riwayat jurnal transaksi dan tidak dapat dihapus`
          );
        }

        // Collect sub-accounts for master/header accounts
        if (account.subAccount && account.subAccount.length > 0) {
          const subIds = account.subAccount.map((s) => (s._id || s).toString());
          await Promise.all(
            subIds.map(async (subId) => {
              const subAccount = await Account.findOne({ _id: subId, site }).session(session);
              if (!subAccount) return;

              if (subAccount.isLocked) {
                throw new ApiError(
                  httpStatus.BAD_REQUEST,
                  `Sub-akun "${subAccount.name}" ter-lock sehingga akun induk tidak dapat dihapus`
                );
              }

              const subHasJournal = await JournalTransactionDetail.findOne({ account: subAccount._id }).session(session);
              if (subHasJournal) {
                throw new ApiError(
                  httpStatus.BAD_REQUEST,
                  `Sub-akun "${subAccount.name}" memiliki riwayat jurnal transaksi sehingga akun induk tidak dapat dihapus`
                );
              }

              if (!allIdsToDelete.includes(subId)) {
                allIdsToDelete.push(subId);
              }
            })
          );
        }
      })
    );

    // Remove from AccountDraft
    const accountDraftF = await AccountDraft.findOne({ site }).session(session);
    if (accountDraftF) {
      accountDraftF.accounts = accountDraftF.accounts.filter(
        (item) => !allIdsToDelete.includes(item.account._id.toString())
      );
      await accountDraftF.save({ session });
    }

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

module.exports.importAccount = async (file, site) => {
  const correctData = [];
  const wrongData = [];
  const data = [];
  const wrongMessages = [];

  try {
    if (!file) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'File is required', true);
    }

    const workbook = XLSX.readFile(file.path);
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];

    const jsonData = XLSX.utils.sheet_to_json(sheet, { header: 1 });
    const excelData = jsonData.slice(1);

    const transformedData = excelData.map((row, i) => ({
      id: i,
      accountNumber: row[0].toString(),
      name: row[1],
      categoryID: row[2],
      amount: row[3],
      category: null,
      categoryName: null,
    }));

    await Promise.all(
      transformedData.map(async (item, i) => {
        const row = i + 1;
        const findAccount = await Account.findOne({
          $and: [{ site }, { $or: [{ accountNumber: item.accountNumber }, { name: item.name }] }],
        });

        // Initialize index in wrongData
        const indexInWrongData = wrongData.findIndex((idx) => idx.id === item.id);

        // Initialize error messages array for the item
        const errorMessages = [];
        const errorItem = [];

        // If account amount is 0, it's invalid, add error message
        if (item.amount <= 0) {
          errorMessages.push(`Row ${row}, Account balance cannot be below 1`);
          errorItem.push('amount');
        }

        // Check if the category is exist
        const findCategory = await categoryAccountService.findByCategoryID(item.categoryID);
        const categoryName = findCategory?.name || null;
        const categoryId = findCategory?.id || null;

        if (!findCategory) {
          errorMessages.push(`Row ${row}, Category is not exist`);
          errorItem.push('categoryID');
        }

        // Check if the account already exists in the database
        if (findAccount) {
          if (Number(findAccount.accountNumber) === Number(item.accountNumber)) {
            errorMessages.push(`Row ${row}, Account number has been registered`);
            errorItem.push('accountNumber');
          }
          if (findAccount.name === item.name) {
            errorMessages.push(`Row ${row}, Account name has been registered`);
            errorItem.push('name');
          }
        }

        // If there are error messages, handle wrongData
        if (errorMessages.length > 0) {
          // If the item is already in wrongData, append the new error messages
          if (indexInWrongData !== -1) {
            wrongData[indexInWrongData].errorMessages.push(...errorMessages);
          } else {
            // Otherwise, add the item with its error messages to wrongData
            wrongData.push({
              item: { ...item, category: categoryId, categoryName },
              errorItem,
            });
          }
        } else {
          // If no errors, push the item to correctData
          correctData.push(item);
        }
        wrongMessages.push(errorMessages);
      })
    );
    data.push({ totalData: transformedData });
    data.push({ correctData });
    data.push({ wrongData });
    data.push({ wrongMessages });

    removeFile(file.path);

    return data;
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR);
  }
};

module.exports.confirmImportAccount = async (data, site) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    await Promise.all(
      data.map(async (item) => {
        const body = { ...item, site };
        return module.exports.createAccount(body);
      })
    );

    await session.commitTransaction();
    return data;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

module.exports.migrateAccount = async (site, session = null) => {
  try {
    const subAccounts = accountList.filter((account) => account.level === 'sub');

    const newSubAccounts = await Promise.all(
      subAccounts.map(async (account) => ({
        ...account,
        site,
        category: (await categoryAccountService.findByCategoryID(account.categoryId)).id,
      }))
    );

    await Account.create(newSubAccounts, { session, ordered: true });

    const masterAccounts = accountList.filter((account) => account.level === 'master');

    const newMasterAccounts = await Promise.all(
      masterAccounts.map(async (account) => {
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
      })
    );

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
  const allAccounts = await Account.find({ site: filter.site }, 'name accountNumber credit debit level')
    .setOptions({ autopopulate: false })
    .lean();

  const joinedAccounts = allAccounts.map((account) => {
    const savedAccount = savedAccounts.find((saved) => saved.account._id.toString() === account._id.toString());
    // After publish the draft rows are cleared; the published balances live on the account (debit/credit snapshot)
    const publishedFallback = draftAccount.publishedDate ? account : null;
    return {
      ...account,
      debit: savedAccount?.debit ?? publishedFallback?.debit ?? 0,
      credit: savedAccount?.credit ?? publishedFallback?.credit ?? 0,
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

module.exports.commitCashAccount = async ({ balances, period }, site, userId = null) => {
  // Validate before opening a transaction: unique accounts, non-negative, one side each
  const { lines: inputLines, difference } = buildOpeningBalanceLines(balances);

  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    // Check if already published
    const existingDraft = await AccountDraft.findOne({ site, deleted: false }).session(session);
    const isUpdate = !!(existingDraft && existingDraft.publishedDate);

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
      await journal.service.voidJournalTransaction(previous._id, userId, { session });
    }

    // Keep the debit/credit snapshot on the account; the amount itself is moved by the journal below
    await Account.updateMany({ site }, { $set: { debit: 0, credit: 0 } }, { session });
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
    await journal.service.createJournalTransaction(
      {
        transactionDate: period,
        transactionType: 'OPENING_BALANCE',
        isOpeningBalance: true,
        notes: 'Saldo awal',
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
  await Promise.all(
    transactionDetail.map(async (trans) => {
      const account = await Account.findById(trans.account).session(session);
      if (!account) return;

      const isDebit = account.category?.isDebit ?? true;
      const isContra = account.isContra || false;

      const debit = trans.debit || 0;
      const credit = trans.credit || 0;

      let impact = 0;
      if (isDebit) {
        impact = isContra ? credit - debit : debit - credit;
      } else {
        impact = isContra ? debit - credit : credit - debit;
      }

      account.amount += impact;

      // Attach the new balance snapshot to the transaction detail
      trans.balance = account.amount;

      // Lock account once it has a journal transaction
      account.isLocked = true;

      await account.save({ session });
    })
  );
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
    grouped[catKey].accounts.push(account.toJSON());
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
  const account = await Account.findOne({ _id: accountId, site });
  if (!account) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
  }
  if (account.isLocked) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun yang ter-lock tidak dapat di-archive');
  }

  account.isArchived = !account.isArchived;
  await account.save();

  logger.info(`Account ${account.isArchived ? 'archived' : 'unarchived'}`, { accountId });
  return account;
};

module.exports.getAccountsFilteredByMappingCategory = async (siteId, category) => {
  const mapping = {
    AR: 'AP',
    AP: 'AH',
  };

  const categoryId = mapping[category];
  if (!categoryId) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid category, use AR or AP');
  }

  const categoryDoc = await CategoryAccount.findOne({ categoryID: categoryId });
  if (!categoryDoc) {
    return [];
  }

  const accounts = await Account.find({
    site: siteId,
    category: categoryDoc.id,
    isArchived: { $ne: true },
  }).sort({ accountNumber: 1 });

  return accounts.map((account) => ({
    id: account.id,
    accountNumber: account.accountNumber,
    name: account.name,
    category,
  }));
};

module.exports.getSimpleAccounts = async (siteId, filterType, isBankAndCash) => {
  const query = { site: new mongoose.Types.ObjectId(siteId), isArchived: { $ne: true } };

  if (filterType === 'debit' || filterType === 'credit') {
    const isDebit = filterType === 'debit';
    const categories = await CategoryAccount.find({ isDebit }, '_id');
    const categoryIds = categories.map((c) => c._id);
    query.category = { $in: categoryIds };
  }

  if (isBankAndCash !== undefined) {
    query.isBankAndCash = isBankAndCash;
  }

  const accounts = await Account.find(query)
    .populate({ path: 'category', select: 'isDebit' })
    .sort({ accountNumber: 1 })
    .lean();

  return accounts.map((account) => ({
    id: account._id.toString(),
    name: account.name,
    accountNumber: account.accountNumber,
    type: account.category?.isDebit ? 'debit' : 'credit',
    isContra: account.isContra,
  }));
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

  // Possible head accounts: same category, not locked, currently at master or header level
  const possibleHeadAccounts = await Account.find({
    ...baseFilter,
    level: { $in: ['master', 'header'] },
  })
    .setOptions({ autopopulate: false })
    .select('name accountNumber level')
    .sort({ accountNumber: 1 });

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

/**
 * Export all accounts for a site as an XLSX buffer
 * @param {ObjectId} siteId
 * @returns {Promise<Buffer>}
 */
module.exports.exportAccounts = async (siteId) => {
  const accounts = await Account.find({ site: siteId })
    .setOptions({ autopopulate: false })
    .populate('category', 'categoryID name')
    .sort({ accountNumber: 1 })
    .lean();

  const rows = accounts.map((acc) => ({
    accountNumber: acc.accountNumber,
    name: acc.name,
    categoryID: acc.category?.categoryID || '',
    amount: acc.amount || 0,
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows, {
    header: ['accountNumber', 'name', 'categoryID', 'amount'],
  });

  worksheet['!cols'] = [{ wch: 20 }, { wch: 40 }, { wch: 15 }, { wch: 15 }];

  // Add header row labels
  worksheet.A1 = { v: 'Account Number', t: 's' };
  worksheet.B1 = { v: 'Account Name', t: 's' };
  worksheet.C1 = { v: 'Category ID', t: 's' };
  worksheet.D1 = { v: 'Amount', t: 's' };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Accounts');

  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
};

/**
 * Generate and return a download template for account import as an XLSX buffer
 * @returns {Buffer}
 */
module.exports.downloadImportTemplate = () => {
  const templateData = [
    {
      accountNumber: '1101',
      name: 'Kas Besar',
      categoryID: '1',
      amount: 1000000,
    },
  ];

  const worksheet = XLSX.utils.json_to_sheet(templateData, {
    header: ['accountNumber', 'name', 'categoryID', 'amount'],
  });

  worksheet['!cols'] = [{ wch: 20 }, { wch: 40 }, { wch: 15 }, { wch: 15 }];

  worksheet.A1 = { v: 'Account Number', t: 's' };
  worksheet.B1 = { v: 'Account Name', t: 's' };
  worksheet.C1 = { v: 'Category ID', t: 's' };
  worksheet.D1 = { v: 'Amount', t: 's' };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Template');

  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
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
    // Check if there are any journal transactions
    const hasJournalTransactions = await JournalTransactionDetail.findOne().session(session);

    if (hasJournalTransactions) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Tidak dapat mereset akun karena sudah ada transaksi jurnal. Hapus semua transaksi terlebih dahulu.'
      );
    }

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
