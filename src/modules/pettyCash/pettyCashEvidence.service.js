const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { BILL_TYPE, EXPENSE_STAGE } = require('../purchaseBill/purchaseBill.constant');
const { PettyCashVoucher } = require('./pettyCashVoucher.model');
const { PettyCashEvidence } = require('./pettyCashEvidence.model');
const { VOUCHER_STATUS } = require('./pettyCash.constant');
const { normalizeEvidenceNumber } = require('./pettyCash.calc');

const escaped = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Legacy documents predate the claim collection; check them before taking a new claim. */
const assertNotUsed = async (site, kind, number, ownerType, ownerId, session) => {
  const field = kind === 'RECEIPT' ? 'receiptNumber' : 'taxInvoiceNumber';
  const expenseField = kind === 'RECEIPT' ? 'vendorInvoiceNumber' : 'taxInvoiceNumber';
  const pattern = new RegExp(`^\\s*${escaped(number).replace(/ /g, '\\s+')}\\s*$`, 'i');
  const [voucher, expense] = await Promise.all([
    PettyCashVoucher.findOne({
      site,
      [field]: pattern,
      status: { $nin: [VOUCHER_STATUS.DRAFT, VOUCHER_STATUS.REJECTED, VOUCHER_STATUS.VOID] },
      ...(ownerType === 'PETTY_CASH_VOUCHER' && { _id: { $ne: ownerId } }),
    }).session(session),
    PurchaseBill.findOne({
      site,
      type: BILL_TYPE.EXPENSE,
      [expenseField]: pattern,
      expenseStage: { $nin: [EXPENSE_STAGE.DRAFT, EXPENSE_STAGE.CANCELLED] },
      ...(ownerType === 'EXPENSE' && { _id: { $ne: ownerId } }),
    }).session(session),
  ]);
  if (voucher || expense) {
    throw new ApiError(
      httpStatus.CONFLICT,
      `${kind === 'RECEIPT' ? 'Nomor struk/nota' : 'Nomor faktur pajak'} ${number} sudah dipakai pada ${
        voucher ? 'voucher kas kecil' : 'Biaya'
      }`
    );
  }
};

/** Atomically reserve evidence numbers across direct vouchers and Expenses. */
const claimEvidence = async ({ site, ownerType, ownerId, receiptNumber, taxInvoiceNumber }, session) => {
  const numbers = [
    { kind: 'RECEIPT', normalized: normalizeEvidenceNumber(receiptNumber) },
    { kind: 'TAX_INVOICE', normalized: normalizeEvidenceNumber(taxInvoiceNumber) },
  ].filter((entry) => entry.normalized);
  // eslint-disable-next-line no-restricted-syntax
  for (const entry of numbers) {
    // eslint-disable-next-line no-await-in-loop
    await assertNotUsed(site, entry.kind, entry.normalized, ownerType, ownerId, session);
  }
  await PettyCashEvidence.updateMany({ site, ownerType, ownerId, active: true }, { $set: { active: false } }, { session });
  if (!numbers.length) return;
  try {
    await PettyCashEvidence.create(
      numbers.map((entry) => ({ ...entry, site, ownerType, ownerId })),
      { session }
    );
  } catch (error) {
    if (error.code === 11000) {
      throw new ApiError(httpStatus.CONFLICT, 'Nomor struk/nota atau faktur pajak sudah dipakai pada dokumen lain');
    }
    throw error;
  }
};

/** Release a claim only when the document is cancelled before posting. */
const releaseEvidence = (site, ownerType, ownerId, session) =>
  PettyCashEvidence.updateMany({ site, ownerType, ownerId, active: true }, { $set: { active: false } }, { session });

module.exports = { claimEvidence, releaseEvidence };
