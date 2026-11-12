const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');

const { BUDGET_STATUS } = require('./budget.constant');

const budgetLineSchema = mongoose.Schema(
  {
    // a postable profit & loss account (not a head account)
    account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true },
    // budget per month from `startMonth` to `endMonth` (one amount per month, in order), on the normal side of the
    // account (revenue = credit, expense = debit; a contra account such as a sales discount reduces its section)
    amounts: { type: [Number], default: [] },
  },
  { _id: false }
);

/**
 * Budget of a site for a range of months (at most 12, e.g. Q2 = April to June), per profit & loss account and month. Entered through `/v1/budgets` and read
 * by the budget reports (`/v1/reports/budget-*`).
 */
const budgetSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    name: { type: String, required: true, trim: true },
    // first and last month of the budget, `YYYY-MM`
    startMonth: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    endMonth: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    status: { type: String, enum: BUDGET_STATUS, default: 'draft' },
    notes: { type: String, trim: true, default: null },
    lines: { type: [budgetLineSchema], default: [] },
  },
  { timestamps: true }
);

budgetSchema.index({ site: 1, startMonth: -1 });

budgetSchema.plugin(toJSON);
budgetSchema.plugin(paginate);
budgetSchema.plugin(mongooseDelete, { deletedAt: true });

budgetSchema.pre('find', function () {
  this.where({ deleted: false });
});

budgetSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

const Budget = mongoose.model('Budget', budgetSchema);

module.exports = { Budget, budgetSchema, BUDGET_STATUS };
