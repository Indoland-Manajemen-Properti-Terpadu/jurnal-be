const mongoose = require('mongoose');
const { toJSON, paginate } = require('../../models/plugins');
const { CASH_BOOK_TYPE, CASH_POCKET, DIRECTION } = require('./pettyCash.constant');

const { ObjectId } = mongoose.Schema.Types;

/**
 * Buku kas kecil: append-only ledger of the physical cash of a fund.
 * Entries are never updated or deleted (only `settledByReimbursement` is filled later);
 * a correction is a new reversing entry. That is why this model has no soft delete.
 */
const pettyCashCashBookSchema = mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    fund: { type: ObjectId, ref: 'PettyCashFund', required: true },
    // gapless sequence per fund
    seq: { type: Number, required: true },
    txnDate: { type: Date, required: true },
    type: { type: String, enum: Object.values(CASH_BOOK_TYPE), required: true },
    direction: { type: String, enum: Object.values(DIRECTION), required: true },
    amount: { type: Number, required: true, min: 0.01 },
    // fund balance (all pockets) after this entry
    runningBalance: { type: Number, required: true },
    pocket: { type: String, default: CASH_POCKET },
    // balance of `pocket` after this entry
    pocketBalance: { type: Number, default: null },
    refType: { type: String, default: null, trim: true },
    refId: { type: ObjectId, default: null },
    journal: { type: ObjectId, ref: 'JournalTransaction', default: null },
    externalReference: { type: String, trim: true, default: null, maxlength: 100 },
    // for variance and bank/e-wallet fee or interest: the reimbursement that settled the pending amount
    settledByReimbursement: { type: ObjectId, ref: 'PettyCashReimbursement', default: null },
    memo: { type: String, default: null, trim: true, maxlength: 255 },
    createdBy: { type: ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

pettyCashCashBookSchema.index({ fund: 1, seq: 1 }, { unique: true });
pettyCashCashBookSchema.index({ site: 1, fund: 1, txnDate: 1 });
pettyCashCashBookSchema.index({ fund: 1, type: 1, settledByReimbursement: 1 });

pettyCashCashBookSchema.plugin(toJSON);
pettyCashCashBookSchema.plugin(paginate);

const PettyCashCashBook = mongoose.model('PettyCashCashBook', pettyCashCashBookSchema);

module.exports = { PettyCashCashBook, pettyCashCashBookSchema };
