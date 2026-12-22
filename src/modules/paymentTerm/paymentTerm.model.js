const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const {
  APPLIES_TO,
  ADVANCE_TYPE,
  BILLING_SPLIT,
  DUE_BASIS,
  PERIOD_UNIT,
  MAINTENANCE_UNIT,
} = require('./paymentTerm.constant');

const userRef = { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false, default: null };

const paymentTermSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    // unique per site, case-insensitive (checked by the service)
    name: { type: String, required: true, trim: true },
    appliesTo: { type: String, enum: Object.values(APPLIES_TO), default: APPLIES_TO.BOTH },
    description: { type: String, trim: true, default: '' },
    usageExample: { type: String, trim: true, default: '' },
    // mechanism; the default* values are only the starting values of the quotation/PO form (see paymentTerm.rules.js)
    advanceType: { type: String, enum: Object.values(ADVANCE_TYPE), default: ADVANCE_TYPE.NONE },
    billingSplit: { type: String, enum: Object.values(BILLING_SPLIT), default: BILLING_SPLIT.SINGLE },
    // false: the due date is the reference date itself (0 days)
    hasDueTerm: { type: Boolean, default: true },
    dueBasis: { type: String, enum: Object.values(DUE_BASIS), default: DUE_BASIS.VENDOR_INVOICE_DATE },
    // only for milestone billing
    hasRetention: { type: Boolean, default: false },
    defaultAdvancePercent: { type: Number, min: 0, max: 100, default: null },
    defaultGoodsInstallments: { type: Number, min: 2, default: null },
    defaultInstallments: { type: Number, min: 2, default: null },
    // advance + milestones: the instalments are split from what is left after the advance
    advanceOutsideInstallments: { type: Boolean, default: false },
    defaultDueDays: { type: Number, min: 0, default: null },
    periodUnit: { type: String, enum: [...Object.values(PERIOD_UNIT), null], default: null },
    defaultPeriods: { type: Number, min: 1, default: null },
    defaultRetentionPercent: { type: Number, min: 0, max: 100, default: null },
    defaultMaintenanceMonths: { type: Number, min: 0, default: null },
    defaultMaintenanceDuration: { type: Number, min: 0, default: null },
    defaultMaintenanceUnit: { type: String, enum: [...Object.values(MAINTENANCE_UNIT), null], default: null },
    // derived: hasDueTerm ? defaultDueDays : 0. Sales, purchase bills and contacts read it for the due date
    days: { type: Number, required: true, min: 0, default: 0 },
    isDefault: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    createdBy: userRef,
    updatedBy: userRef,
    // set together with mongoose-delete's deleted/deletedAt
    deletedBy: userRef,
  },
  {
    timestamps: true,
  }
);

paymentTermSchema.plugin(toJSON);
paymentTermSchema.plugin(paginate);
paymentTermSchema.plugin(autoPopulate);
paymentTermSchema.plugin(mongooseDelete, { deletedAt: true });

paymentTermSchema.pre('find', function () {
  this.where({ deleted: false });
});

paymentTermSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

paymentTermSchema.pre('findById', function () {
  this.where({ deleted: false });
});

// countDocuments does not run the find hooks: without this, deleted terms are counted in the list total
paymentTermSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

paymentTermSchema.index({ site: 1, isActive: 1, appliesTo: 1 });

const PaymentTerm = mongoose.model('PaymentTerm', paymentTermSchema);

module.exports = { PaymentTerm, paymentTermSchema };
