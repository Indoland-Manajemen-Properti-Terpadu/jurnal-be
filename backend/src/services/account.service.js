const httpStatus = require('http-status');
const { Account } = require('../models');
const ApiError = require('../utils/ApiError');
const { filter } = require('compression');
const accountList = require('../models/migrations/account_migrations_data.json');
const generalLedgerAccountService = require('./generalLedgerAccount.service');
const generalLedgerService = require('./generalLedger.service');
const catchAsync = require('../utils/catchAsync');

/**
 * Create a site
 * @param {Object} body
 */

const getAccounts = async (filter, req) => {
  const userRoleIds = req.user.accessRole.map((role) => role.id);

  const options = {
    page: req.query.page || 1, // Current page, default is 1
    limit: req.query.limit || 10, // Number of accounts per page, default is 10
  };
  const accounts = await Account.paginate(
    {
      $and: [
        filter, // Apply any additional filters
        {
          $or: [
            { isAllUser: true }, // Public accounts accessible by all
            { allowedUsers: req.user.id }, // Private accounts accessible by this account
            { allowedRoles: { $in: userRoleIds } }, // Private roles accessible by this account
          ],
        },
      ],
    },
    options
  );

  return accounts;
};

const getAccount = async (id) => {
  const account = await Account.findById(id);

  return account;
};

const createAccount = async (body) => {
  // if (body.accountNumber && (await Account.isAccountNumberExist(body.accountNumber))) {
  //   throw new ApiError(httpStatus.BAD_REQUEST, 'Account Number already registered!');
  // }

  const createAccount = await Account.create(body);

  if (body.headAccountId) {
    await createSubAccount(createAccount, body);
  }

  if (body.subAccountId) {
    await createheadAccount(createAccount, body);
  }

  return createAccount;
};

const createheadAccount = async (createAccount, body) => {
  // Update the slave
  const findAccount = await Account.findById(body.subAccountId);

  if (findAccount.headAccount) {
    const filter = { _id: body.subAccountId };
    const update = { level: 'slave' };
    await Account.findOneAndUpdate(filter, update);
  }

  createAccount.level = 'slave';
  createAccount.headAccount = body.subAccountId;
  createAccount.save();
  // Update the master
  await insertIntoSubAccountMaster(createAccount.id, body.subAccountId);

  return true;
};

// Fungsi untuk menambahkan Account yang baru dibuat untuk dimasukan
// kedalam subaccount di masternya
const insertIntoSubAccountMaster = async (slaveId, masterId) => {
  const masterAccount = await Account.findById(masterId);
  const subAccount = [...masterAccount.subAccount, slaveId];
  const updateMaster = await Account.findOneAndUpdate({ _id: masterId }, { subAccount });

  return updateMaster;
};

const createSubAccount = async (createAccount, body) => {
  body.headAccountId.map(async (item) => {
    const findAccount = await Account.findById(item);
    if (!findAccount.headAccount) {
      const filter = { _id: item };
      const update = { headAccount: createAccount.id, level: 'slave' };
      await Account.findOneAndUpdate(filter, update);
      await insertIntoSubAccountMaster(item, createAccount.id);
    }
  });
};

/**
 * Update user by id
 * @param {ObjectId} id
 * @returns {Promise<Account>}
 */
const getAccountById = async (id) => {
  const account = await Account.findById(id);
  const ga = await generalLedgerAccountService.getDataId(id);
  const gl = await generalLedgerService.getGeneralLedger(ga);
  account.journals = gl;
  return account;
};

/**
 * Update user by id
 * @param {ObjectId} accountId
 * @param {Object} updateBody
 * @returns {Promise<Account>}
 */
const updateAccountById = async (accountId, updateBody) => {
  const account = await getAccountById(accountId);
  if (!account) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
  }
  if (updateBody.accountNumber && (await Account.isAccountNumberExist(updateBody.accountNumber, accountId))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account number already taken');
  }
  Object.assign(account, updateBody);
  await account.save();
  return account;
};

/**
 * Delete user by id
 * @param {ObjectId} accountId
 * @returns {Promise<Account>}
 */
const deleteAccountById = async (accountId) => {
  const account = await getAccountById(accountId);
  if (!account) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
  }
  await account.delete();
  return account;
};

/**
 * Delete user by id
 * @param {ObjectId[]} accountIds
 * @returns {Promise<Account>}
 */
const deleteAccountByIds = async (accountIds) => {
  const accounts = await Account.delete({ _id: { $in: accountIds } });
  return accounts;
};

const removeSubAccountKey = async (accounts) => {
  return accounts.map((account) => {
    let { subAccount, ...rest } = account;
    return rest;
  });
};

const migrateAccount = async (site) => {
  try {
    const subAccountAccNumber = accountList.filter((val) => val.subAccount);
    const deletedSubAccount = await removeSubAccountKey(accountList);
    const newAccountList = deletedSubAccount.map((acc) => ({
      ...acc,
      site: site,
    }));

    await Account.create(newAccountList);

    subAccountAccNumber.map(async (master) => {
      master.subAccount.map(async (sub) => {
        const accountSlaveF = await Account.findOne({ accountNumber: sub });
        const accountMasterF = await Account.findOneAndUpdate(
          { accountNumber: master.accountNumber },
          { $addToSet: { subAccount: accountSlaveF.id } },
          { new: true }
        );
      });
    });
    return newAccountList;
  } catch (error) {
    throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, error);
  }
};

const setStartAmount = async (data) => {
  try {
    data.accounts.map(async (item) => {
      let option;
      if (item.debit) {
        option = { draftAmount: item.debit };
      } else {
        option = { draftAmount: 0 - item.credit };
      }
      option = { ...option, isPublished: false, amountPeriod: data.amountPeriod };
      await Account.findOneAndUpdate({ _id: item.id }, option);
    });
    return httpStatus.OK;
  } catch (error) {
    throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, error);
  }
};

const saveStartAmount = async (filter) => {
  try {
    const accounts = await Account.where(filter);
    accounts.map(async (account) => {
      account.amount = account.draftAmount;
      account.isPublished = true;
      account.draftAmount = 0;
      await account.save();
    });
    return accounts;
  } catch (error) {
    throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, error);
  }
};

module.exports = {
  getAccounts,
  createAccount,
  getAccountById,
  updateAccountById,
  deleteAccountById,
  deleteAccountByIds,
  migrateAccount,
  setStartAmount,
  saveStartAmount,
};
