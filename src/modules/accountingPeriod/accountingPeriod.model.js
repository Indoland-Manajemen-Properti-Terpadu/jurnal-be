const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');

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
  }
);

accountingPeriodSchema.plugin(toJSON);
accountingPeriodSchema.plugin(paginate);
accountingPeriodSchema.plugin(mongooseDelete, { deletedAt: true });

accountingPeriodSchema.pre('find', function () {
  this.where({ deleted: false });
});
accountingPeriodSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

/**
 * @typedef AccountingPeriod
 */
const AccountingPeriod = mongoose.model('AccountingPeriod', accountingPeriodSchema);

module.exports = { AccountingPeriod };
