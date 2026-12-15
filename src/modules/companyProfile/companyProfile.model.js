const mongoose = require('mongoose');
const { toJSON } = require('../../models/plugins');

/**
 * Company profile of a site (Settings > Profil Perusahaan): the identity printed on the head of documents (the
 * purchase PDFs). One per site; the name starts as the site name.
 */
const companyProfileSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    name: { type: String, trim: true, default: '' },
    is_profit: { type: Boolean, default: true },
    address: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    postalCode: { type: String, trim: true, default: '' },
    npwp: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, default: '' },
    website: { type: String, trim: true, default: '' },
    // logo printed instead of the initials square (png, jpg or webp)
    logo: { type: mongoose.Schema.Types.ObjectId, ref: 'Medias', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

companyProfileSchema.index({ site: 1 }, { unique: true });
companyProfileSchema.plugin(toJSON);

const CompanyProfile = mongoose.models.CompanyProfile || mongoose.model('CompanyProfile', companyProfileSchema);

module.exports = { CompanyProfile };
