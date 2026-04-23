/* eslint-disable no-unused-vars */
const mongoose = require('mongoose');
const httpStatus = require('http-status');
const moment = require('moment');
const { readFile, removeFile } = require('../../utils/multer');
const { ld } = require('../../utils/lodash');
const AccountModule = require('../account');
const ApiError = require('../../utils/ApiError');
const { csvParse } = require('../../utils/csv');
const { BankStatement } = require('./bankStatement.model');
const { fieldMap, idMap } = require('../../utils/arrayMap');
const JournalModule = require('../journal');

const { Account } = AccountModule.model;
const {
  model: { JournalTransaction },
  modelDetail: { JournalTransactionDetail },
} = JournalModule;

const toObjectId = (value, message = 'Invalid id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, message);
  }
  return new mongoose.Types.ObjectId(value);
};

const normalizeStatementAmount = (statement) => {
  if (typeof statement.amount === 'number' && !Number.isNaN(statement.amount)) return statement.amount;
  return (statement.credit || 0) - (statement.debit || 0);
};

const normalizeDetailAmount = (detail) => (detail.debit || 0) - (detail.credit || 0);

const getDateDiffInDays = (a, b) => {
  const start = moment(a).startOf('day');
  const end = moment(b).startOf('day');
  return Math.abs(start.diff(end, 'days'));
};

const buildMatchCandidates = async (bankStatement, site) => {
  const normalizedAmount = normalizeStatementAmount(bankStatement);
  const matchDetails = await JournalTransactionDetail.find({
    site,
    account: bankStatement.account,
    isOpeningBalance: false,
    deleted: false,
    reconciled: null,
  });

  return ld
    .chain(matchDetails)
    .filter((detail) => normalizeDetailAmount(detail) === normalizedAmount)
    .map((detail) => {
      const bankDate = bankStatement.date || bankStatement.transactionDate;
      const journalDate = detail.transactionDate;
      const dateDiffDays = getDateDiffInDays(bankDate, journalDate);
      const isDateInWindow = dateDiffDays <= 3;
      const fuzzyScore = isDateInWindow ? 100 - dateDiffDays * 10 : Math.max(0, 100 - dateDiffDays * 15);

      return {
        journalDetailId: detail.id,
        transactionDate: journalDate,
        description: detail.description,
        debit: detail.debit || 0,
        credit: detail.credit || 0,
        amount: normalizeDetailAmount(detail),
        dateDiffDays,
        isDateInWindow,
        fuzzyScore,
      };
    })
    .orderBy(['fuzzyScore', 'dateDiffDays'], ['desc', 'asc'])
    .value();
};

const importDraftBankStatementAction = async (account, data, site) => {
  const {
    category: { isDebit },
    isContra,
  } = account;
  const datas = data.map((e) => {
    const errors = [];
    const _v = ld.values(e);
    const _mDate = moment(_v[1], 'DD/MM/YYYY');
    const _validDate = _mDate.isValid();
    const _mDebit = parseInt(_v[2].replace(/\D/g, ''), 10);
    const _validDebit = !Number.isNaN(_mDebit) && (isDebit ? _mDebit > 0 : true);
    const _mCredit = parseInt(_v[3].replace(/\D/g, ''), 10);
    const _validCredit = !Number.isNaN(_mCredit) && (!isDebit ? _mCredit > 0 : true);

    if (!_validDate) errors.push('transactionDate');
    if (!_validDebit) errors.push('debit');
    if (!_validCredit) errors.push('credit');
    return {
      transactionName: _v[0],
      transactionDate: _v[1],
      debit: _validDebit ? _mDebit : _v[2],
      credit: _validCredit ? _mCredit : _v[3],
      errors,
    };
  });

  return datas;
};

module.exports.importBankStatementDraft = async (accountId, file, site) => {
  const account = await Account.findOne({ _id: accountId, site });
  if (!account) throw new ApiError(httpStatus.BAD_REQUEST, 'Account not found');
  if (!account.isBankAndCash) throw new ApiError(httpStatus.BAD_REQUEST, 'Account is not bank and cash');

  const datas = [];
  try {
    const csvData = await csvParse(readFile(file.path));
    datas.push(...(await importDraftBankStatementAction(account, csvData, site)));
  } catch (e) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'File not valid');
  }
  removeFile(file.path);

  return {
    account,
    datas,
  };
};

