/**
 * Every place that stores an Account id. One list so that configuration checks ("never point to a head account")
 * and the head account migration cover the same fields. `arrayPath` is set for fields inside an array of subdocuments.
 * Models are resolved lazily by name to avoid circular imports.
 */
const mongoose = require('mongoose');
const { referenceUpdatePath } = require('./account.referencePaths');

const ACCOUNT_REFERENCES = [
  { model: 'CashFlowConfig', arrayPath: 'entries', path: 'account' },
  { model: 'AccountMapping', path: 'account' },
  { model: 'Tax', path: 'salesAccount' },
  { model: 'Tax', path: 'purchaseAccount' },
  { model: 'Product', path: 'buyingInfo.purchaseAccount' },
  { model: 'Product', path: 'buyingInfo.accountPayable' },
  { model: 'Product', path: 'sellingInfo.salesAccount' },
  { model: 'Product', path: 'sellingInfo.accountReceivable' },
  { model: 'Product', path: 'inventoryInfo.inventoryAccount' },
  { model: 'SaleReturn', path: 'refundAccount' },
  { model: 'PaymentMethod', path: 'defaultAccount' },
  { model: 'PaymentMethod', path: 'feeAccount' },
  { model: 'Contact', path: 'mappingAccount.arAccount' },
  { model: 'Contact', path: 'mappingAccount.apAccount' },
  { model: 'Sale', path: 'withholdingAccount' },
  { model: 'Sale', arrayPath: 'items', path: 'salesAccount' },
  { model: 'Sale', arrayPath: 'items', path: 'accountReceivable' },
  { model: 'SalePayment', path: 'depositAccount' },
  { model: 'PurchaseOrder', path: 'withholdingAccount' },
  { model: 'PurchaseOrder', arrayPath: 'items', path: 'account' },
  { model: 'PurchaseRequest', arrayPath: 'procurement.quotes.lines.taxRules', path: 'account' },
  { model: 'PurchaseOrder', arrayPath: 'items.taxDetails', path: 'account' },
  { model: 'PurchaseBill', path: 'withholdingAccount' },
  { model: 'PurchaseBill', path: 'payableAccount' },
  { model: 'PurchaseBill', arrayPath: 'items', path: 'account' },
  { model: 'PurchaseBill', arrayPath: 'retentionTaxDetails', path: 'account' },
  { model: 'PurchaseBill', arrayPath: 'items.taxDetails', path: 'account' },
  { model: 'PurchaseBill', arrayPath: 'items', path: 'expenseTaxAccount' },
  { model: 'PurchaseBill', arrayPath: 'items', path: 'expenseWithholdingAccount' },
  { model: 'PurchasePaymentRequest', path: 'advanceAccount' },
  { model: 'PurchasePaymentRequest', path: 'depositAccount' },
  { model: 'PurchasePayment', path: 'depositAccount' },
  { model: 'PurchaseReturn', path: 'refundAccount' },
  { model: 'PurchaseReturn', arrayPath: 'items.taxDetails', path: 'account' },
  { model: 'BankStatement', path: 'account' },
  { model: 'PettyCashFund', path: 'account' },
  { model: 'PettyCashReimbursement', path: 'bankAccount' },
  { model: 'PettyCashAdvance', path: 'advanceAccount' },
  {
    model: 'PettyCashAdvance',
    arrayPath: 'settlement.lines',
    path: 'expenseAccount',
    // settlement is an object, not an array; only its lines use an array filter.
    updatePath: 'settlement.lines.$[el].expenseAccount',
  },
  { model: 'PettyCashVoucher', arrayPath: 'lines', path: 'expenseAccount' },
  { model: 'Expense', path: 'depositAccount' },
  { model: 'Expense', path: 'payableAccount' },
  { model: 'Expense', arrayPath: 'lines', path: 'expenseAccount' },
  { model: 'Expense', arrayPath: 'deductions', path: 'account' },
  { model: 'ExpensePayment', path: 'depositAccount' },
  { model: 'Budget', arrayPath: 'lines', path: 'account' },
  { model: 'Budget', arrayPath: 'history.lines', path: 'account' },
  { model: 'Asset', path: 'assetAccount' },
  { model: 'Asset', path: 'accumDeprAccount' },
  { model: 'Asset', path: 'deprExpenseAccount' },
  { model: 'Asset', path: 'creditAccount' },
  { model: 'Asset', path: 'disposalProceedsAccount' },
  { model: 'Asset', path: 'disposalGainLossAccount' },
  { model: 'AssetReport', path: 'proceedsAccount' },
  { model: 'AssetReport', path: 'gainLossAccount' },
];

