const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { Account } = require('../account/account.model');
const { JournalTransaction } = require('../journal/journal.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { PettyCashFund } = require('../pettyCash/pettyCashFund.model');
const { FUND_STATUS } = require('../pettyCash/pettyCash.constant');
const { roundMoney } = require('../../utils/money');
const { getDecimalPrecision } = require('../setting/setting.service');

const idOf = (value) => String((value && value._id) || value);
const shortageOf = (balance, amount, precision) => roundMoney(Math.max(0, amount - balance), precision);

/** The ledger bank/cash account chosen before a payment request is submitted. */
const getFundingAccount = async (accountId, site, session = null) => {
  const account = await Account.findOne({ _id: accountId, site, isBankAndCash: true, isArchived: false })
    .setOptions({ autopopulate: false })
    .select('name accountNumber amount isBankAndCash isArchived level subAccount')
    .session(session);
  if (!account || account.level === 'header' || (account.subAccount || []).length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih akun Kas & Bank aktif yang dapat digunakan untuk transaksi');
  }
  const openFund = await PettyCashFund.exists({
    site,
    account: account._id,
    status: { $ne: FUND_STATUS.CLOSED },
  }).session(session);
  if (openFund) throw new ApiError(httpStatus.BAD_REQUEST, 'Rekening sumber tidak boleh akun dana kas kecil aktif');
  return account;
};

/** Summary used by the PR form and detail; `amount` is the request, not a reservation. */
const fundingSummary = (account, amount, precision) => {
  const balance = roundMoney(account.amount || 0, precision);
  const needed = roundMoney(amount || 0, precision);
  return {
    account: { id: idOf(account), name: account.name, accountNumber: account.accountNumber },
    balance,
    needed,
    shortage: shortageOf(balance, needed, precision),
    sufficient: shortageOf(balance, needed, precision) === 0,
  };
};

const assertFundingAvailable = (account, amount, precision, documentName = 'payment request') => {
  const summary = fundingSummary(account, amount, precision);
  if (!summary.sufficient) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Saldo ${account.accountNumber} - ${account.name} kurang ${summary.shortage} untuk ${documentName} ini. Catat transfer dana terlebih dahulu`
    );
  }
  return summary;
};

/** Active manual transfer journals that credited another bank and debited the selected source account. */
const resolveFundingTransfers = async (journalIds = [], sourceAccount, site, session = null) => {
  if (!journalIds.length) return [];
  const ids = [...new Set(journalIds.map(idOf))];
  if (ids.length !== journalIds.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Jurnal pemindahbukuan tidak boleh diulang');
  }
  const journals = await JournalTransaction.find({
    _id: { $in: ids },
    site,
    deleted: false,
    status: 'ACTIVE',
    transactionType: 'TRANSFER_MONEY',
  })
    .setOptions({ autopopulate: false })
    .select('_id transactionNumber transactionDate transactionDetail status')
    .session(session)
    .lean();
  if (journals.length !== ids.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Jurnal transfer tidak ditemukan atau sudah dibatalkan');
  }
  const detailIds = journals.flatMap((journal) => journal.transactionDetail || []);
  const [details, banks] = await Promise.all([
    JournalTransactionDetail.find({ _id: { $in: detailIds }, site, deleted: false })
      .setOptions({ autopopulate: false })
      .select('_id account debit credit')
      .session(session)
      .lean(),
    Account.find({ site, isBankAndCash: true })
      .setOptions({ autopopulate: false })
      .select('_id accountNumber name amount')
      .session(session)
      .lean(),
  ]);
  const detailOf = new Map(details.map((detail) => [idOf(detail), detail]));
  const bankOf = new Map(banks.map((bank) => [idOf(bank), bank]));
  return ids.map((journalId) => {
    const journal = journals.find((candidate) => idOf(candidate) === journalId);
    const lines = journal.transactionDetail.map((detailId) => detailOf.get(idOf(detailId))).filter(Boolean);
    const amount = lines.reduce(
      (sum, line) => (idOf(line.account) === idOf(sourceAccount) ? sum + (line.debit || 0) - (line.credit || 0) : sum),
      0
    );
    const sourceLine = lines.find(
      (line) => idOf(line.account) !== idOf(sourceAccount) && bankOf.has(idOf(line.account)) && line.credit > 0
    );
    if (amount <= 0 || !sourceLine) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Jurnal ${journal.transactionNumber} bukan transfer masuk ke rekening terpilih`
      );
    }
    const bankSource = bankOf.get(idOf(sourceLine.account));
    return {
      journal: journal._id,
      amount,
      transactionNumber: journal.transactionNumber,
      transactionDate: journal.transactionDate,
      sourceAccountNumber: bankSource.accountNumber,
      sourceAccountName: bankSource.name,
      sourceBalanceAtSubmit: bankSource.amount,
    };
  });
};

const getFundingOptions = async (site, amount = 0) => {
  const [accounts, precision, openFunds] = await Promise.all([
    Account.find({
      site,
      isBankAndCash: true,
      isArchived: false,
      level: { $ne: 'header' },
      'subAccount.0': { $exists: false },
    })
      .setOptions({ autopopulate: false })
      .select('name accountNumber amount')
      .sort({ accountNumber: 1 })
      .lean(),
    getDecimalPrecision(site),
    PettyCashFund.find({ site, status: { $ne: FUND_STATUS.CLOSED } })
      .setOptions({ autopopulate: false })
      .select('account')
      .lean(),
  ]);
  const fundAccounts = new Set(openFunds.map((fund) => idOf(fund.account)));
  return {
    precision,
    accounts: accounts
      .filter((account) => !fundAccounts.has(idOf(account)))
      .map((account) => fundingSummary(account, amount, precision)),
  };
};

const getFundingView = async (request, site, options = {}) => {
  if (!request.depositAccount) return { funding: null, fundingTransferRefs: [] };
  const [account, journals, precision] = await Promise.all([
    Account.findOne({ _id: request.depositAccount, site })
      .setOptions({ autopopulate: false })
      .select('name accountNumber amount')
      .lean(),
    JournalTransaction.find({ _id: { $in: (request.fundingTransfers || []).map((row) => row.journal) }, site })
      .setOptions({ autopopulate: false })
      .select('transactionNumber transactionDate status')
      .lean(),
    options.precision ?? getDecimalPrecision(site),
  ]);
  const journalOf = new Map(journals.map((journal) => [idOf(journal), journal]));
  return {
    funding: account ? fundingSummary(account, request.amount, precision) : null,
    fundingTransferRefs: (request.fundingTransfers || []).map((row) => {
      const journal = journalOf.get(idOf(row.journal));
      return {
        journal: idOf(row.journal),
        transactionNumber: journal?.transactionNumber || null,
        transactionDate: journal?.transactionDate || null,
        status: journal?.status || null,
        amount: row.amount,
        sourceAccountNumber: row.sourceAccountNumber || null,
        sourceAccountName: row.sourceAccountName || null,
        sourceBalanceAtSubmit: row.sourceBalanceAtSubmit == null ? null : row.sourceBalanceAtSubmit,
      };
    }),
  };
};

module.exports = {
  shortageOf,
  getFundingAccount,
  fundingSummary,
  assertFundingAvailable,
  resolveFundingTransfers,
  getFundingOptions,
  getFundingView,
};
