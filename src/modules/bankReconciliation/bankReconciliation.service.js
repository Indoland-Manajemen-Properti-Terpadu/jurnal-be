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
const { ReconciliationMatch } = require('./reconciliationMatch.model');
const { Tax } = require('../tax/tax.model');

const DATE_INPUT_FORMATS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', moment.ISO_8601];
const IMPORT_ALLOWED_FIELDS = ['TransactionDate', 'Received', 'Spent', 'Description'];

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
  const received = parseNumber(row.Received);
  const spent = parseNumber(row.Spent);

  if (received === null || spent === null) {
    return null;
  }

  return received - spent;
};

const parseDescriptionFromRow = (row) => {
  return String(row.Description ?? '').trim();
};

const parseDateFromRow = (row) => {
  return parseDate(row.TransactionDate);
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

const escapeRegex = (value = '') => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildMatchCandidate = (statement, detail) => {
  const { score, dayDifference } = calculateFuzzyScore(statement.date, detail.transactionDate);
  return {
    journalDetail: detail,
    fuzzyScore: score,
    dayDifference,
  };
};

const getDetailAmount = (detail) => (detail.debit || 0) - (detail.credit || 0);

const getMatchCandidatesFromDetails = (statement, details = [], { directionOnly = false } = {}) => {
  const statementAmount = Number(statement.amount || 0);
  const absoluteAmount = Math.abs(statementAmount);

  return details
    .filter((detail) => {
      const detailAmount = getDetailAmount(detail);

      if (directionOnly) {
        if (statementAmount < 0) {
          return Number(detail.credit || 0) === absoluteAmount;
        }

        if (statementAmount > 0) {
          return Number(detail.debit || 0) === absoluteAmount;
        }

        return Number(detail.debit || 0) === 0 && Number(detail.credit || 0) === 0;
      }

      return detailAmount === statementAmount;
    })
    .map((detail) => buildMatchCandidate(statement, detail))
    .sort((a, b) => b.fuzzyScore - a.fuzzyScore || a.dayDifference - b.dayDifference);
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

  return getMatchCandidatesFromDetails(statement, details);
};

const buildImportPreviewRows = (rows) => {
  const allErrors = {};

  return {
    rows: rows.map((row, index) => {
      const errors = [];
      const rowKeys = Object.keys(row || {});
      const unexpectedFields = rowKeys.filter((key) => !IMPORT_ALLOWED_FIELDS.includes(key));

      const hasDateField = Object.prototype.hasOwnProperty.call(row, 'TransactionDate');
      const hasReceivedField = Object.prototype.hasOwnProperty.call(row, 'Received');
      const hasSpentField = Object.prototype.hasOwnProperty.call(row, 'Spent');
      const hasDescriptionField = Object.prototype.hasOwnProperty.call(row, 'Description');

      const date = parseDateFromRow(row);
      const received = parseNumber(row.Received);
      const spent = parseNumber(row.Spent);
      const description = parseDescriptionFromRow(row);
      const amount = parseAmountFromRow(row);

      const isDateValid = hasDateField && date !== null;
      const isReceivedValid = hasReceivedField && received !== null && received >= 0;
      const isSpentValid = hasSpentField && spent !== null && spent >= 0;
      const isDescriptionValid = hasDescriptionField && description.length < 1000;

      if (!isDateValid) {
        errors.push('TransactionDate is required and must be a valid date');
      }
      if (!isReceivedValid) {
        errors.push('Received is required and must be a number greater than or equal to 0');
      }
      if (!isSpentValid) {
        errors.push('Spent is required and must be a number greater than or equal to 0');
      }
      if (!isDescriptionValid) {
        errors.push('Description must be less than 1000 characters');
      }
      if (unexpectedFields.length > 0) {
        errors.push(`Unexpected field(s): ${unexpectedFields.join(', ')}`);
      }

      // Only one of Received or Spent can be greater than 0, not both
      const bothFilled = received > 0 && spent > 0;
      const bothEmpty = received === 0 && spent === 0;
      if (bothFilled) {
        errors.push('Only one of Received or Spent can be greater than 0');
      }
      if (bothEmpty) {
        errors.push('Either Received or Spent must be greater than 0');
      }

      if (errors.length > 0) {
        allErrors[index + 1] = errors;
      }

      return {
        rowIndex: index + 1,
        TransactionDate: row.TransactionDate,
        Received: row.Received,
        Spent: row.Spent,
        Description: row.Description,
        date,
        received,
        spent,
        amount,
        description,
        isDateValid,
        isReceivedValid: isReceivedValid && !bothFilled && !bothEmpty,
        isSpentValid: isSpentValid && !bothFilled && !bothEmpty,
        isDescriptionValid,
        isValid:
          isDateValid &&
          isReceivedValid &&
          isSpentValid &&
          isDescriptionValid &&
          unexpectedFields.length === 0 &&
          !(bothFilled || bothEmpty),
        errors,
      };
    }),
    allErrors,
  };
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

    const preview = buildImportPreviewRows(parsedEntries);

    return {
      accountId,
      preview: preview.rows,
      errors: preview.allErrors,
      totalRows: preview.rows.length,
      totalValid: preview.rows.filter((row) => row.isValid).length,
    };
  } finally {
    if (file && file.path) {
      removeFile(file.path);
    }
  }
};

