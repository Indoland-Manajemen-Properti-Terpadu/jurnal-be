const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const {
  PURCHASE_NUMBER_TYPES,
  SALE_NUMBER_TYPES,
  STOCK_NUMBER_TYPES,
  EXPENSE_NUMBER_TYPES,
} = require('../purchase/purchase.constant');

/**
 * Number Format Schema — for invoice and transaction number formats
 */
const numberFormatSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    type: {
      type: String,
      enum: [
        'invoice',
        'transaction',
        ...PURCHASE_NUMBER_TYPES,
        ...SALE_NUMBER_TYPES,
        ...STOCK_NUMBER_TYPES,
        ...EXPENSE_NUMBER_TYPES,
      ],
      required: true,
    },
    prefix: { type: String, trim: true, default: '' },
    suffix: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    startNumber: { type: Number, default: 1, min: 1 },
    currentNumber: { type: Number, default: 1, min: 1 },
  },
  {
    timestamps: true,
  }
);

numberFormatSchema.plugin(toJSON);
numberFormatSchema.plugin(paginate);
numberFormatSchema.plugin(autoPopulate);
numberFormatSchema.plugin(mongooseDelete, { deletedAt: true });

numberFormatSchema.pre('find', function () {
  this.where({ deleted: false });
});

numberFormatSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

numberFormatSchema.pre('findById', function () {
  this.where({ deleted: false });
});

/**
 * Generate a formatted number string from the current state
 * @returns {string}
 */
numberFormatSchema.methods.generateNumber = function () {
  const paddedNumber = String(this.currentNumber).padStart(5, '0');
  return `${this.prefix}${paddedNumber}${this.suffix}`;
};

const NumberFormat = mongoose.model('NumberFormat', numberFormatSchema);

/**
 * Account Mapping Schema — for automatic journal entry account defaults
 */
const accountMappingSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    group: {
      type: String,
      enum: ['sales', 'purchase', 'ar_ap', 'inventory', 'fitout', 'other'],
      required: true,
    },
    account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: true, default: null },
    isDebit: { type: Boolean, required: true },
  },
  {
    timestamps: true,
  }
);

accountMappingSchema.plugin(toJSON);
accountMappingSchema.plugin(paginate);
accountMappingSchema.plugin(autoPopulate);
accountMappingSchema.plugin(mongooseDelete, { deletedAt: true });

accountMappingSchema.pre('find', function () {
  this.where({ deleted: false });
});

accountMappingSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

accountMappingSchema.pre('findById', function () {
  this.where({ deleted: false });
});

const AccountMapping = mongoose.model('AccountMapping', accountMappingSchema);

/**
 * General Setting Schema — for site-wide global configurations
 */
const generalSettingSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    decimalPrecision: { type: Number, default: 2, min: 0, max: 4 },
    // how a negative amount is shown in reports and exports: `parentheses` (1.000,00) or `minus` -1.000,00
    negativeNumberFormat: { type: String, enum: ['parentheses', 'minus'], default: 'parentheses' },
    // DEPRECATED: the amount from which a PO or payment also needs a second approval level now lives in the
    // approval rule (`ApprovalRule.levels[].minAmount`, Settings > Alur Persetujuan). It only seeds the default rule
    // of a site that has none yet (0: no second level).
    purchaseHighValueLimit: { type: Number, default: 0, min: 0 },
    // separation of duties in purchasing: the maker of a document cannot approve it, verify the bill, pay the voucher or
    // post the return, and one person cannot give two approval levels. Off by default (small teams); a company that
    // needs the control switches it on.
    purchaseSegregationOfDuties: { type: Boolean, default: false },
    // a sale made in the app takes its products out of stock and posts the cost of goods sold. Off until the stock
    // of the site has been set up (opening balances), otherwise every sale would be refused for lack of stock.
    stockDeductOnSale: { type: Boolean, default: false },
    // freight (ongkir) of a goods purchase: `capitalize` adds it to the cost of the stock (PSAK 14, default), `expense`
    // books it at once on the shipping account (for a company whose freight is small)
    purchaseFreightPolicy: { type: String, enum: ['capitalize', 'expense'], default: 'capitalize' },
  },
  {
    timestamps: true,
  }
);

generalSettingSchema.plugin(toJSON);
generalSettingSchema.plugin(paginate);
generalSettingSchema.plugin(autoPopulate);

const GeneralSetting = mongoose.model('GeneralSetting', generalSettingSchema);

module.exports = {
  NumberFormat,
  numberFormatSchema,
  AccountMapping,
  accountMappingSchema,
  GeneralSetting,
  generalSettingSchema,
};
