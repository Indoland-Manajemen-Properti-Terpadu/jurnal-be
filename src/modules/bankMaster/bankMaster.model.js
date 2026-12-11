const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const bankMasterSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    code: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

bankMasterSchema.plugin(toJSON);
bankMasterSchema.plugin(paginate);
bankMasterSchema.plugin(autoPopulate);
bankMasterSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

bankMasterSchema.pre('find', function () {
  this.where({ deleted: false });
});

bankMasterSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

bankMasterSchema.pre('findById', function () {
  this.where({ deleted: false });
});

const BankMaster = mongoose.model('BankMaster', bankMasterSchema);

module.exports = { BankMaster, bankMasterSchema };