const confirmImportBankStatements = async ({ accountId, statements, site }) => {
  const accountObjectId = toObjectId(accountId, 'accountId');
  await ensureBankAccount(accountObjectId, site);

  if (!Array.isArray(statements) || statements.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'No statements provided for confirmation');
  }

  const normalizedStatements = statements.map((entry, index) => {
    const date = parseDate(entry.TransactionDate ?? entry.date);
    const received = parseNumber(entry.Received ?? entry.received);
    const spent = parseNumber(entry.Spent ?? entry.spent);
    const description = String(entry.Description ?? entry.description ?? '').trim();

    if (!date) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Invalid TransactionDate at row ${index + 1}`);
    }
    if (received === null || received < 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Invalid Received at row ${index + 1}`);
    }
    if (spent === null || spent < 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Invalid Spent at row ${index + 1}`);
    }
    if (description.length >= 1000) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Invalid Description at row ${index + 1}`);
    }

    return {
      date,
      amount: received - spent,
      description,
      reference: '',
      account: accountObjectId,
      site,
    };
  });

  const createdStatements = await BankStatement.insertMany(normalizedStatements);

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
    totalImported: createdStatements.length,
  };
};

const getReconciliationData = async (accountId, site, options = {}) => {
  const accountObjectId = toObjectId(accountId, 'accountId');
  await ensureBankAccount(accountObjectId, site);

  const [bankStatements, journalDetails] = await Promise.all([
    BankStatement.find({ account: accountObjectId, site, isReconciled: false, deleted: false })
      .setOptions({ autopopulate: false })
      .populate({ path: 'account', select: 'name', options: { autopopulate: false } })
      .sort({
        date: 1,
        createdAt: 1,
      }),
    JournalTransactionDetail.find({
      account: accountObjectId,
      site,
      isReconciled: false,
      deleted: false,
    })
      .setOptions({ autopopulate: false })
      .populate({ path: 'account', select: 'name', options: { autopopulate: false } })
      .sort({ transactionDate: 1, createdAt: 1 }),
  ]);

  const recommendationLimit = Math.max(1, Math.min(Number(options.recommendationLimit) || 3, 20));
  const maxDayDiff = Number(options.maxDayDiff) || 0;

  const bankStatementsWithRecommendations = bankStatements.map((statement) => {
    let recommendations = getMatchCandidatesFromDetails(statement, journalDetails, { directionOnly: true });

    if (maxDayDiff >= 0) {
      recommendations = recommendations.filter((rec) => rec.dayDifference <= maxDayDiff);
    }

    recommendations = recommendations.slice(0, recommendationLimit);

    return {
      ...statement.toJSON(),
      recommendations,
    };
  });

  const balance = bankStatements.reduce((sum, statement) => sum + (statement.amount || 0), 0);

  return {
    bankStatements: bankStatementsWithRecommendations,
    balance,
  };
};

