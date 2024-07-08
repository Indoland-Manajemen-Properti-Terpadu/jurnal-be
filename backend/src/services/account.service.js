const httpStatus = require('http-status');
const { Account } = require('../models');
const ApiError = require('../utils/ApiError');
const { filter } = require('compression');
const { populate } = require('../models/token.model');

/**
 * Create a site
 * @param {Object} body
 */

const getAccounts = async (filter, options) => {
  const accounts = await Account.find();

  let resp = accounts;

  // accounts.map((item) => {
  //   if (item.subAccount.length > 0) {
  //     item.subAccount.map((sub) => {
  //       console.log(sub)
  //       resp.filter(sub => sub._id == sub)
  //       console.log(resp)
  //     })
  //   }
  // })

  resp.forEach((item, index) => {
    if (item.id === '6683c3beca0d655c1def3c9c') {
      resp.splice(index, 1);
    }
  });

  return resp;
};

const createAccount = async (body) => {
  if (body.accountNumber && (await Account.isAccountNumberExist(body.accountNumber))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account Number already registered!');
  }

  return Account.create(body);
};

const createHeadingAccount = async (body) => {
  const payload = {
    name: body.name,
    accountNumber: body.accountNumber,
    category: body.category,
    subAccount: body.headAccount,
  };
  const account = await createAccount(payload);
  return account;
};

const updateSubAccount = async (accountNumber) => {
  const account = await findAccountByNumber(accountNumber);
  return account;
};

const findAccountByNumber = async (accountNumber) => {
  // await Promise.all(
  //   accountNumber.map(async (item) => {
  //     const account = await Account.findById(item)
  //     let headingLv = account.level + 1
  //     console.log(account)
  //     // await Account.findByIdAndUpdate(item, { $inc: { level: 1 } }, { new: true });
  //     return headingLv;
  //   })
  // );
  const result = await Account.aggregate([
    {
      $lookup: {
        from: 'SubAccount', // Name of the collection
        localField: '_id',
        as: 'subAccount',
      },
    },
    {
      $addFields: {
        subAccountCount: { $size: '$subAccounts' }, // Add a new field with the count of subAccounts
      },
    },
    {
      $project: {
        name: 1, // Include account name
        subAccountCount: 1, // Include subAccountCount field
      },
    },
  ]);

  // console.log(result)
};

module.exports = {
  getAccounts,
  createAccount,
  createHeadingAccount,
};
