const httpStatus = require('http-status');
const moment = require('moment');
const { Account } = require('./account.model');
const ApiError = require('../../utils/ApiError');
const { AccountDraft } = require('./accountDraft.model');
const { ld } = require('../../utils/lodash');
const { idMap, accountMap } = require('../../utils/arrayMap');
const generalLedgerAccountService = require('../../services/generalLedgerAccount.service');
const generalLedgerService = require('../../services/generalLedger.service');
const XLSX = require('xlsx');
const { removeFile } = require('../../utils/multer');
const categoryAccountService = require('../categoryAccount/categoryAccount.service'); // temporary
const accountList = require('../../models/migrations/account_migrations_data.json');
const { result, orderBy, groupBy, nth } = require('lodash');
const { default: mongoose } = require('mongoose');
const journal = require('../journal');
const { JournalTransaction } = require('../journal/journal.model');
const logger = require('../../config/logger');

const { JournalTransactionDetail } = journal.modelDetail;

module.exports.getAccounts = async (filter, req) => {
  const userRoleIds = req.user.accessRole.map((role) => role.id);
  const accounts = {
    results: await Account.find({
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
    }).sort({ accountNumber: 1 }),
  };

  const results = [...accounts.results];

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

  return accounts;
};

/**
 * Get user by id
 * @param {ObjectId} id
 * @returns {Promise<Account>}
 */
module.exports.getAccountById = async (id) => {
  const account = await Account.findById(id);
  const ga = await generalLedgerAccountService.getDataId(id);
  const gl = await generalLedgerService.getGeneralLedger(ga);
  account.journals = gl;
  return account;
};

/**
 * Update account by id
 * @param {ObjectId} accountId
 * @param {Object} updateBody
 * @returns {Promise<Account>}
 */
