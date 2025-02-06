const mongoose = require('mongoose');
const { toJSON, autoPopulate, paginate } = require('../../../models/plugins');

const contactSchema = mongoose.Schema(
  {
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    contactType: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'MasterContactType',
        autopopulate: true,
      },
    ],
    title: {
      type: String,
      required: true,
      enum: ['mr', 'ms', 'mrs'],
      trim: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    identityType: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MasterIdentityType',
      autopopulate: true,
    },
    identityNumber: {
      type: String,
      required: true,
      trim: true,
    },
    emails: [
      {
        type: String,
        required: true,
        trim: true,
      },
    ],
    companyName: {
      type: String,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
    },
    telephone: {
      type: String,
      trim: true,
    },
    fax: {
      type: String,
      trim: true,
    },
    npwpNumber: {
      type: String,
      trim: true,
    },
    billingAddress: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Addresses',
      autopopulate: true,
    },
    shippingAddress: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Addresses',
      autopopulate: true,
    },
    accountReceivable: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      autopopulate: { maxDepth: 2 },
    },
    accountPayable: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      autopopulate: { maxDepth: 2 },
    },
    paymentTerms: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MasterPaymentTerms',
      autopopulate: true,
    },
    banks: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ContactBank',
        autopopulate: true,
      },
    ],
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
      autopopulate: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
contactSchema.plugin(toJSON);
contactSchema.plugin(autoPopulate);
contactSchema.plugin(paginate);

/**
 * @typedef Contact
 */
const Contact = mongoose.model('Contact', contactSchema);

module.exports = { Contact, contactSchema };
