const mongoose = require('mongoose');
const { toJSON } = require('../../models/plugins');
const { PENDING_CHANGE_TYPE, EXECUTION_TYPE } = require('./pendingChange.constant');

const pendingChangeSettingSchema = mongoose.Schema(
  {
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
      unique: true,
      autopopulate: false,
    },
    autoApproveTypes: [
      {
        type: String,
        enum: Object.values(PENDING_CHANGE_TYPE),
      },
    ],
    executionType: {
      type: String,
      enum: Object.values(EXECUTION_TYPE),
      default: EXECUTION_TYPE.IMMEDIATE,
    },
    scheduledTime: {
      type: String,
      default: null,
    },
    hideAutoApproved: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

pendingChangeSettingSchema.plugin(toJSON);

const PendingChangeSetting = mongoose.model('PendingChangeSetting', pendingChangeSettingSchema);

module.exports = {
  PendingChangeSetting,
  pendingChangeSettingSchema,
};