module.exports.updateAccountById = async (accountId, updateBody) => {
  const account = await module.exports.getAccountById(accountId);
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

module.exports.createAccount = async (requestBody) => {
  if (requestBody.accountNumber && (await Account.isAccountNumberExist(requestBody.accountNumber))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account Number already registered!');
  }

  if (requestBody.headAccountId) {
    return await createSubAccount(requestBody);
  }

  if (requestBody.subAccountId) {
    return await createHeadAccount(requestBody);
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

const createHeadAccount = async (requestBody) => {
  const subAccount = await Account.findById(requestBody.subAccountId);
  if (!subAccount) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Sub Account not found');
  }

  // Make sure sub account id is not in any master account subAccount
  const masterAccount = await Account.findOne({ subAccount: requestBody.subAccountId });
  if (masterAccount) {
    masterAccount.subAccount = masterAccount.subAccount.filter((id) => id.toString() !== requestBody.subAccountId);
    await masterAccount.save();

    logger.info(`Sub account ${requestBody.subAccountId} removed from master account ${masterAccount.id}`);
  }

  const createdAccount = await Account.create({
    ...requestBody,
    level: 'master',
    subAccount: [requestBody.subAccountId],
  });

  // Make sure sub account level is sub
  await Account.findOneAndUpdate({ _id: requestBody.subAccountId }, { level: 'sub' });

  return createdAccount;
};

/**
 * Insert sub account into master account
 * @param {ObjectId} subAccountId 
 * @param {ObjectId} masterId 
 * @returns {Promise<Account>}
 */
const insertIntoSubAccountMaster = async (subAccountId, masterId) => {
  const masterAccount = await Account.findById(masterId);
  const subAccount = [...masterAccount.subAccount, subAccountId];
  const updateMaster = await Account.findOneAndUpdate({ _id: masterId }, { subAccount });

  return updateMaster;
};

const createSubAccount = async (requestBody) => {
  const headAccount = await Account.findById(requestBody.headAccountId);
  if (!headAccount) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Head Account not found');
  }

  const createdAccount = await Account.create({
    ...requestBody,
    level: 'sub',
  });
  await insertIntoSubAccountMaster(createdAccount.id, requestBody.headAccountId);
  return createdAccount;
};

/**
 * Delete user by id
 * @param {ObjectId[]} accountIds
 * @returns {Promise<Account>}
 */
module.exports.deleteAccountByIds = async (accountIds, site) => {
  const accountDraftF = await AccountDraft.findOne({ site });
  if (accountDraftF) {
    const filteredData = accountDraftF.accounts.filter((item) => !accountIds.includes(item.account._id.toString()));
    const newAccList = accountDraftF;
    newAccList.accounts = filteredData;
    await newAccList.save();
  }
  const accounts = await Account.delete({ _id: { $in: accountIds } });
  return accounts;
};

module.exports.importAccount = async (file, site) => {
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
      categoryID: row[2],
      amount: row[3],
      category: null,
      categoryName: null,
    }));

    await Promise.all(
      transformedData.map(async (item, i) => {
        let row = i + 1;
        const findAccount = await Account.findOne({
          $and: [{ site: site }, { $or: [{ accountNumber: item.accountNumber }, { name: item.name }] }],
        });

        const findCategory = await categoryAccountService.findByCategoryID(item.categoryID);

        // Initialize index in wrongData
        const indexInWrongData = wrongData.findIndex((idx) => idx.id === item.id);

        // Initialize error messages array for the item
        let errorMessages = [];
        let errorItem = [];

        // If account amount is 0, it's invalid, add error message
        if (item.amount <= 0) {
          errorMessages.push(`Row ${row}, Account balance cannot be below 1`);
          errorItem.push('amount');
        }

        // Check if the category is exist
        if (!findCategory) {
          errorMessages.push(`Row ${row}, Category is not exist`);
          errorItem.push('categoryID');
          item.category = null;
        } else {
          item.categoryName = findCategory.name;
          item.category = findCategory.id;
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
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR);
  }
};

module.exports.confirmImportAccount = async (data, site) => {
  Promise.all(
    data.map(async (item) => {
      const body = { ...item, site: site };
      module.exports.createAccount(body);
    })
  );
  return data;
};

module.exports.migrateAccount = async (site) => {
  try {
    const subAccounts = accountList.filter((account) => {
      return account.level === 'sub';
    })

    const newSubAccounts = await Promise.all(
      subAccounts.map(async (account) => ({
        ...account,
        site: site,
        category: (await categoryAccountService.findByCategoryID(account.categoryId)).id,
      }))
    );

    await Account.create(newSubAccounts);

    const masterAccounts = accountList.filter((account) => {
      return account.level === 'master';
    })

    const newMasterAccounts = await Promise.all(
      masterAccounts.map(async (account) => {
        const subAccounts = await Promise.all(
          newSubAccounts.filter((sub) => sub.parentAccountNumber === account.accountNumber)
        );

        const subAccountData = await Account.find({ accountNumber: { $in: subAccounts.map((sub) => sub.accountNumber) } });
        console.log(subAccountData);

        return {
          ...account,
          site: site,
          category: (await categoryAccountService.findByCategoryID(account.categoryId)).id,
          subAccount: subAccountData.map((sub) => sub._id),
        };
      })
    );

    await Account.create(newMasterAccounts);

    return masterAccounts;
  } catch (error) {
    throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, error);
  }
};

module.exports.getDraftCashAccount = async (filter) => {
  const draftAccount = await AccountDraft.findOne(filter);

  if (!draftAccount) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Draft account not found');
  }

  const savedAccounts = draftAccount.accounts || [];
  const allAccounts = await Account.find({}, 'name accountNumber credit debit level').setOptions({ autopopulate: false }).lean();
  const joinedAccounts = allAccounts.map((account) => {
    const savedAccount = savedAccounts.find((saved) => saved.account._id.toString() === account._id.toString());

    return {
      ...account,
      debit: savedAccount?.debit || 0,
      credit: savedAccount?.credit || 0,
    };
  });

  const totalDebit = savedAccounts.reduce((a, b) => a + (b.debit || 0), 0);
  const totalCredit = savedAccounts.reduce((a, b) => a + (b.credit || 0), 0);

  return {
    id: draftAccount.id,
    period: draftAccount.period,
    publishedDate: draftAccount.publishedDate,
    totalDebit,
    totalCredit,
    accounts: joinedAccounts,
  };
};

