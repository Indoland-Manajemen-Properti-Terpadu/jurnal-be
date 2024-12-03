const journal = require('../journal');
const account = require('../account');

module.exports.getReportJournalEntry = async (filter, options) => {
  const data = await journal.service.getJournalTransaction(filter, options);

  return data;
};

module.exports.getReportBalance = async (site) => {
  const totalCurrentAsset = await account.service.sumAmountByType(site, 'Current Assets');
  const totalOtherCurrentAsset = await account.service.sumAmountByType(site, 'Other Current Assets');
  const totalFixedAsset = await account.service.sumAmountByType(site, 'Fixed Assets');
  const totalIntangibleAsset = await account.service.sumAmountByType(site, 'Intangible Assets');
  const totalLongTermInvestment = await account.service.sumAmountByType(site, 'Long-Term Investments');
  const totalOtherNonCurrentAsset = await account.service.sumAmountByType(site, 'Other Non-Current Assets');
  const totalCurrentLiabilities = await account.service.sumAmountByType(site, 'Current Liabilities');
  const totalNonCurrentLiabilities = await account.service.sumAmountByType(site, 'Non-Current Liabilities');
  const totalOwnerEquity = await account.service.sumAmountByType(site, 'Owner’s Equity');
  const totalAssets =
    totalCurrentAsset +
    totalOtherCurrentAsset +
    totalFixedAsset +
    totalIntangibleAsset +
    totalLongTermInvestment +
    totalOtherNonCurrentAsset;
  const totalLiabilities = totalCurrentLiabilities + totalNonCurrentLiabilities;
  const totalLiabilitiesAndOwnersEquity = totalLiabilities + totalOwnerEquity;

  const result = {
    totalCurrentAsset: totalCurrentAsset,
    totalOtherCurrentAsset: totalOtherCurrentAsset,
    totalFixedAsset: totalFixedAsset,
    totalIntangibleAsset: totalIntangibleAsset,
    totalLongTermInvestment: totalLongTermInvestment,
    totalOtherNonCurrentAsset: totalOtherNonCurrentAsset,
    totalCurrentLiabilities: totalCurrentLiabilities,
    totalNonCurrentLiabilities: totalNonCurrentLiabilities,
    totalOwnerEquity: totalOwnerEquity,
    totalAssets: totalAssets,
    totalLiabilities: totalLiabilities,
    totalLiabilitiesAndOwnersEquity: totalLiabilitiesAndOwnersEquity,
  };

  return result;
};
