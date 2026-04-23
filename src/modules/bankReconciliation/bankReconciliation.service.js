const httpStatus = require('http-status');
const csv = require('csv');
const moment = require('moment');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { readFile, removeFile } = require('../../utils/multer');
const { Account } = require('../account/account.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const journalService = require('../journal/journal.service');
const { BankStatement } = require('./bankStatement.model');

const DATE_INPUT_FORMATS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', moment.ISO_8601];

const toObjectId = (value, fieldName) => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `${fieldName} is invalid`);
  }
  return new mongoose.Types.ObjectId(value);
};

const ensureBankAccount = async (accountId, site, session = null) => {
  const accountObjectId = toObjectId(accountId, 'accountId');
  const account = await Account.findOne({
    _id: accountObjectId,
    site,
    isBankAndCash: true,
    deleted: false,
  }).session(session);
  if (!account) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Account is not eligible for bank reconciliation');
  }
  return account;
};

const parseNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(String(value).replace(/,/g, ''));
  return Number.isNaN(parsed) ? null : parsed;
};

const parseDate = (value) => {
  const parsed = moment(value, DATE_INPUT_FORMATS, true);
  if (!parsed.isValid()) {
    return null;
  }
  return parsed.startOf('day').toDate();
};

const parseAmountFromRow = (row) => {
  const amount = parseNumber(row.amount ?? row.Amount ?? row.AMOUNT ?? row.nominal ?? row.Nominal);
  if (amount !== null) return amount;

  const rawCredit = row.credit ?? row.Credit ?? row.CREDIT ?? row.inflow ?? row.Inflow ?? row.received ?? row.Received;
  const credit = parseNumber(rawCredit) || 0;
  const debit =
    parseNumber(row.debit ?? row.Debit ?? row.DEBIT ?? row.outflow ?? row.Outflow ?? row.spent ?? row.Spent) || 0;

  if (credit === 0 && debit === 0) return null;
  return credit - debit;
};

const parseDescriptionFromRow = (row) => {
  return String(row.description ?? row.Description ?? row.DESC ?? row.desc ?? '').trim();
};

const parseReferenceFromRow = (row) => {
  return String(row.reference ?? row.Reference ?? row.ref ?? row.Ref ?? row.checkNumber ?? '').trim();
};

const parseDateFromRow = (row) => {
  const raw = row.date ?? row.Date ?? row.transactionDate ?? row.TransactionDate;
  return parseDate(raw);
};

const parseEntriesInput = (entries) => {
  if (!entries) return [];
  if (Array.isArray(entries)) return entries;
  if (typeof entries === 'string') {
    try {
      const parsed = JSON.parse(entries);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Invalid entries payload format');
    }
  }
  return [];
};

const parseCsvFile = async (filePath) => {
  return new Promise((resolve, reject) => {
    csv.parse(
      readFile(filePath),
      {
        columns: true,
        trim: true,
        skip_empty_lines: true,
      },
      (err, rows) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(rows || []);
      }
    );
  });
};

const calculateFuzzyScore = (bankDate, journalDate) => {
  const bankDay = moment(bankDate).startOf('day');
  const journalDay = moment(journalDate).startOf('day');
  const dayDiff = Math.abs(bankDay.diff(journalDay, 'days'));

  if (dayDiff > 3) {
    return { score: 0, dayDifference: dayDiff };
  }

  return { score: 4 - dayDiff, dayDifference: dayDiff };
};

const getMatchCandidatesForStatement = async (statement, site, session = null) => {
  const details = await JournalTransactionDetail.find({
    account: statement.account,
    site,
    isReconciled: false,
    deleted: false,
    $expr: {
      $eq: [{ $subtract: ['$debit', '$credit'] }, statement.amount],
    },
  })
    .sort({ transactionDate: 1, createdAt: 1 })
    .session(session);

  return details
    .map((detail) => {
      const { score, dayDifference } = calculateFuzzyScore(statement.date, detail.transactionDate);
      return {
        journalDetail: detail,
        fuzzyScore: score,
        dayDifference,
      };
    })
    .sort((a, b) => b.fuzzyScore - a.fuzzyScore || a.dayDifference - b.dayDifference);
};

const normalizeImportRows = (rows) => {
  return rows.map((row, index) => {
    const date = parseDateFromRow(row);
    const amount = parseAmountFromRow(row);
    if (!date) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Invalid date format at row ${index + 1}`);
    }
    if (amount === null) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Invalid amount at row ${index + 1}`);
    }

    return {
      date,
      amount,
      description: parseDescriptionFromRow(row),
      reference: parseReferenceFromRow(row),
    };
  });
};

const importBankStatements = async ({ accountId, entries, file, site }) => {
  const accountObjectId = toObjectId(accountId, 'accountId');
  await ensureBankAccount(accountObjectId, site);

  let parsedEntries = parseEntriesInput(entries);

  try {
    if (parsedEntries.length === 0 && file) {
      const rows = await parseCsvFile(file.path);
      parsedEntries = rows;
    }

    if (parsedEntries.length === 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'No bank statement entries provided');
    }

    const normalizedRows = normalizeImportRows(parsedEntries);

    const createdStatements = await BankStatement.insertMany(
      normalizedRows.map((entry) => ({
        ...entry,
        account: accountObjectId,
        site,
      }))
    );

    const matches = await Promise.all(
      createdStatements.map(async (statement) => {
        const candidates = await getMatchCandidatesForStatement(statement, site);
        return {
          bankStatementId: statement.id,
          candidates,
        };
      })
    );

    return {
      imported: createdStatements,
      matches,
    };
  } finally {
    if (file && file.path) {
      removeFile(file.path);
    }
  }
};

