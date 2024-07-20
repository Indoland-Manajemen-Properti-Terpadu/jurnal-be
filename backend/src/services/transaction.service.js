const { Transaction, Account } = require('$../models');
const { Product } = require('../models/product.model');

/**
 * Create a transaction
 * @param {Object} body
 */

const getTransactions = async (filter, options) => {
  const dataTransactions = await Transaction.paginate(filter, options);

  return dataTransactions;
};

const createTransaction = async (body) => {
  const createTransaction = await Transaction.create(body);

  return createTransaction;
};

module.exports = {
  getTransactions,
  createTransaction,
};
