const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { PENDING_CHANGE_STATUS, PENDING_CHANGE_TYPE } = require('./pendingChange.constant');

const pendingChangeSchema = mongoose.Schema(
  {
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
      autopopulate: false,
    },
    type: {
      type: String,
      enum: Object.values(PENDING_CHANGE_TYPE),
      required: true,
    },
    referenceModel: {
      type: String,
      required: true,
    },
    referenceId: {
      type: mongoose.Schema.Types.ObjectId,
      required: false,
      default: null,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    notes: {
      type: String,
    },
    status: {
      type: String,
      enum: Object.values(PENDING_CHANGE_STATUS),
      default: PENDING_CHANGE_STATUS.PENDING,
    },
    isAutoApproved: {
      type: Boolean,
      default: false,
    },
    autoApprovedAt: {
      type: Date,
      default: null,
    },
    autoApproveError: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

pendingChangeSchema.plugin(toJSON);
pendingChangeSchema.index(
  { site: 1, type: 1, 'payload.idempotencyKey': 1 },
  { unique: true, partialFilterExpression: { 'payload.idempotencyKey': { $type: 'string' } } }
);
pendingChangeSchema.plugin(paginate);
pendingChangeSchema.plugin(autoPopulate);
pendingChangeSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

pendingChangeSchema.pre('find', function () {
  this.where({
    deleted: false,
  });
});

pendingChangeSchema.pre('findOne', function () {
  this.where({
    deleted: false,
  });
});

pendingChangeSchema.pre('findById', function () {
  this.where({
    deleted: false,
  });
});

const PendingChange = mongoose.model('PendingChange', pendingChangeSchema);

module.exports = {
  PendingChange,
  pendingChangeSchema,
};
