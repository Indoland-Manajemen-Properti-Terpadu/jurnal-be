const fs = require('fs');
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { CompanyProfile } = require('./companyProfile.model');
const { logoFileError, toDataUri } = require('./companyProfile.logo');

const PROFILE_FIELDS = ['name', 'is_profit', 'address', 'city', 'postalCode', 'npwp', 'phone', 'email', 'website'];

/** Remove an uploaded file that was not kept (the logo was refused). */
const discard = (file) => {
  if (file && file.path && fs.existsSync(file.path)) fs.unlinkSync(file.path); // eslint-disable-line security/detect-non-literal-fs-filename
};

/**
 * The company profile of the site, made on first use: its name starts as the site name, and the company address,
 * NPWP and phone that general settings briefly held (`companyAddress`, `companyNpwp`, `companyPhone`) move here.
 * @param {string} site
 * @returns {Promise<Document>} with the logo populated
 */
const getCompanyProfile = async (site) => {
  let profile = await CompanyProfile.findOne({ site }).populate('logo');
  if (profile) return profile;
  const { Site, GeneralSetting } = mongoose.models;
  const [siteDoc, legacy] = await Promise.all([
    Site ? Site.findById(site).select('name').lean() : null,
    // the raw document: these fields are no longer in the general setting schema
    GeneralSetting ? GeneralSetting.collection.findOne({ site: new mongoose.Types.ObjectId(String(site)) }) : null,
  ]);
  try {
    profile = await CompanyProfile.create({
      site,
      name: (siteDoc && siteDoc.name) || '',
      address: (legacy && legacy.companyAddress) || '',
      npwp: (legacy && legacy.companyNpwp) || '',
      phone: (legacy && legacy.companyPhone) || '',
    });
  } catch (error) {
    // two first reads at once: the other one made it
    if (error.code !== 11000) throw error;
  }
  return CompanyProfile.findOne({ site }).populate('logo');
};

/** Change the profile; `logo: null` takes the logo off. */
const updateCompanyProfile = async (site, data, userId) => {
  const profile = await getCompanyProfile(site);
  PROFILE_FIELDS.forEach((field) => {
    if (data[field] !== undefined) profile[field] = data[field];
  });
  if (data.logo === null) profile.logo = null;
  profile.updatedBy = userId;
  await profile.save();
  logger.info('Profil perusahaan diubah', { site: String(site), by: String(userId) });
  return getCompanyProfile(site);
};

/** Upload the logo (png, jpg or webp, at most 1MB); it replaces the current one. */
const uploadLogo = async (site, file, userId) => {
  const error = logoFileError(file);
  if (error) {
    discard(file);
    throw new ApiError(httpStatus.BAD_REQUEST, error);
  }
  // eslint-disable-next-line global-require
  const MediasModule = require('../medias');
  const [media] = await MediasModule.service.uploadFiles([file], site);
  const profile = await getCompanyProfile(site);
  profile.logo = media._id;
  profile.updatedBy = userId;
  await profile.save();
  logger.info('Logo perusahaan diunggah', { site: String(site), media: String(media._id) });
  return getCompanyProfile(site);
};

/**
 * The company as documents print it: name (the site name when empty), address with city and postal code, NPWP,
 * phone, email, and the logo as a data URI (null when there is none or its file is gone).
 */
const getCompanyForDocuments = async (site) => {
  const profile = await getCompanyProfile(site);
  let logo = null;
  const media = profile.logo;
  if (media && media.filePath) {
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      logo = toDataUri(await fs.promises.readFile(media.filePath), media.mimeType);
    } catch (error) {
      logger.warn(`Logo perusahaan tidak terbaca: ${error.message}`);
    }
  }
  const cityLine = [profile.city, profile.postalCode].filter(Boolean).join(' ');
  return {
    name: profile.name,
    address: [profile.address, cityLine].filter(Boolean).join(', '),
    npwp: profile.npwp,
    phone: profile.phone,
    email: profile.email,
    logo,
  };
};

module.exports = { getCompanyProfile, updateCompanyProfile, uploadLogo, getCompanyForDocuments };
