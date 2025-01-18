const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate } = require('./plugins');

const tenantSchema = mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    site: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Site',
        autopopulate: true,
      },
    ],
    cardType: {
      type: String,
      trim: true,
    },
    nik: {
      type: String,
      trim: true,
    },
    citizenship: {
      type: String,
      required: true,
      trim: true,
    },
    address: {
      type: String,
      required: true,
      trim: true,
    },
    province: {
      type: String,
      trim: true,
    },
    postalCode: {
      type: String,
      trim: true,
    },
    noTelp: {
      type: String,
      trim: true,
    },
    profilePicture: {
      type: String,
      trim: true,
    },
    guarantorNIK: {
      type: String,
      trim: true,
    },
    guarantorName: {
      type: String,
      trim: true,
    },
    guarantorAddress: {
      type: String,
      trim: true,
    },
    guarantorNoTelp: {
      type: String,
      trim: true,
    },
    guarantorRelationship: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
tenantSchema.plugin(toJSON);
tenantSchema.plugin(paginate);
tenantSchema.plugin(autoPopulate);

/**
 * Check if email is taken
 * @param {string} email - The tenant email
 * @param {ObjectId} [excludeTenantId] - The id of the site to be excluded
 * @returns {Promise<boolean>}
 */
tenantSchema.statics.isEmailTenantExist = async function (email, excludeTenantId) {
  const tenant = await this.findOne({ email });
  return !!tenant;
};

/**
 * @typedef Site
 */

const Tenant = mongoose.model('Tenant', tenantSchema);

module.exports = { Tenant, tenantSchema };