const getReconciliationData = async (accountId, site) => {
  const accountObjectId = toObjectId(accountId, 'accountId');
  await ensureBankAccount(accountObjectId, site);

  const [bankStatements, journalDetails] = await Promise.all([
    BankStatement.find({ account: accountObjectId, site, isReconciled: false, deleted: false }).sort({
      date: 1,
      createdAt: 1,
    }),
    JournalTransactionDetail.find({
      account: accountObjectId,
      site,
      isReconciled: false,
      deleted: false,
    }).sort({ transactionDate: 1, createdAt: 1 }),
  ]);

  return {
    bankStatements,
    journalDetails,
  };
};

const matchReconciliation = async ({ bankStatementId, journalDetailId, site }) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const bankStatementObjectId = toObjectId(bankStatementId, 'bankStatementId');
    const journalDetailObjectId = toObjectId(journalDetailId, 'journalDetailId');

    const [bankStatement, journalDetail] = await Promise.all([
      BankStatement.findOne({
        _id: bankStatementObjectId,
        site,
        isReconciled: false,
        deleted: false,
      }).session(session),
      JournalTransactionDetail.findOne({
        _id: journalDetailObjectId,
        site,
        isReconciled: false,
        deleted: false,
      }).session(session),
    ]);

    if (!bankStatement) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Unreconciled bank statement not found');
    }

    if (!journalDetail) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Unreconciled journal detail not found');
    }

    if (`${bankStatement.account}` !== `${journalDetail.account}`) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Bank statement and journal detail must use the same account');
    }

    await ensureBankAccount(bankStatement.account, site, session);

    const detailAmount = (journalDetail.debit || 0) - (journalDetail.credit || 0);
    if (detailAmount !== bankStatement.amount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Amount mismatch between bank statement and journal detail');
    }

    bankStatement.isReconciled = true;
    bankStatement.matchedJournalDetail = journalDetail._id;
    journalDetail.isReconciled = true;

    await Promise.all([bankStatement.save({ session }), journalDetail.save({ session })]);

    await session.commitTransaction();

    return {
      bankStatement,
      journalDetail,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
};

const createReconciliationAdjustment = async (
  { bankStatementId, adjustmentAccountId, notes, description },
  site,
  userId
) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const bankStatementObjectId = toObjectId(bankStatementId, 'bankStatementId');
    const adjustmentAccountObjectId = toObjectId(adjustmentAccountId, 'adjustmentAccountId');

    const bankStatement = await BankStatement.findOne({
      _id: bankStatementObjectId,
      site,
      isReconciled: false,
      deleted: false,
    }).session(session);

    if (!bankStatement) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Unreconciled bank statement not found');
    }

    await ensureBankAccount(bankStatement.account, site, session);

    const adjustmentAccount = await Account.findOne({
      _id: adjustmentAccountObjectId,
      site,
      deleted: false,
    }).session(session);

    if (!adjustmentAccount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Adjustment account not found');
    }

    const amount = Math.abs(bankStatement.amount || 0);
    if (amount <= 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Bank statement amount must be non-zero');
    }

    const detailDescription = description || bankStatement.description || 'Bank reconciliation adjustment';

    const bankDetail = {
      account: bankStatement.account,
      description: detailDescription,
      debit: bankStatement.amount > 0 ? amount : 0,
      credit: bankStatement.amount < 0 ? amount : 0,
    };

    const offsetDetail = {
      account: adjustmentAccount._id,
      description: detailDescription,
      debit: bankStatement.amount < 0 ? amount : 0,
      credit: bankStatement.amount > 0 ? amount : 0,
    };

    const journalTransaction = await journalService.createJournalTransaction(
      {
        transactionDate: moment(bankStatement.date).format('YYYY-MM-DD'),
        transactionType: 'DEFAULT',
        transactionDetail: [bankDetail, offsetDetail],
        notes: notes || bankStatement.description || 'Auto adjustment from bank reconciliation',
        site,
      },
      session,
      userId
    );

    const createdBankDetail = await JournalTransactionDetail.findOne({
      _id: { $in: journalTransaction.transactionDetail },
      account: bankStatement.account,
      site,
      deleted: false,
    }).session(session);

    if (!createdBankDetail) {
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Failed to create journal detail for bank account');
    }

    createdBankDetail.isReconciled = true;
    bankStatement.isReconciled = true;
    bankStatement.matchedJournalDetail = createdBankDetail._id;

    await Promise.all([createdBankDetail.save({ session }), bankStatement.save({ session })]);

    await session.commitTransaction();

    return {
      bankStatement,
      journalTransaction,
      journalDetail: createdBankDetail,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
};

module.exports = {
  importBankStatements,
  getMatchCandidatesForStatement,
  getReconciliationData,
  matchReconciliation,
  createReconciliationAdjustment,
};
