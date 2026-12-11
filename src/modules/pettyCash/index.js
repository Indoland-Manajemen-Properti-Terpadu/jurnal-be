const controller = require('./pettyCash.controller');
const validation = require('./pettyCash.validations');
const routes = require('./pettyCash.routes');
const calc = require('./pettyCash.calc');
const constant = require('./pettyCash.constant');
const fundModel = require('./pettyCashFund.model');
const cashBookModel = require('./pettyCashCashBook.model');
const voucherModel = require('./pettyCashVoucher.model');
const countModel = require('./pettyCashCount.model');
const reimbursementModel = require('./pettyCashReimbursement.model');
const advanceModel = require('./pettyCashAdvance.model');
const supportModel = require('./pettyCashSupport.model');
const fund = require('./pettyCashFund.service');
const voucher = require('./pettyCashVoucher.service');
const count = require('./pettyCashCount.service');
const reimbursement = require('./pettyCashReimbursement.service');
const advance = require('./pettyCashAdvance.service');
const report = require('./pettyCashReport.service');
const attachment = require('./pettyCashAttachment.service');
const lookup = require('./pettyCashLookup.service');

const PettyCashModule = {
  controller,
  validation,
  routes,
  calc,
  constant,
  model: {
    ...fundModel,
    ...cashBookModel,
    ...voucherModel,
    ...countModel,
    ...reimbursementModel,
    ...advanceModel,
    ...supportModel,
  },
  service: { fund, voucher, count, reimbursement, advance, report, attachment, lookup },
};

module.exports = PettyCashModule;