const getBankStatements = async (filters, options, site) => {
  const filter = {
    site,
    deleted: false,
  };

  if (filters.accountId) {
    const accountObjectId = toObjectId(filters.accountId, 'accountId');
    await ensureBankAccount(accountObjectId, site);
    filter.account = accountObjectId;
  }

  if (filters.isReconciled !== undefined) {
    filter.isReconciled = filters.isReconciled;
  }

  if (filters.startDate || filters.endDate) {
    filter.date = {};
    if (filters.startDate) {
      filter.date.$gte = moment(filters.startDate).startOf('day').toDate();
    }
    if (filters.endDate) {
      filter.date.$lte = moment(filters.endDate).endOf('day').toDate();
    }
  }

  if (filters.minAmount !== undefined || filters.maxAmount !== undefined) {
    filter.amount = {};
    if (filters.minAmount !== undefined) {
      filter.amount.$gte = filters.minAmount;
    }
    if (filters.maxAmount !== undefined) {
      filter.amount.$lte = filters.maxAmount;
    }
  }

  if (filters.direction === 'inflow') {
    filter.amount = { ...(filter.amount || {}), $gt: 0 };
  }

  if (filters.direction === 'outflow') {
    filter.amount = { ...(filter.amount || {}), $lt: 0 };
  }

  if (filters.search) {
    const regexString = escapeRegex(filters.search);
    filter.$or = [
      { description: { $regex: regexString, $options: 'i' } },
      { reference: { $regex: regexString, $options: 'i' } },
    ];
  }

  return BankStatement.paginate(filter, {
    ...options,
    autopopulate: false,
    populate: [
      { path: 'account', select: 'name accountNumber', options: { autopopulate: false } },
      {
        path: 'matchedJournalDetail',
        select: 'transactionDate description debit credit',
        options: { autopopulate: false },
      },
    ],
  });
};

const getUnreconciledJournalDetailsByBankStatement = async (bankStatementId, site, options = {}) => {
  const bankStatementObjectId = toObjectId(bankStatementId, 'bankStatementId');
  const bankStatement = await BankStatement.findOne({
    _id: bankStatementObjectId,
    site,
    isReconciled: false,
    deleted: false,
  })
    .setOptions({ autopopulate: false })
    .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } });

  if (!bankStatement) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Unreconciled bank statement not found');
  }

  const detailFilter = {
    account: bankStatement.account._id,
    site,
    isReconciled: false,
    deleted: false,
  };

  if (bankStatement.amount > 0) {
    detailFilter.$expr = { 
      $gt: [
        { $subtract: [
          { $ifNull: ['$debit', 0] }, 
          { $ifNull: ['$credit', 0] }
        ]}, 
        0
      ] 
    };
} else if (bankStatement.amount < 0) {
    detailFilter.$expr = { 
      $lt: [
        { $subtract: [
          { $ifNull: ['$debit', 0] }, 
          { $ifNull: ['$credit', 0] }
        ]}, 
        0
      ] 
    };
} else {
    detailFilter.$expr = { 
      $eq: [
        { $subtract: [
          { $ifNull: ['$debit', 0] }, 
          { $ifNull: ['$credit', 0] }
        ]}, 
        0
      ] 
    };
}

  if (options.search) {
    detailFilter.description = { $regex: escapeRegex(options.search), $options: 'i' };
  }

  const allDetails = await JournalTransactionDetail.find(detailFilter)
    .setOptions({ autopopulate: false })
    .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } })
    .sort({ transactionDate: 1, createdAt: 1 });    

  const rankedDetails = allDetails
    .map((detail) => {
      const { score, dayDifference } = calculateFuzzyScore(bankStatement.date, detail.transactionDate);
      const amount = (detail.debit || 0) - (detail.credit || 0);
      const exactAmountMatch = amount === bankStatement.amount;
      return {
        ...detail.toJSON(),
        amount,
        fuzzyScore: score,
        dayDifference,
        exactAmountMatch,
      };
    })
    .sort(
      (a, b) =>
        Number(b.exactAmountMatch) - Number(a.exactAmountMatch) ||
        b.fuzzyScore - a.fuzzyScore ||
        a.dayDifference - b.dayDifference ||
        moment(a.transactionDate).valueOf() - moment(b.transactionDate).valueOf()
    );

  const limit = options.limit && Number(options.limit) > 0 ? Number(options.limit) : 10;
  const page = options.page && Number(options.page) > 0 ? Number(options.page) : 1;
  const skip = (page - 1) * limit;
  const results = rankedDetails.slice(skip, skip + limit);
  const totalResults = rankedDetails.length;
  const totalPages = Math.ceil(totalResults / limit);

  return {
    bankStatement,
    results,
    page,
    limit,
    totalPages,
    totalResults,
  };
};

