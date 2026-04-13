const httpStatus = require('http-status');
const _ = require('lodash');
const csv = require('csv');
const moment = require('moment');
const { JournalTransaction } = require('./journal.model');
const ApiError = require('../../utils/ApiError');
const { createJournalTransactionDetail } = require('./journalDetail.service');

const MediasModule = require('../medias');
const { multer, removeFile } = require('../../utils/multer');
const validateCsv = require('../../middlewares/validateCsv');
const { importJournal } = require('./journal.validations');
const { csvHasError } = require('../../utils/csvHasError');
const { JournalTransactionDetail } = require('./journalDetail.model');
const { ld } = require('../../utils/lodash');
const AccountModule = require('../account');
const { journalUpdateAmountAccount } = require('../account/account.service');
const accountModule = require('../account');

const { Account } = AccountModule.model;

module.exports.getJournalTransaction = async (filter) => {
  const data = await JournalTransaction.find({ ...filter, deleted: false });
  return data;
};

module.exports.getJournalTransactionDetail = async (id, site) => {
  const data = await JournalTransaction.findOne({ _id: id, site, deleted: false });
  if (!data) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Data journal detail tidak ditemukan');
  }
  return data;
};

module.exports.getJournalTransactionByAccount = async (filter, options) => {
  const { transactionDetail, ...others } = filter;

  const account = await Account.findOne({ _id: transactionDetail.account, site: filter.site });

  const dataDetail = ld
    .chain(
      await JournalTransactionDetail.find(transactionDetail, {}, { autopopulate: false }).populate({
        path: 'account',
        match: { _id: transactionDetail.account },
        deleted: false,
      })
    )
    .map((e) => e.toJSON())
    .keyBy('id')
    .value();

  const filterTransaction = {
    ...others,
    transactionDetail: { $in: ld.keys(dataDetail) },
    deleted: false,
  };

  const data = await JournalTransaction.find(filterTransaction).sort({ transactionNumber: 1 }).exec();
  const dataResults = ld
    .chain(data)
    .map((e) => {
      const obj = e.toJSON();
      obj.transactionDetail = ld
        .chain(obj.transactionDetail)
        .filter((f) => dataDetail[`${f.id}`])
        .map((f) => dataDetail[`${f.id}`])
        .value();

      obj.credit = ld.chain(obj.transactionDetail).map('credit').sum().value() || 0;
      obj.debit = ld.chain(obj.transactionDetail).map('debit').sum().value() || 0;

      if (!account.category.isDebit) {
        obj.balance = account.isContra ? obj.debit - obj.credit || 0 : obj.credit - obj.debit || 0;
      } else {
        obj.balance = account.isContra ? obj.credit - obj.debit || 0 : obj.debit - obj.credit || 0;
      }
      return obj;
    })
    .value();

  return dataResults;
};

module.exports.generateTransactionNumber = async (site) => {
  try {
    // Fetch all transaction numbers for the given site
    const journalTransactions = await JournalTransaction.find({ site }).select('transactionNumber');

    // Extract and sort transaction numbers in ascending order
    const transactionNumbers = journalTransactions.map((item) => item.transactionNumber).sort((a, b) => a - b);

    // Find the next available transaction number
    let nextTransactionNumber = 1;

    for (let i = 0; i < transactionNumbers.length; i++) {
      if (transactionNumbers[i] !== nextTransactionNumber) {
        break; // Stop when there's a gap
      }
      nextTransactionNumber++;
    }

    return nextTransactionNumber;
  } catch (error) {
    console.error('Error calculating next transaction number:', error);
    throw error;
  }
};

/**
 * Create journal transaction
 * @param {Object} data
 * @param {Array<Object>} data.transactionDetail
 * @param {Array<Object>} data.attachments
 * @param {String} data.site
 * @param {String} data.transactionNumber
 * @param {String} data.transactionDate
 * @param {String} data.description
 * @param {Boolean} data.isOpeningBalance
 * @param {Object} session
 * @returns {Promise<JournalTransaction>}
 */