// how a model is called in messages for the user
const REFERENCE_LABELS = {
  CashFlowConfig: 'Pemetaan arus kas',
  AccountMapping: 'Pengaturan akun default',
  Tax: 'Pajak',
  Product: 'Produk',
  PaymentMethod: 'Metode pembayaran',
  Contact: 'Kontak',
  Sale: 'Penjualan',
  SalePayment: 'Pembayaran penjualan',
  PurchaseOrder: 'Purchase order',
  PurchaseBill: 'Tagihan vendor',
  PurchasePaymentRequest: 'Payment request pembelian',
  PurchasePayment: 'Payment voucher pembelian',
  PurchaseReturn: 'Retur pembelian',
  BankStatement: 'Mutasi bank',
  PettyCashFund: 'Kas kecil',
  PettyCashReimbursement: 'Pengisian kas kecil',
  PettyCashVoucher: 'Voucher kas kecil',
  PettyCashAdvance: 'Kasbon kas kecil',
  Expense: 'Biaya',
  ExpensePayment: 'Pembayaran biaya',
  Budget: 'Anggaran',
  Asset: 'Aset tetap',
  AssetReport: 'Berita acara aset',
};

/**
 * @param {Array<{model: string}>} references result of `findReferencesTo` for one account
 * @returns {string} for example "Pengaturan akun default, Produk"
 */
const describeReferences = (references) =>
  [
    ...new Set(
      references.map((ref) => {
        const label = REFERENCE_LABELS[ref.model] || ref.model;
        const item = ref.example;
        if (!item) return label;
        const name =
          item.displayName ||
          item.name ||
          item.label ||
          item.key ||
          item.transactionNumber ||
          item.voucherNumber ||
          item.advanceNumber ||
          item.reimbursementNumber ||
          item.number ||
          String(item._id);
        return `${label}: "${name}"${item.isArchived ? ' (diarsipkan)' : ''}${
          ref.count > 1 ? ` dan ${ref.count - 1} lainnya` : ''
        }`;
      })
    ),
  ].join(', ');

// model files by name, so a script that did not boot the whole app still sees every model
const MODEL_FILES = {
  CashFlowConfig: '../cashFlow/cashFlow.model',
  AccountMapping: '../setting/setting.model',
  Tax: '../tax/tax.model',
  Product: '../product/product.model',
  PaymentMethod: '../paymentMethod/paymentMethod.model',
  Contact: '../contact/contact.model',
  Sale: '../sale/sale.model',
  SalePayment: '../salePayment/salePayment.model',
  PurchaseRequest: '../purchaseRequest/purchaseRequest.model',
  PurchaseOrder: '../purchaseOrder/purchaseOrder.model',
  PurchaseBill: '../purchaseBill/purchaseBill.model',
  PurchasePaymentRequest: '../purchasePayment/paymentRequest.model',
  PurchasePayment: '../purchasePayment/purchasePayment.model',
  PurchaseReturn: '../purchaseReturn/purchaseReturn.model',
  BankStatement: '../bankReconciliation/bankStatement.model',
  PettyCashFund: '../pettyCash/pettyCashFund.model',
  PettyCashReimbursement: '../pettyCash/pettyCashReimbursement.model',
  PettyCashVoucher: '../pettyCash/pettyCashVoucher.model',
  PettyCashAdvance: '../pettyCash/pettyCashAdvance.model',
  Expense: '../expense/expense.model',
  ExpensePayment: '../expense/expensePayment.model',
  Budget: '../budget/budget.model',
  Asset: '../asset/asset.model',
  AssetReport: '../assetReport/assetReport.model',
};

const loadModels = () => {
  Object.values(MODEL_FILES).forEach((file) => {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    require(file);
  });
};

/**
 * @returns {Array<{Model: Object, model: string, path: string, arrayPath?: string}>} references whose model is registered
 */
