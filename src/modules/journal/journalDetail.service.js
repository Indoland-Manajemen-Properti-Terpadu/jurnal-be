const httpStatus = require('http-status');
const { JournalTransactionDetail } = require('./journalDetail.model');
const ApiError = require('../../utils/ApiError');

const createJournalTransactionDetail = async (datas = [], site, session = null) => {
  if (datas.length > 0) {
    const updatedDatas = await Promise.all(
      datas.map(async (data) => {
        if (data.description === 'Opening Balance') {
          const filter = {
            account: data.account,
            site,
            description: data.description,
          };
          const detailF = await JournalTransactionDetail.findOne(filter).session(session);

          if (detailF) {
            if (data.debit !== undefined) {
              detailF.debit = data.debit; // Update debit only if it's defined
            }

            if (data.credit !== undefined) {
              detailF.credit = data.credit; // Update credit only if it's defined
            }

            await detailF.save({ session });
            return null; // Return null to indicate that this `data` should be removed
          }
        }

        return data; // Return the `data` to keep it in the updated list
      })
    );
    const datasToInsert = updatedDatas.filter((data) => data !== null);

    return JournalTransactionDetail.insertMany(
      datasToInsert.map((data) => ({ ...data, site })),
      { session }
    );
  }
  throw new ApiError(httpStatus.BAD_REQUEST, 'No data provided');
};

const sumJournalTransactionDetailByAccType = async (filter, accountId, type) => {
  const journalDetailF = await JournalTransactionDetail.find({
    isOpeningBalance: false,
    account: accountId,
    [type]: { $gt: 0 },
    site: filter.site,
    transactionDate: filter.transactionDate,
  });

  const sumAll = journalDetailF.reduce((total, acc) => total + acc[type], 0);

  return Number.isNaN(sumAll) ? 0 : sumAll;
};

module.exports = {
  createJournalTransactionDetail,
  sumJournalTransactionDetailByAccType,
};