module.exports.createJournalTransaction = async (data, session = null) => {
  let transactionDetails;
  let attachments = [];
  if (data.attachments) {
    attachments = await MediasModule.service.uploadFiles(data.attachments, data.site);
  }

  const journalF = await JournalTransaction.findOne({
    transactionNumber: data.transactionNumber,
    deleted: false,
  }).session(session);

  if (journalF) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Nomor transaksi sudah digunakan');
  }

  if (data.transactionDetail.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Transaksi tidak boleh kosong');
  } else {
    updateAmountAcc = await accountModule.service.journalUpdateAmountAccount(data.transactionDetail);
    transactionDetails = await createJournalTransactionDetail(
      data.transactionDetail.map((e) => ({
        ...e,
        transactionDate: moment(data.transactionDate).format('YYYY-MM-DD'),
        isOpeningBalance: data.isOpeningBalance || false,
      })),
      data.site,
      session
    );
  }

  if (!data.transactionNumber) {
    data.transactionNumber = await this.generateTransactionNumber(data.site);
  }

  const transactionData = {
    ...data,
    transactionDate: moment(data.transactionDate).format('YYYY-MM-DD'),
    transactionDetail: transactionDetails.map((e) => e._id),
    attachments: attachments.map((e) => e._id),
  };
  return JournalTransaction.create([transactionData], { session }).then(res => res[0]);
};

module.exports.createInitCashTransaction = async (data, session = null) => {
  const journalDetail = await JournalTransactionDetail.findOne({
    isOpeningBalance: true,
    transactionType: 'OPENING_BALANCE',
    account: data.transactionDetail.account,
  }).session(session);

  if (journalDetail) {
    if (data.transactionDetail.debit !== undefined) {
      journalDetail.debit = data.transactionDetail.debit;
    }
    if (data.transactionDetail.credit !== undefined) {
      journalDetail.credit = data.transactionDetail.credit;
    }

    await journalDetail.save({ session });
  } else {
    await this.createJournalTransaction({ ...data, transactionDetail: [data.transactionDetail] }, session);
  }

  return;
};

module.exports.deleteJournalTransaction = async (journalId) => {
  try {
    const journal = await JournalTransaction.findOne({ _id: journalId });
    const jouralDetails = await JournalTransactionDetail.find({ _id: { $in: journal.transactionDetail } });
    jouralDetails.forEach(async (jd) => {
      await jd.delete();
    });
    await journal.delete();
    return journal;
  } catch (err) {
    throw new ApiError(httpStatus.BAD_REQUEST, err);
  }
};

