const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');

const bankConnectionSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    // the Kas & Bank account in our COA this connection feeds
    account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true },
    bank: { type: String, required: true, trim: true },
    module: { type: String, trim: true, default: null },
    accountNo: { type: String, required: true, trim: true },
    // id on the Mutasibank side. E-banking credentials are never stored here.
    mutasibankId: { type: Number, default: null },
    lastSyncAt: { type: Date, default: null },
    lastSyncCount: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

bankConnectionSchema.plugin(toJSON);
bankConnectionSchema.plugin(paginate);
bankConnectionSchema.plugin(mongooseDelete, { deletedAt: true });
bankConnectionSchema.index({ site: 1, account: 1 });

const BankConnection = mongoose.model('BankConnection', bankConnectionSchema);

module.exports = { BankConnection, bankConnectionSchema };
