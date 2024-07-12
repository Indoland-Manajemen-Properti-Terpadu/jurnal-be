const { Transaction, Account, TransactionDetail } = require('../models');
const { Product } = require('../models/product.model');

/**
 * Create a transaction
 * @param {Object} body
 */

const getTransactions = async (filter, options) => {
  const dataTransactions = await Transaction.paginate(filter, options);

  return dataTransactions;
};

const createNewPayload = async (body) => {
  let products = [];
  let total = 0;
  await Promise.all(
    body.transactionDetails.products.map((product) => {
      products.push(product.id);
      total += parseFloat(product.total);
    })
  );
  const newDetail = {
    products,
    total,
  };

  return newDetail;
};

const createTransaction = async (body) => {
  const newDetail = await createNewPayload(body);

  const createTransactionDetail = await TransactionDetail.create(newDetail);
  const newBody = {
    transactionDetail: createTransactionDetail.id,
    ...body,
  };
  const createTransaction = await Transaction.create(newBody);

  await addAmountAccount(body.transactionDetails);

  return createTransaction;
};

const addAmountAccount = async (transactionDetails) => {
  await Promise.all(
    transactionDetails.products.map(async (product) => {
      const productF = await Product.findById(product.id);
      await Account.findOneAndUpdate({ _id: productF.account }, { $inc: { amount: product.total } });
    })
  );
};

module.exports = {
  getTransactions,
  createTransaction,
};
