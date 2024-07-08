const httpStatus = require('http-status');
const { Account } = require('../models');
const ApiError = require('../utils/ApiError');
const { filter } = require('compression');

/**
 * Create a site
 * @param {Object} body
 */

const getAccounts = async (filter, options) => {
  const accounts = await Account.where('level', 'master');

  let resp = accounts;

  return resp;
};

const createAccount = async (body) => {
  // if (body.accountNumber && (await Account.isAccountNumberExist(body.accountNumber))) {
  //   throw new ApiError(httpStatus.BAD_REQUEST, 'Account Number already registered!');
  // }

  const createAccount = await Account.create(body);

  if (body.headAccount) {
    await createheadAccount(createAccount, body);
  }

  if (body.subAccount) {
    await createSubAccount(createAccount, body);
  }

  return createAccount;
};

const createheadAccount = async (createAccount, body) => {
  // Update the slave
  const filter = { _id: createAccount.id };
  const update = { level: 'slave' };
  const updateSlaveAccount = await Account.findOneAndUpdate(filter, update);

  // Update the master
  await insertIntoSubAccountMaster(body.headAccount, createAccount.id);

  return updateSlaveAccount;
};

const createSubAccount = async (createAccount, body) => {
  body.subAccount.map(async (item) => {
    const findAccount = await Account.findById(item);
    if (!findAccount.headAccount) {
      const filter = { _id: item };
      const update = { headAccount: createAccount.id, level: 'slave' };
      await Account.findOneAndUpdate(filter, update);
    } else {
      const findMasterAccount = await Account.findById(findAccount.headAccount);

      console.log(findMasterAccount.subAccount[0]);
    }
  });
};

// Fungsi untuk menambahkan Account yang baru dibuat untuk dimasukan
// kedalam subaccount di masternya
const insertIntoSubAccountMaster = async (masterId, slaveId) => {
  const masterAccount = await Account.findById(masterId);
  const subAccount = [...masterAccount.subAccount, slaveId];

  await Account.findOneAndUpdate({ _id: masterId }, { subAccount });
};

const getAccountById = async (id) => {
  return Account.findById(id);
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
  const account = await getUserById(accountId);
  if (!account) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
  }
  await account.remove();
  return account;
};

module.exports = {
  getAccounts,
  createAccount,
  getAccountById,
  updateAccountById,
  deleteAccountById,
};
