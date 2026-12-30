const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');
const { PERIOD_ACTION, getPeriodStatus, serializePeriodDates } = require('./accountingPeriod.rules');

const activitySchema = mongoose.Schema(
  {
    action: {
      type: String,
      enum: Object.values(PERIOD_ACTION),
      required: true,
    },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    performedAt: {
      type: Date,
      default: Date.now,
    },
    // UPDATE only: [{ field, from, to }]
    changes: {
      type: [{ _id: false, field: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed }],
      default: [],
    },
  },
  { _id: false, id: false }
);

const accountingPeriodSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      enum: ['LOCK', 'CLOSE'],
      required: true,
      default: 'LOCK',
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    closedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reopenedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reopenedAt: {
      type: Date,
      default: null,
    },
    // last time the period was switched off (a LOCK through PATCH isActive=false); reopen has its own fields
    deactivatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    deactivatedAt: {
      type: Date,
      default: null,
    },
    // set together with mongoose-delete's deleted/deletedAt
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    // audit trail: create, edit, (de)activate, delete, reopen (who and when)
    activities: {
      type: [activitySchema],
      default: [],
    },
    closingJournalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      default: null,
    },
    notes: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, transform: (doc, ret) => serializePeriodDates(ret) },
  }
);

accountingPeriodSchema.virtual('status').get(function () {
  return getPeriodStatus(this);
});

accountingPeriodSchema.plugin(toJSON);
accountingPeriodSchema.plugin(paginate);
accountingPeriodSchema.plugin(mongooseDelete, { deletedAt: true });

// Soft-deleted periods are hidden unless the query filters on `deleted` itself (the history may ask for them)
function excludeDeleted() {
  if (this.getFilter().deleted === undefined) this.where({ deleted: false });
}
accountingPeriodSchema.pre('find', excludeDeleted);
accountingPeriodSchema.pre('findOne', excludeDeleted);

/**
 * @typedef AccountingPeriod
 */
const AccountingPeriod = mongoose.model('AccountingPeriod', accountingPeriodSchema);

module.exports = { AccountingPeriod };
