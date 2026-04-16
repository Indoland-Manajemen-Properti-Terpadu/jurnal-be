const mongoose = require('mongoose');
const { toJSON, paginate } = require('./plugins');

const siteSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    accessKey: {
      type: String,
      trim: true,
      private: true,
    },
    // ID of this site in the external OAuth provider (e.g. Laravel id_site).
    // Used to map provider tenants to local Site documents without relying on
    // MongoDB ObjectIds which differ between systems.
    external_site_id: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
siteSchema.plugin(toJSON);
siteSchema.plugin(paginate);

// Sparse so existing sites without an external_site_id remain valid.
siteSchema.index({ external_site_id: 1 }, { unique: true, sparse: true });

/**
 * Check if accessKey is taken
 * @param {string} accessKey - The site's accessKey
 * @param {ObjectId} [excludeSiteId] - The id of the site to be excluded
 * @returns {Promise<boolean>}
 */
siteSchema.statics.isAccessKeyExist = async function (accessKey, excludeSiteId) {
  const site = await this.findOne({ accessKey, _id: { $ne: excludeSiteId } });
  return !!site;
};
/**
 * @typedef Site
 */
const Site = mongoose.model('Site', siteSchema);
module.exports = { Site, siteSchema };
