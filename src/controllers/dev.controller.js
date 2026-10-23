const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const { Product } = require('../modules/product/product.model');
const { Unit } = require('../modules/unit/unit.model');
const { PaymentMethod } = require('../modules/paymentMethod/paymentMethod.model');
const { Sale } = require('../modules/sale/sale.model');
const { SalePayment } = require('../modules/salePayment/salePayment.model');
const { Contact } = require('../modules/contact/contact.model');
const { ContactGroup } = require('../modules/contact/contactGroup.model');
const { JournalTransaction } = require('../modules/journal/journal.model');
const { JournalTransactionDetail } = require('../modules/journal/journalDetail.model');
const { JournalAuditLog } = require('../modules/journal/journalAuditLog.model');
const { JournalNumber } = require('../modules/journal/journalNumber.model');
const { Account } = require('../modules/account/account.model');
const { BankStatement } = require('../modules/bankReconciliation/bankStatement.model');
const { ReconciliationMatch } = require('../modules/bankReconciliation/reconciliationMatch.model');
const { PendingChange } = require('../modules/pendingChange/pendingChange.model');
const { AccountMapping } = require('../modules/setting/setting.model');
const { siteService } = require('../services');

const resetData = catchAsync(async (req, res) => {
  const siteId = req.site.id;

  // Transactional & Master data to delete
  await Product.deleteMany({ site: siteId });
  await Unit.deleteMany({ site: siteId });
  await PaymentMethod.deleteMany({ site: siteId });
  await Sale.deleteMany({ site: siteId });
  await SalePayment.deleteMany({ site: siteId });
  await Contact.deleteMany({ site: siteId });
  await ContactGroup.deleteMany({ site: siteId });
  await JournalTransaction.deleteMany({ site: siteId });
  await JournalTransactionDetail.deleteMany({ site: siteId });
  await JournalAuditLog.deleteMany({ site: siteId });
  await JournalNumber.deleteMany({ site: siteId });
  await BankStatement.deleteMany({ site: siteId });
  await ReconciliationMatch.deleteMany({ site: siteId });
  await PendingChange.deleteMany({ site: siteId });
  await AccountMapping.deleteMany({ site: siteId });

  // Reset Account Balances
  await Account.updateMany({ site: siteId }, { amount: 0, debit: 0, credit: 0 });

  // Create default products, payment methods & account mappings
  await siteService.initSiteDefaults(siteId);

  res.status(httpStatus.OK).send({ message: 'Data successfully reset for the current site' });
});

module.exports = {
  resetData,
};