const getAccountReferences = () => {
  loadModels();
  return ACCOUNT_REFERENCES.map((ref) => ({ ...ref, Model: mongoose.models[ref.model] })).filter((ref) => ref.Model);
};

/**
 * Account ids (as strings) that are referenced by configuration or documents, grouped by the account.
 * @param {string[]} accountIds
 * @param {Object} [options]
 * @param {ClientSession} [options.session]
 * @returns {Promise<Map<string, Array<{model: string, field: string, count: number}>>>}
 */
const findReferencesTo = async (accountIds, { session = null } = {}) => {
  const ids = accountIds.map((id) => new mongoose.Types.ObjectId(String(id)));
  const found = new Map();
  if (!ids.length) return found;
  const inspectReference = async ({ Model, model, path, arrayPath }) => {
    const fieldPath = arrayPath ? `${arrayPath}.${path}` : path;
    const unwindStages = arrayPath
      ? arrayPath.split('.').map((_, index, parts) => ({ $unwind: `$${parts.slice(0, index + 1).join('.')}` }))
      : [];
    const groups = await Model.aggregate([
      // Contacts use deleted:true for a reversible archive, so their references must survive archiving.
      { $match: { ...(model === 'Contact' ? {} : { deleted: { $ne: true } }), [fieldPath]: { $in: ids } } },
      ...unwindStages,
      ...(arrayPath ? [{ $match: { [fieldPath]: { $in: ids } } }] : []),
      {
        $group: {
          _id: `$${fieldPath}`,
          count: { $sum: 1 },
          example: {
            $first: {
              _id: '$_id',
              name: '$name',
              displayName: '$displayName',
              label: '$label',
              key: '$key',
              voucherNumber: '$voucherNumber',
              transactionNumber: '$transactionNumber',
              advanceNumber: '$advanceNumber',
              reimbursementNumber: '$reimbursementNumber',
              number: '$number',
              isArchived: model === 'Contact' ? '$deleted' : '$isArchived',
            },
          },
        },
      },
    ]).session(session);
    groups.forEach((group) => {
      const key = String(group._id);
      if (!found.has(key)) found.set(key, []);
      found.get(key).push({ model, field: fieldPath, count: group.count, example: group.example });
    });
  };
  const references = getAccountReferences();
  if (session) {
    // A transaction session cannot run parallel operations.
    // eslint-disable-next-line no-restricted-syntax
    for (const reference of references) {
      // eslint-disable-next-line no-await-in-loop
      await inspectReference(reference);
    }
  } else {
    await Promise.all(references.map(inspectReference));
  }
  return found;
};

/**
 * Point every reference from `fromId` to `toId`. Returns the number of modified documents per field.
 * @param {string} fromId
 * @param {string} toId
 * @param {Object} [options]
 * @param {ClientSession} [options.session]
 * @param {boolean} [options.dryRun]
 * @returns {Promise<Array<{model: string, field: string, count: number}>>}
 */
const repointReferences = async (fromId, toId, { session = null, dryRun = false } = {}) => {
  const from = new mongoose.Types.ObjectId(String(fromId));
  const to = new mongoose.Types.ObjectId(String(toId));
  const report = [];
  // sequential: updates run inside one transaction session
  // eslint-disable-next-line no-restricted-syntax
  for (const { Model, model, path, arrayPath, updatePath } of getAccountReferences()) {
    const fieldPath = arrayPath ? `${arrayPath}.${path}` : path;
    // eslint-disable-next-line no-await-in-loop
    const count = await Model.countDocuments({ [fieldPath]: from }).session(session);
    if (count > 0) {
      if (!dryRun) {
        const arrayUpdatePath = referenceUpdatePath({ path, arrayPath, updatePath });
        // a direct write: without `updatedAt` the reports that read only changes would miss it
        const update = { $set: { [arrayUpdatePath]: to, updatedAt: new Date() } };
        const options = arrayPath ? { session, arrayFilters: [{ [`el.${path}`]: from }] } : { session };
        // eslint-disable-next-line no-await-in-loop
        await Model.collection.updateMany({ [fieldPath]: from }, update, options);
      }
      report.push({ model, field: fieldPath, count });
    }
  }
  return report;
};

module.exports = { ACCOUNT_REFERENCES, getAccountReferences, findReferencesTo, repointReferences, describeReferences };
