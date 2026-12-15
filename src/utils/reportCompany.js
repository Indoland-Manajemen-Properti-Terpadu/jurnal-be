const { getCompanyForDocuments } = require('../modules/companyProfile/companyProfile.service');

/** Resolve each export from the current site profile, including the locally embedded logo. */
const getReportCompany = async (site) => {
  const company = await getCompanyForDocuments(site.id);
  return { ...company, name: company.name || site.name || '' };
};
module.exports = { getReportCompany };
