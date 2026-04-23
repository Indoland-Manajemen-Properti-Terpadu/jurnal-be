const mongoose = require('mongoose');
const httpStatus = require('http-status');
const bankStatement = require('../bank-statement');
const journal = require('../journal');
const accountModule = require('../account');
const ApiError = require('../../utils/ApiError');

const {
  modelDetail: { JournalTransactionDetail },
  service: journalService,
} = journal;

const {
  model: { BankStatement },
} = bankStatement;

const {
  model: { Account },
} = accountModule;

const toObjectId = (value, message = 'Invalid id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, message);
  }
  return new mongoose.Types.ObjectId(value);
};

module.exports.getReconciliation = async (filter) => {
  const accountId = toObjectId(filter.transactionDetail.account, 'Invalid account id');
  const account = await Account.findOne({ _id: accountId, site: filter.site });
  if (!account) throw new ApiError(httpStatus.BAD_REQUEST, 'Account not found');
  if (!account.isBankAndCash) throw new ApiError(httpStatus.BAD_REQUEST, 'Account is not bank and cash');

  return {
    unreconciledBankStatements: await BankStatement.find({
      site: filter.site,
      account: accountId,
      $or: [{ isReconciled: false }, { reconciled: false }],
    }).sort({ date: 1, transactionDate: 1 }),
    unreconciledJournalDetails: await JournalTransactionDetail.find({
      site: filter.site,
      account: accountId,
      isOpeningBalance: false,
      deleted: false,
      reconciled: null,
    }).sort({ transactionDate: 1 }),
  };
};

const validateBankAccount = async (accountId, site, session) => {
  const account = await Account.findOne({ _id: accountId, site }).session(session);
  if (!account) throw new ApiError(httpStatus.BAD_REQUEST, 'Account not found');
  if (!account.isBankAndCash) throw new ApiError(httpStatus.BAD_REQUEST, 'Account is not bank and cash');
  return account;
};

const resolveBankAmount = (bankStatementF) => {
  if (typeof bankStatementF.amount === 'number' && !Number.isNaN(bankStatementF.amount)) return bankStatementF.amount;
  return (bankStatementF.credit || 0) - (bankStatementF.debit || 0);
};

const resolveJournalAmount = (journalF) => (journalF.debit || 0) - (journalF.credit || 0);

module.exports.matchReconciliation = async (bankStatementId, journalDetailId, site) => {
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const bankStatementObjectId = toObjectId(bankStatementId, 'Invalid bank statement id');
    const journalDetailObjectId = toObjectId(journalDetailId, 'Invalid journal detail id');

    const bankStatementF = await BankStatement.findOne({ _id: bankStatementObjectId, site }).session(session);
    if (!bankStatementF) throw new ApiError(httpStatus.BAD_REQUEST, 'Bank Statement not found');
    if (bankStatementF.isReconciled || bankStatementF.reconciled) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Bank Statement already reconciled');
    }

    const journalF = await JournalTransactionDetail.findOne({ _id: journalDetailObjectId, site }).session(session);
    if (!journalF) throw new ApiError(httpStatus.BAD_REQUEST, 'Journal Transaction not found');
    if (journalF.reconciled) throw new ApiError(httpStatus.BAD_REQUEST, 'Journal Transaction already reconciled');

    await validateBankAccount(bankStatementF.account, site, session);
    if (bankStatementF.account.toString() !== journalF.account.toString()) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Bank Statement and Journal account must match');
    }

    if (resolveBankAmount(bankStatementF) !== resolveJournalAmount(journalF)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Bank Statement amount and Journal amount must match');
    }

    bankStatementF.reconciled = true;
    bankStatementF.isReconciled = true;
    bankStatementF.matchedJournalDetail = journalF.id;
    journalF.reconciled = bankStatementF.id;

    await bankStatementF.save({ session });
    await journalF.save({ session });

    await session.commitTransaction();
    return {
      bankStatement: bankStatementF,
      journalTransactionDetail: journalF,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
};

module.exports.createAdjustment = async (payload, site, userId = null) => {
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const bankStatementObjectId = toObjectId(payload.bankStatementId, 'Invalid bank statement id');
    const adjustmentAccountObjectId = toObjectId(payload.adjustmentAccountId, 'Invalid adjustment account id');

    const bankStatementF = await BankStatement.findOne({ _id: bankStatementObjectId, site }).session(session);
    if (!bankStatementF) throw new ApiError(httpStatus.BAD_REQUEST, 'Bank Statement not found');
    if (bankStatementF.isReconciled || bankStatementF.reconciled) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Bank Statement already reconciled');
    }

    const bankAccount = await validateBankAccount(bankStatementF.account, site, session);
    const adjustmentAccount = await Account.findOne({ _id: adjustmentAccountObjectId, site }).session(session);
    if (!adjustmentAccount) throw new ApiError(httpStatus.BAD_REQUEST, 'Adjustment account not found');

    const amount = Math.abs(resolveBankAmount(bankStatementF));
    if (amount <= 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Bank Statement amount must be non-zero');

    const isInflow = resolveBankAmount(bankStatementF) > 0;
    const bankDetail = {
      account: bankAccount.id,
      description: payload.description || bankStatementF.description || bankStatementF.transactionName || 'Bank adjustment',
      debit: isInflow ? amount : 0,
      credit: isInflow ? 0 : amount,
    };
    const adjustmentDetail = {
      account: adjustmentAccount.id,
      description: payload.description || bankStatementF.description || bankStatementF.transactionName || 'Bank adjustment',
      debit: isInflow ? 0 : amount,
      credit: isInflow ? amount : 0,
    };

    const createdJournal = await journalService.createJournalTransaction(
      {
        transactionDate: bankStatementF.date || bankStatementF.transactionDate,
        transactionType: 'DEFAULT',
        transactionDetail: [bankDetail, adjustmentDetail],
        notes: payload.notes || `Auto adjustment for bank statement ${bankStatementF.reference || bankStatementF.id}`,
        site,
      },
      session,
      userId
    );

    const createdBankJournalDetail = await JournalTransactionDetail.findOne({
      _id: { $in: createdJournal.transactionDetail },
      account: bankAccount.id,
      site,
    }).session(session);

    bankStatementF.reconciled = true;
    bankStatementF.isReconciled = true;
    bankStatementF.journalTransaction = createdJournal.id;
    bankStatementF.matchedJournalDetail = createdBankJournalDetail ? createdBankJournalDetail.id : null;
    await bankStatementF.save({ session });

    if (createdBankJournalDetail) {
      createdBankJournalDetail.reconciled = bankStatementF.id;
      await createdBankJournalDetail.save({ session });
    }

    await session.commitTransaction();
    return {
      bankStatement: bankStatementF,
      journalTransaction: createdJournal,
      journalTransactionDetail: createdBankJournalDetail,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
};

module.exports.reconcile = async (journalTransactionId, bankStatementId, site) => {
  return module.exports.matchReconciliation(bankStatementId, journalTransactionId, site);
};
