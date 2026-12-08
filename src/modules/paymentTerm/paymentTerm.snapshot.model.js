const mongoose = require('mongoose');
const {
  APPLIES_TO,
  ADVANCE_TYPE,
  BILLING_SPLIT,
  DUE_BASIS,
  PERIOD_UNIT,
  MAINTENANCE_UNIT,
} = require('./paymentTerm.constant');

/**
 * The copy of a payment term kept on a quotation, a purchase order and a bill (see `snapshotOf`), so later
 * changes to the term master do not change agreed documents.
 */
const termSnapshotSchema = mongoose.Schema(
  {
    paymentTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentTerm', autopopulate: false, default: null },
    name: { type: String, trim: true, default: '' },
    appliesTo: { type: String, enum: Object.values(APPLIES_TO), default: APPLIES_TO.BOTH },
    advanceType: { type: String, enum: Object.values(ADVANCE_TYPE), default: ADVANCE_TYPE.NONE },
    billingSplit: { type: String, enum: Object.values(BILLING_SPLIT), default: BILLING_SPLIT.SINGLE },
    hasDueTerm: { type: Boolean, default: true },
    dueBasis: { type: String, enum: Object.values(DUE_BASIS), default: DUE_BASIS.VENDOR_INVOICE_DATE },
    hasRetention: { type: Boolean, default: false },
    advanceOutsideInstallments: { type: Boolean, default: false },
    advancePercent: { type: Number, default: 0 },
    installments: { type: Number, default: null },
    installmentPercents: { type: [Number], default: [] },
    dueDays: { type: Number, default: 0 },
    periodUnit: { type: String, enum: [...Object.values(PERIOD_UNIT), null], default: null },
    periods: { type: Number, default: null },
    retentionPercent: { type: Number, default: 0 },
    maintenanceMonths: { type: Number, default: 0 },
    maintenanceDuration: { type: Number, default: null },
    maintenanceUnit: { type: String, enum: [...Object.values(MAINTENANCE_UNIT), null], default: null },
  },
  { _id: false }
);

module.exports = { termSnapshotSchema };