module.exports.draftCashAccount = async (data, site) => {
  const checkAccounts = await Account.find({ _id: { $in: data.accounts.map(accountMap) }, site });
  if (checkAccounts.length !== data.accounts.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Data account salah');
  }

  const accountDraftF = await AccountDraft.findOne({ site });
  if (!accountDraftF) {
    const accountDraft = new AccountDraft({ ...data, site });
    await accountDraft.save();
    return accountDraft;
  } else {
    accountDraftF.accounts = data.accounts;
    await accountDraftF.save();
    return accountDraftF;
  }
};

module.exports.resetDraftCashAccount = async (data, site) => {
  const deleteAccountDraft = await AccountDraft.delete({ period: data.period, site });

  return deleteAccountDraft;
};

module.exports.commitCashAccount = async (data, site) => {
  data.accounts.map(async (acc) => {
    const dataPayload = {
      transactionNumber: 0,
      transactionDate: data.period,
      transactionDetail: [
        {
          account: acc.account,
          description: 'Opening balance',
          ...(acc.debit && { debit: acc.debit }),
          ...(acc.credit && { credit: acc.credit }),
          isOpeningBalance: true,
          transactionType: 'OPENING_BALANCE',
        },
      ],
      site,
    };
    await journal.service.createInitCashTransaction(dataPayload);
  });

  let accountDraftList = data || [];
  let accountIds = (data.accounts || []).map((acc) => acc.account);

  const accounts = await Account.find({ _id: { $in: accountIds }, site });

  if (accounts.length !== accountIds.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Data account salah');
  }

  let acountDraftF = await AccountDraft.findOne({ site, deleted: false });
  if (!acountDraftF) {
    acountDraftF = await this.draftCashAccount(data, site);
  }
  const draftAmount = ld.keyBy(accountDraftList.accounts, 'account');
  accounts.forEach(async (account) => {
    const accountModel = account;
    accountModel.debit = draftAmount[accountModel.id].debit ? draftAmount[accountModel.id].debit : 0;
    accountModel.credit = draftAmount[accountModel.id].credit ? draftAmount[accountModel.id].credit : 0;
    accountModel.amount = accountModel.debit - accountModel.credit;
    accountModel.isPublished = true;
    await accountModel.save();
  });

  acountDraftF.publishedDate = moment().format('YYYY-MM-DD HH:mm:ss');
  acountDraftF.accounts = data.accounts;
  await acountDraftF.save();

  return accounts;
};

module.exports.journalUpdateAmountAccount = async (transactionDetail) => {
  transactionDetail.map(async (trans) => {
    const accF = await this.getAccountById(trans.account);
    if (trans.debit) {
      accF.amount += trans.debit;
    } else if (trans.credit) {
      accF.amount -= trans.credit;
    }
    await accF.save();
  });
};

module.exports.sumAmountByType = async (site, type) => {
  try {
    const result = await Account.aggregate([
      {
        $match: {
          site: new mongoose.Types.ObjectId(site), // Replace with the userId you want to filter by
          type: type, // Replace with your condition (e.g., type === 'income')
        },
      },
      {
        $group: {
          _id: null, // Group all matching documents
          totalAmount: { $sum: '$amount' }, // Sum the `amount` field
        },
      },
    ]);
    return result.length > 0 ? result[0].totalAmount : 0;
  } catch (err) {
    console.error('Error calculating sum:', err);
    throw err;
  }
};

module.exports.getAccountsGroupedByCategory = async (filter) => {
  const userRoleIds = filter.userRoleIds || [];
  const userId = filter.userId;
  const siteId = filter.site;

  const accounts = await Account.find({
    $and: [
      { site: siteId },
      {
        $or: [
          { isAllUser: true },
          { allowedUsers: userId },
          { allowedRoles: { $in: userRoleIds } },
        ],
      },
    ],
  }).sort({ accountNumber: 1 });

  // Group by category
  const grouped = {};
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

