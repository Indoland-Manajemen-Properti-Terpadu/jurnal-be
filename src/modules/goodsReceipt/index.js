const controller = require('./goodsReceipt.controller');
const service = require('./goodsReceipt.service');
const validation = require('./goodsReceipt.validations');
const model = require('./goodsReceipt.model');
const routes = require('./goodsReceipt.routes');
const constant = require('./goodsReceipt.constant');

const GoodsReceiptModule = {
  controller,
  service,
  validation,
  model,
  routes,
  constant,
};

module.exports = GoodsReceiptModule;