module.exports.submitBankStatement = async (accountId, data, site) => {
  const account = await Account.findOne({ _id: accountId, site });
  if (!account) throw new ApiError(httpStatus.BAD_REQUEST, 'Account not found');
  const datas = data.datas.map((e) => {
    return {
      ...e,
      transactionDate: moment(e.transactionDate).format('YYYY-MM-DD'),
      account: account.id,
      site,
    };
  });
  const existBankStatements = await BankStatement.find({
    account: account.id,
    site,
  });

  const newBankStatements = await Promise.all(
    ld
      .chain(datas)
      .filter(
        (e) =>
          !existBankStatements.find(
            (f) =>
              f.account.toString() === e.account.toString() &&
              f.transactionName === e.transactionName &&
              moment(f.transactionDate).format('YYYY-MM-DD') === moment(e.transactionDate).format('YYYY-MM-DD') &&
              parseFloat(f.debit.toString(), 10) === parseFloat(e.debit.toString(), 10) &&
              parseFloat(f.credit.toString(), 10) === parseFloat(e.credit.toString(), 10) &&
              f.site.id.toString() === e.site.toString()
          )
      )
      .map((e) => BankStatement.create(e))
      .value()
  );

  return [...existBankStatements, ...newBankStatements];
};

module.exports.importBankStatements = async (payload, site) => {
  const accountId = toObjectId(payload.accountId, 'Invalid account id');
  const account = await Account.findOne({ _id: accountId, site });
  if (!account) throw new ApiError(httpStatus.BAD_REQUEST, 'Account not found');
  if (!account.isBankAndCash) throw new ApiError(httpStatus.BAD_REQUEST, 'Account is not bank and cash');

  const entries = payload.entries || [];
  const createdStatements = await Promise.all(
    entries.map(async (entry) => {
      const amount = Number(entry.amount || 0);
      const date = moment(entry.date).format('YYYY-MM-DD');
      const statementData = {
        account: account.id,
        site,
        date,
        transactionDate: date,
        description: entry.description || '',
        transactionName: entry.description || '',
        amount,
        reference: entry.reference || '',
        debit: amount < 0 ? Math.abs(amount) : 0,
        credit: amount > 0 ? amount : 0,
        reconciled: false,
        isReconciled: false,
      };

      return BankStatement.create(statementData);
    })
  );

  const withMatches = await Promise.all(
    createdStatements.map(async (statement) => {
      const matches = await buildMatchCandidates(statement, site);
      return {
        bankStatement: statement,
        matches,
      };
    })
  );

  return {
    account,
    results: withMatches,
  };
};

module.exports.getBankStatement = async (accountId, query, site) => {
  const account = await Account.findOne({ _id: accountId, site });
  if (!account) throw new ApiError(httpStatus.BAD_REQUEST, 'Account not found');

  const { withTransaction, sortBy: sb, sortOrder: so, query: search, ...restOptions } = query;
  const sortBy = `${sb || 'transactionDate'}:${so || 'asc'}`;
  const unreconciledFilter = { $or: [{ reconciled: false }, { isReconciled: false }] };
  let filter = { account: account.id, site, ...unreconciledFilter };
  const options = {
    ...restOptions,
    sortBy,
    autopopulate: true,
  };

  if (search !== '') {
    const $filterDate = ['%d/%m/%Y', '%d-%m-%Y', '%Y-%m-%d'].map((d) => ({
      $expr: {
        $regexMatch: {
          input: {
            $dateToString: { format: d, date: '$transactionDate' }, // Format Tanggal jadi YYYY-MM-DD
          },
          regex: search,
          options: 'i',
        },
      },
    }));
    const $filterTrx = ['$debit', '$credit'].map((d) => ({
      $expr: {
        $regexMatch: {
          input: { $toString: d },
          regex: search,
          options: 'i',
        },
      },
    }));
    filter = {
      account: account.id,
      site,
      $and: [
        unreconciledFilter,
        {
          $or: [...$filterDate, ...$filterTrx, { transactionName: { $regex: search, $options: 'i' } }],
        },
      ],
    };
  }

  let datas = {};
  if (options.page <= -1) {
    let sort = '';
    if (options.sortBy) {
      const sortingCriteria = [];
      options.sortBy.split(',').forEach((sortOption) => {
        const [key, order] = sortOption.split(':');
        sortingCriteria.push((order === 'desc' ? '-' : '') + key);
      });
      sort = sortingCriteria.join(' ');
    }

    datas.results = await BankStatement.find(filter).sort(sort).exec();
  } else {
    datas = await BankStatement.paginate(filter, options);
  }
  if (withTransaction) {
    const resultTransaction = await Promise.all(
      datas.results.map(async (e) => {
        const journalTransaction = await JournalTransaction.findOne({
          transactionDate: moment(e.transactionDate).format('YYYY-MM-DD'),
          site,
        });
        if (!journalTransaction) return journalTransaction;
        const details = await JournalTransactionDetail.findOne({
          _id: { $in: journalTransaction.transactionDetail.map(idMap) },
          account: account.id,
          debit: e.debit,
          credit: e.credit,
          site,
        });
        if (!details) return details;
        details.account = account.id;
        return { ...details.toJSON(), transactionDate: journalTransaction.transactionDate };
      })
    );

    return {
      resultTransaction,
      ...datas,
    };
  }
  return datas;
};

module.exports.findBankStatementById = async (id) => {
  const bankStatemendF = await BankStatement.findOne({ _id: id });

  return bankStatemendF;
};

module.exports.matchJournalCandidates = buildMatchCandidates;