const matchReconciliation = async ({ bankStatementId, journalDetailId, site }) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const bankStatementObjectId = toObjectId(bankStatementId, 'bankStatementId');
    const journalDetailObjectId = toObjectId(journalDetailId, 'journalDetailId');

    const bankStatement = await BankStatement.findOne({
      _id: bankStatementObjectId,
      site,
      isReconciled: false,
      deleted: false,
    })
      .setOptions({ autopopulate: false })
      .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } })
      .session(session);

    const journalDetail = await JournalTransactionDetail.findOne({
      _id: journalDetailObjectId,
      site,
      isReconciled: false,
      deleted: false,
    })
      .setOptions({ autopopulate: false })
      .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } })
      .session(session);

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
    if (detailAmount !== Math.abs(bankStatement.amount || 0)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Amount mismatch between bank statement and journal detail');
    }

    bankStatement.isReconciled = true;
    bankStatement.matchedJournalDetail = journalDetail._id;
    journalDetail.isReconciled = true;

    await bankStatement.save({ session });
    await journalDetail.save({ session });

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
    })
      .setOptions({ autopopulate: false })
      .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } })
      .session(session);

    if (!bankStatement) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Unreconciled bank statement not found');
    }

    await ensureBankAccount(bankStatement.account, site, session);

    const adjustmentAccount = await Account.findOne({
      _id: adjustmentAccountObjectId,
      site,
      deleted: false,
    })
      .setOptions({ autopopulate: false })
      .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } })
      .session(session);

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

    await createdBankDetail.save({ session });
    await bankStatement.save({ session });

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

const deleteBankStatement = async (bankStatementId, site) => {
  const bankStatementObjectId = toObjectId(bankStatementId, 'bankStatementId');

  const bankStatement = await BankStatement.findOne({
    _id: bankStatementObjectId,
    site,
    deleted: false,
  });

  if (!bankStatement) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Bank statement not found');
  }

  if (bankStatement.isReconciled) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cannot delete bank statement that has already been reconciled');
  }

  await BankStatement.deleteOne({ _id: bankStatementObjectId });
};

