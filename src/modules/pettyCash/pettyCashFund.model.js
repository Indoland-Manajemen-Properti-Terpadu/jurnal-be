const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');
const { FUND_STATUS, POCKET_TYPE } = require('./pettyCash.constant');

const { ObjectId } = mongoose.Schema.Types;

// Refs in this module are populated explicitly (with `select`) instead of `autopopulate`:
// Account autopopulates its whole sub account tree, which is too heavy for lists.

const custodianHistorySchema = mongoose.Schema(
  {
    custodian: { type: ObjectId, ref: 'User', required: true },
    from: { type: Date, required: true },
    changedBy: { type: ObjectId, ref: 'User', default: null },
  },
  { _id: false }
);

/** Cash or non-cash place where the fund's money is kept (see `POCKET_TYPE`). */
const pocketSchema = mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    type: { type: String, enum: Object.values(POCKET_TYPE), required: true },
    // bank or e-wallet/card provider, account or card number, and holder name (non-cash pockets)
    provider: { type: String, trim: true, default: null, maxlength: 100 },
    accountNumber: { type: String, trim: true, default: null, maxlength: 50 },
    accountHolder: { type: String, trim: true, default: null, maxlength: 100 },
    isActive: { type: Boolean, default: true },
    // cache of the pocket's cash book balance, written together with each cash book entry
    balance: { type: Number, default: 0 },
  },
  { _id: false }
);

const pettyCashFundSchema = mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true, index: true },
    code: { type: String, required: true, trim: true, maxlength: 20 },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    // COA account (Kas & Bank) that holds this fund; one open fund per account
    account: { type: ObjectId, ref: 'Account', required: true },
    // set to the account id while the fund is open so a unique index blocks a second open fund on the same account
    accountLockKey: { type: String, default: null },
    pagu: { type: Number, required: true, min: 0 },
    custodian: { type: ObjectId, ref: 'User', required: true },
    custodianHistory: { type: [custodianHistorySchema], default: [] },
    // empty on funds created before pockets existed: they only have the cash pocket (see `pocketsOf`)
    pockets: { type: [pocketSchema], default: [] },
    warningThresholdPct: { type: Number, default: 20, min: 1, max: 100 },
    // vouchers with total >= threshold need approval before cash is handed out; 0 = all vouchers
    voucherApprovalThreshold: { type: Number, default: 0, min: 0 },
    // maximum combined vouchers for one beneficiary on one calendar day; null uses the pagu
    voucherDailyRecipientLimit: { type: Number, default: null, min: 0.01 },
    // vouchers with total >= threshold need an attachment; 0 = all vouchers
    attachmentRequiredThreshold: { type: Number, default: 0, min: 0 },
    requireCountBeforeReimbursement: { type: Boolean, default: true },
    requireWitness: { type: Boolean, default: true },
    // small organisations: let one person hold several roles (every use is written to the audit log)
    singleUserOverride: { type: Boolean, default: false },

    // ---- cash advance (kasbon) settings ----
    // maximum amount per advance request; null = no limit
    advanceMaxAmount: { type: Number, default: null, min: 0 },
    // advances with amount >= threshold need approval; 0 = every advance, null = none
    advanceApprovalThreshold: { type: Number, default: 0, min: 0 },
    // calendar days to upload the receipts after the cash is handed out
    advanceSettlementDays: { type: Number, default: 2, min: 0, max: 60 },
    advanceExcludeSaturday: { type: Boolean, default: false },
    advanceExcludeSunday: { type: Boolean, default: false },

    status: { type: String, enum: Object.values(FUND_STATUS), default: FUND_STATUS.ACTIVE },
    closedAt: { type: Date, default: null },

    // cache of the cash book, only written together with a new cash book entry (inside the fund lock)
    cashBalance: { type: Number, default: 0 },
    lastSeq: { type: Number, default: 0 },
    // bumped by every write that must be serialised per fund (see `lockFund`)
    lockVersion: { type: Number, default: 0 },

    createdBy: { type: ObjectId, ref: 'User', default: null },
    updatedBy: { type: ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

pettyCashFundSchema.index({ site: 1, code: 1 }, { unique: true, partialFilterExpression: { deleted: false } });
pettyCashFundSchema.index(
  { site: 1, accountLockKey: 1 },
  { unique: true, partialFilterExpression: { accountLockKey: { $type: 'string' } } }
);

pettyCashFundSchema.plugin(toJSON);
pettyCashFundSchema.plugin(paginate);
pettyCashFundSchema.plugin(mongooseDelete, { deletedAt: true });

pettyCashFundSchema.pre('find', function () {
  this.where({ deleted: false });
});

pettyCashFundSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

const PettyCashFund = mongoose.model('PettyCashFund', pettyCashFundSchema);

module.exports = { PettyCashFund, pettyCashFundSchema };
