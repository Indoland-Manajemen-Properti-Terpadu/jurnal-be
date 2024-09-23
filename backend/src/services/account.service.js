const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const accountList = require('../models/migrations/account_migrations_data.json');
const generalLedgerAccountService = require('./generalLedgerAccount.service');
const generalLedgerService = require('./generalLedger.service');
const XLSX = require('xlsx');
const { removeFile, readFile } = require('../utils/multer');
const { csvHasError } = require('../utils/csvHasError');
const catchAsync = require('../utils/catchAsync');
const AccountModule = require('../modules/account');

const { Account } = AccountModule.model;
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
  if (body.accountNumber && (await Account.isAccountNumberExist(body.accountNumber))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account Number already registered!');
  }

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

const importAccount = async (file, site) => {
  let correctData = [];
  let wrongData = [];
  let data = [];
  let wrongMessages = [];

  try {
    if (!file) {
      throw new ApiError(httpStatus.BAD_REQUEST, error);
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
      category: row[2],
      amount: row[3],
    }));

    await Promise.all(
      transformedData.map(async (item, i) => {
        let row = i + 1;
        const findAccount = await Account.findOne({
          $and: [{ site: site }, { $or: [{ accountNumber: item.accountNumber }, { name: item.name }] }],
        });

        // Initialize index in wrongData
        const indexInWrongData = wrongData.findIndex((idx) => idx.id === item.id);

        // Initialize error messages array for the item
        let errorMessages = [];
        let errorItem = [];

        // If account amount is 0, it's invalid, add error message
        if (item.amount === 0) {
          errorMessages.push(`Row ${row}, Account balance cannot be 0`);
          errorItem.push('amount');
        }

        // Check if the account already exists in the database
        if (findAccount) {
          if (parseInt(findAccount.accountNumber) === item.accountNumber) {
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
              ...item,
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
    data.push({ correctData: correctData });
    data.push({ wrongData: wrongData });
    data.push({ wrongMessages: wrongMessages });

    removeFile(file.path);

    return data;
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, error);
  }
};

const confirmImportAccount = async (data, site) => {
  Promise.all(
    data.map((item) => {
      const body = { ...item, site: site };
      createAccount(body);
    })
  );

  return data;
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
  importAccount,
  confirmImportAccount,
};