const matchReconciliationOneToMany = async (
  { bankStatementId, journalDetailIds, notes, site },
  userId
) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const bankStatementObjectId = toObjectId(bankStatementId, 'bankStatementId');

    // Get bank statement
    const bankStatement = await BankStatement.findOne({
      _id: bankStatementObjectId,
      site,
      isReconciled: false,
      deleted: false,
    })
      .setOptions({ autopopulate: false })
      .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } })
      .session(session);

    if (!bankStatement) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Unreconciled bank statement not found');
    }

    // Validate journal details exist and are not reconciled
    const journalDetails = await JournalTransactionDetail.find({
      _id: { $in: journalDetailIds },
      site,
      isReconciled: false,
      deleted: false,
    })
      .setOptions({ autopopulate: false })
      .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } })
      .session(session);

    if (journalDetails.length !== journalDetailIds.length) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Some journal details not found or already reconciled');
    }

    // Verify all journal details use the same account as bank statement
    const allSameAccount = journalDetails.every(
      (detail) => `${detail.account}` === `${bankStatement.account}`
    );

    if (!allSameAccount) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'All journal details must use the same account as the bank statement'
      );
    }

    await ensureBankAccount(bankStatement.account, site, session);

    // Calculate total matched amount
    let totalMatchedAmount = 0;
    journalDetails.forEach((detail) => {
      const detailAmount = (detail.debit || 0) - (detail.credit || 0);
      totalMatchedAmount += detailAmount;
    });

    const bankStatementAmount = Math.abs(bankStatement.amount || 0);

    if (totalMatchedAmount === 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Total matched amount cannot be zero');
    }

    // Validate exact match - must match perfectly
    if (Math.abs(totalMatchedAmount) !== bankStatementAmount) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Amount mismatch: bank statement amount (${bankStatementAmount}) does not match total journal details (${totalMatchedAmount})`
      );
    }

    // Create reconciliation match record
    const reconciliationMatch = new ReconciliationMatch({
      bankStatement: bankStatement._id,
      journalDetails: journalDetails.map((d) => d._id),
      totalMatchedAmount,
      matchedBy: userId,
      notes,
      site,
    });

    await reconciliationMatch.save({ session });

    // Update bank statement
    bankStatement.isReconciled = true;
    bankStatement.reconciliationMatch = reconciliationMatch._id;
    await bankStatement.save({ session });

    // Update journal details
    await JournalTransactionDetail.updateMany(
      { _id: { $in: journalDetails.map((d) => d._id) } },
      { isReconciled: true },
      { session }
    );

    await session.commitTransaction();

    // Populate the response
    await reconciliationMatch.populate('bankStatement journalDetails');

    return {
      reconciliationMatch,
      bankStatement,
      journalDetails,
      totalMatchedAmount,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
};

const matchReconciliationMultipleOneToMany = async ({ matches, site }, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const results = [];
    const errors = [];

    for (let i = 0; i < matches.length; i++) {
      try {
        const { bankStatementId, journalDetailIds, notes } = matches[i];
        const bankStatementObjectId = toObjectId(bankStatementId, `matches[${i}].bankStatementId`);

        // Get bank statement
        const bankStatement = await BankStatement.findOne({
          _id: bankStatementObjectId,
          site,
          isReconciled: false,
          deleted: false,
        })
          .setOptions({ autopopulate: false })
          .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } })
          .session(session);

        if (!bankStatement) {
          throw new ApiError(httpStatus.NOT_FOUND, 'Unreconciled bank statement not found');
        }

        // Validate journal details exist and are not reconciled
        const journalDetails = await JournalTransactionDetail.find({
          _id: { $in: journalDetailIds },
          site,
          isReconciled: false,
          deleted: false,
        })
          .setOptions({ autopopulate: false })
          .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } })
          .session(session);

        if (journalDetails.length !== journalDetailIds.length) {
          throw new ApiError(httpStatus.NOT_FOUND, 'Some journal details not found or already reconciled');
        }

        // Verify all journal details use the same account as bank statement
        const allSameAccount = journalDetails.every(
          (detail) => `${detail.account}` === `${bankStatement.account}`
        );

        if (!allSameAccount) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            'All journal details must use the same account as the bank statement'
          );
        }

        await ensureBankAccount(bankStatement.account, site, session);

        // Calculate total matched amount
        let totalMatchedAmount = 0;
        journalDetails.forEach((detail) => {
          const detailAmount = (detail.debit || 0) - (detail.credit || 0);
          totalMatchedAmount += detailAmount;
        });

        const bankStatementAmount = Math.abs(bankStatement.amount || 0);

        if (totalMatchedAmount === 0) {
          throw new ApiError(httpStatus.BAD_REQUEST, 'Total matched amount cannot be zero');
        }

        // Validate exact match - must match perfectly
        if (Math.abs(totalMatchedAmount) !== bankStatementAmount) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            `Amount mismatch: bank statement amount (${bankStatementAmount}) does not match total journal details (${totalMatchedAmount})`
          );
        }

        // Create reconciliation match record
        const reconciliationMatch = new ReconciliationMatch({
          bankStatement: bankStatement._id,
          journalDetails: journalDetails.map((d) => d._id),
          totalMatchedAmount,
          matchedBy: userId,
          notes,
          site,
        });

        await reconciliationMatch.save({ session });

        // Update bank statement
        bankStatement.isReconciled = true;
        bankStatement.reconciliationMatch = reconciliationMatch._id;
        await bankStatement.save({ session });

        // Update journal details
        await JournalTransactionDetail.updateMany(
          { _id: { $in: journalDetails.map((d) => d._id) } },
          { isReconciled: true },
          { session }
        );

        results.push({
          reconciliationMatch,
          bankStatement,
          journalDetails,
          totalMatchedAmount,
        });
      } catch (error) {
        errors.push({
          index: i,
          bankStatementId: matches[i].bankStatementId,
          journalDetailIds: matches[i].journalDetailIds,
          error: error.message,
        });
      }
    }

    if (errors.length > 0 && results.length === 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'All matches failed', { errors });
    }

    if (errors.length > 0 && results.length > 0) {
      await session.abortTransaction();
      throw new ApiError(httpStatus.BAD_REQUEST, 'Some matches failed', { errors, successCount: results.length });
    }

    await session.commitTransaction();

    return {
      matches: results,
      successCount: results.length,
      failureCount: errors.length,
      errors: errors.length > 0 ? errors : undefined,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
};

const getBankStatementById = async (bankStatementId, site) => {
  const bankStatement = await BankStatement.findOne({
    _id: toObjectId(bankStatementId, 'bankStatementId'),
    site,
    deleted: false,
  }).populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } });

  return bankStatement;
};

const createMappingCash = async (
  { bankStatementId, accountId, taxId, notes, description },
  site,
  userId
) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const bankStatementObjectId = toObjectId(bankStatementId, 'bankStatementId');
    const mappedAccountObjectId = toObjectId(accountId, 'accountId');

    const bankStatement = await BankStatement.findOne({
      _id: bankStatementObjectId,
      site,
      isReconciled: false,
      deleted: false,
    })
      .setOptions({ autopopulate: false })
      .populate({ path: 'account', select: 'name accountNumber', options: { autopopulate: false } })
      .session(session);

    if (!bankStatement) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Unreconciled bank statement not found');
    }

    await ensureBankAccount(bankStatement.account, site, session);

    const mappedAccount = await Account.findOne({
      _id: mappedAccountObjectId,
      site,
      deleted: false,
    })
      .setOptions({ autopopulate: false })
      .session(session);

    if (!mappedAccount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Mapped account not found');
    }

    let tax = null;
    let taxRate = 0;
    if (taxId) {
      const taxObjectId = toObjectId(taxId, 'taxId');
      tax = await Tax.findOne({ _id: taxObjectId, site, deleted: false }).session(session);
      if (!tax) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Tax not found');
      }
      taxRate = tax.rate / 100;
    }

    const amount = Math.abs(bankStatement.amount || 0);
    if (amount <= 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Bank statement amount must be non-zero');
    }

    let baseAmount = amount;
    let taxAmount = 0;
    
    if (taxRate > 0) {
      baseAmount = amount / (1 + taxRate);
      taxAmount = amount - baseAmount;
      baseAmount = Math.round(baseAmount);
      taxAmount = Math.round(taxAmount);
      if (baseAmount + taxAmount !== amount) {
        baseAmount = amount - taxAmount;
      }
    }

    const detailDescription = description || bankStatement.description || 'Transaction Mapping';

    const bankDetail = {
      account: bankStatement.account._id,
      description: detailDescription,
      debit: bankStatement.amount > 0 ? amount : 0,
      credit: bankStatement.amount < 0 ? amount : 0,
    };

    const mappedDetail = {
      account: mappedAccount._id,
      description: detailDescription,
      debit: bankStatement.amount < 0 ? baseAmount : 0,
      credit: bankStatement.amount > 0 ? baseAmount : 0,
    };

    const transactionDetail = [bankDetail, mappedDetail];

    if (taxAmount > 0 && tax) {
      const taxAccount = bankStatement.amount > 0 ? tax.salesAccount : tax.purchaseAccount;
      if (!taxAccount) {
         throw new ApiError(httpStatus.BAD_REQUEST, 'Tax account is not configured properly');
      }
      const taxDetail = {
        account: taxAccount,
        description: 'Tax ' + tax.name,
        debit: bankStatement.amount < 0 ? taxAmount : 0,
        credit: bankStatement.amount > 0 ? taxAmount : 0,
      };
      transactionDetail.push(taxDetail);
    }

    const journalTransaction = await journalService.createJournalTransaction(
      {
        transactionDate: moment(bankStatement.date).format('YYYY-MM-DD'),
        transactionType: 'DEFAULT',
        transactionDetail,
        notes: notes || bankStatement.description || 'Transaction Mapping from bank reconciliation',
        site,
      },
      session,
      userId
    );

    const createdBankDetail = await JournalTransactionDetail.findOne({
      _id: { $in: journalTransaction.transactionDetail },
      account: bankStatement.account._id,
      site,
      deleted: false,
    }).session(session);

    if (!createdBankDetail) {
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Failed to create journal detail for bank account');
    }

    createdBankDetail.isReconciled = true;
    bankStatement.isReconciled = true;
    bankStatement.matchedJournalDetail = createdBankDetail._id;

    await createdBankDetail.save({ session });
    await bankStatement.save({ session });

    await session.commitTransaction();

    return {
      bankStatement,
      journalTransaction,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
};

module.exports = {
  getBankStatementById,
  createMappingCash,
  importBankStatements,
  confirmImportBankStatements,
  getBankStatements,
  getMatchCandidatesForStatement,
  getReconciliationData,
  getUnreconciledJournalDetailsByBankStatement,
  matchReconciliation,
  matchReconciliationOneToMany,
  matchReconciliationMultipleOneToMany,
  createReconciliationAdjustment,
  deleteBankStatement,
};
