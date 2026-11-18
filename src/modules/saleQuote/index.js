const controller = require('./saleQuote.controller');
const service = require('./saleQuote.service');
const validation = require('./saleQuote.validations');
const model = require('./saleQuote.model');
const routes = require('./saleQuote.routes');
const constant = require('./saleQuote.constant');

const SaleQuoteModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = SaleQuoteModule;