module.exports.importJournalTransaction = async (file, site) => {
  try {
    const result = await new Promise((resolve, reject) => {
      const csvData = [];
      csv.parse(
        readFile(file.path),
        {
          columns: true,
          trim: true,
        },
        async (err, data) => {
          if (err) {
            reject(err);
          } else {
            if (data.length > 0) {
              try {
                const datas = _.map(data, _.values);
                const valid = await validateCsv({ datas }, importJournal);
                if (valid) {
                  const accountNumbers = _.chain(valid.datas)
                    .map((e) => e[2])
                    .uniq()
                    .value();
                  const accounts = _.keyBy(
                    await Account.find({ accountNumber: { $in: accountNumbers }, site }),
                    'accountNumber'
                  );
                  const map = (e, i, a) => {
                    const errors = [];
                    const mapData = {
                      transactionNumber: parseInt(e[0], 10),
                      transactionDate: moment(e[1], 'DD/MM/YYYY').format('YYYY-MM-DD'),
                      accountNumber: e[2],
                      description: e[3],
                      debit: parseInt(e[4], 10) || 0,
                      credit: parseInt(e[5], 10) || 0,
                      notes: e[6],
                    };
                    let countTransaction = 0;
                    let totalTransaction = 0;
                    _.chain(a)
                      .groupBy((f) => `${f[0]}_${f[1]}`)
                      .get(`${e[0]}_${e[1]}`)
                      .forEach((g) => {
                        countTransaction += 1;
                        totalTransaction += parseInt(g[4], 10) || 0;
                        totalTransaction -= parseInt(g[5], 10) || 0;
                      })
                      .value();

                    if (countTransaction < 2) {
                      errors.push('transactionNumber');
                      errors.push('transactionDate');
                    }
                    if (!accounts[mapData.accountNumber]) errors.push('accountNumber');
                    if ([mapData.debit <= 0 && mapData.credit <= 0, totalTransaction !== 0].includes(true)) {
                      errors.push('debit');
                      errors.push('credit');
                    }
                    // if
                    return _.merge(mapData, { errors });
                  };
                  const output = valid.datas.map(map);

                  csvData.push(...output);
                }
              } catch (error) {
                reject(new Error(error));
              }
            }
            resolve(csvData);
          }
        }
      );
    });
    removeFile(file.path);
    if (!csvHasError(result)) {
      const accountNumbers = _.chain(result)
        .map((e) => e.accountNumber)
        .uniq()
        .value();
      const accounts = _.keyBy(await Account.find({ accountNumber: { $in: accountNumbers }, site }), 'accountNumber');

      const grouped = _.chain(result)
        .groupBy((item) => `${item.transactionNumber}_${item.transactionDate}`)
        .map((value) => {
          return this.createJournalTransaction({
            transactionNumber: value[0].transactionNumber,
            transactionDate: value[0].transactionDate,
            transactionDetail: _.map(value, (e) => {
              return {
                account: accounts[e.accountNumber].id,
                accountNumber: e.accountNumber,
                description: e.description,
                debit: e.debit,
                credit: e.credit,
              };
            }),
            notes: value[0].notes,
            site,
          });
        })
        .value();
      const exec = await Promise.all(grouped);
      return exec;
    }
    return result;
  } catch (err) {
    removeFile(file.path);
    throw new ApiError(httpStatus.BAD_REQUEST, err);
  }
};

module.exports.findJournalTransactionById = async (id) => {
  const journalF = await JournalTransaction.findOne({ _id: id });

  return journalF;
};

module.exports.getJournalTransactionByAccountReconcile = async (filter, options) => {
  const { transactionDetail, startDate, endDate, expenditure, query, ...others } = filter;
  const filterDetail = {
    account: transactionDetail.account,
    debit: { $gte: 0 },
  };
  if (startDate && endDate) {
    filterDetail.transactionDate = {
      $gte: moment(startDate).startOf('day').toDate(),
      $lte: moment(endDate).endOf('day').toDate(),
    };
  }
  if (expenditure) {
    filterDetail.credit = { $gte: 0 };
  }
  const account = await Account.findOne({ _id: transactionDetail.account, site: filter.site });

  const dataDetail = ld
    .chain(await JournalTransactionDetail.find(filterDetail))
    .map((e) => e.toJSON())
    .keyBy('id')
    .value();
  const filterTransaction = {
    ...others,
    transactionDetail: { $in: ld.keys(dataDetail) },
    deleted: false,
  };
  if (startDate && endDate) {
    filterTransaction.transactionDate = {
      $gte: moment(startDate).startOf('day').toDate(),
      $lte: moment(endDate).endOf('day').toDate(),
    };
  }
  const data = await JournalTransaction.paginate(filterTransaction, { ...options, autopopulate: false });
  data.results = ld
    .chain(data.results)
    .map((e) => {
      const obj = e.toJSON();
      obj.transactionDetail = ld
        .chain(obj.transactionDetail)
        .filter((f) => dataDetail[`${f}`])
        .map((f) => dataDetail[`${f}`])
        .value();
      obj.credit = ld.chain(obj.transactionDetail).map('credit').sum().value() || 0;
      obj.debit = ld.chain(obj.transactionDetail).map('debit').sum().value() || 0;
      if (!account.category.isDebit) {
        // default = credit - debit
        // contra = debit - credit
        obj.balance = account.isContra ? obj.debit - obj.credit || 0 : obj.credit - obj.debit || 0;
      } else {
        // default = debit - credit
        // contra = credit - debit
        obj.balance = account.isContra ? obj.credit - obj.debit || 0 : obj.debit - obj.credit || 0;
      }
      return obj;
    })
    .value();

  return data;
};
