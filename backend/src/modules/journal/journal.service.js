const httpStatus = require('http-status');
const { JournalTransaction } = require('./journal.model');
const ApiError = require('../../utils/ApiError');
const { createJournalTransactionDetail } = require('./journalDetail.service');
const MediasModule = require('../medias');

const createJournalTransaction = async (data) => {
  let transactionDetails;
  let attachments = [];
  if (data.attachments) {
    attachments = await MediasModule.service.uploadFiles(data.attachments, data.site);
  }
  if (data.transactionDetail.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Transaksi tidak boleh kosong');
  } else {
    transactionDetails = await createJournalTransactionDetail(data.transactionDetail, data.site);
  }
  const transactionData = {
    ...data,
    transactionDetail: transactionDetails.map((e) => e._id),
    attachments: attachments.map((e) => e._id),
  };
  return JournalTransaction.create(transactionData);
};

module.exports = {
  createJournalTransaction,
};
