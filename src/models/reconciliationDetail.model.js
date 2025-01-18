const mongoose = require('mongoose');
const { toJSON, paginate } = require('./plugins');

const reconciliationDetailShema = mongoose.Schema(
  {
    date: {
      type: Date,
      ref: 'Account',
    },
    credit: {
      type: Number,
      trim: true,
    },
    debit: {
      type: Number,
      trim: true,
    },
    desc: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
reconciliationDetailShema.plugin(toJSON);
reconciliationDetailShema.plugin(paginate);

/**
 * @typedef Reconciliation
 */
const ReconciliationDetail = mongoose.model('ReconciliationDetail', reconciliationDetailShema);

module.exports = { ReconciliationDetail, reconciliationDetailShema };
