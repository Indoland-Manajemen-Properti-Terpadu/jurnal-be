const httpStatus = require('http-status');
const moment = require('moment');
const ApiError = require('../../utils/ApiError');
const { Account } = require('../account/account.model');
const { BankStatement } = require('../bankReconciliation/bankStatement.model');
const mutasibank = require('./mutasibank.client');
const { BankConnection } = require('./bankConnection.model');
const { toStatementFields } = require('./bankConnection.calc');

const MAX_SYNC_DAYS = 31;

const getConnection = async (id, site) => {
  const connection = await BankConnection.findOne({ _id: id, site, deleted: false });
  if (!connection) throw new ApiError(httpStatus.NOT_FOUND, 'Bank connection not found');
  return connection;
};

const withLiveStatus = (connection, live) => ({
  ...connection.toJSON(),
  status: live
    ? {
        accountName: live.account_name,
        balance: live.balance,
        isActive: live.is_active,
        botStatus: live.bot_status,
        message: live.last_bot_status,
        lastActivity: live.last_bot_activity,
        nextProcess: live.next_bot_process,
        errorTry: live.error_try,
      }
    : null,
});

/** Banks the user can pick in the connect form. Maintenance banks are returned flagged, not hidden. */
const listBanks = async () => {
  const banks = await mutasibank.listBanks();
  return banks
    .filter((b) => b.is_active)
    .map((b) => ({
      // several banks share a module (e.g. bsi_cuz), so `module` is not a key
      id: b.id,
      bank: b.bank_name,
      name: b.ibank_name,
      module: b.module_name,
      isMaintenance: !!b.is_maintenance,
      internetBankingUrl: b.internet_banking_url,
    }));
};

const listConnections = async (site) => {
  const connections = await BankConnection.find({ site, deleted: false }).sort({ createdAt: -1 });
  if (connections.length === 0) return [];
  const live = await mutasibank.listAccounts();
  const byId = new Map(live.map((a) => [a.id, a]));
  return connections.map((c) => withLiveStatus(c, byId.get(c.mutasibankId)));
};

const getConnectionStatus = async (id, site) => {
  const connection = await getConnection(id, site);
  const [live, logs] = await Promise.all([
    mutasibank.getAccount(connection.mutasibankId),
    mutasibank.getLog(connection.mutasibankId),
  ]);
  return { ...withLiveStatus(connection, live), logs };
};

/**
 * Connects a Kas & Bank account. E-banking username/password are forwarded to Mutasibank and never stored or logged.
 */
const connect = async ({ site, userId, accountId, bank, module, accountNo, username, password }) => {
  const account = await Account.findOne({ _id: accountId, site, isBankAndCash: true, deleted: false });
  if (!account) throw new ApiError(httpStatus.BAD_REQUEST, 'Account is not a Kas & Bank account');
  if (await BankConnection.exists({ site, account: account.id, deleted: false })) {
    throw new ApiError(httpStatus.CONFLICT, 'This account is already connected to a bank');
  }

  await mutasibank.createAccount({ bank, account_no: accountNo, username, password, ...(module && { module }) });

  // create returns no body, so find what was just made. Match on account_no only: list_bank names differ from the `bank` shown in /accounts. Highest id wins.
  const live = await mutasibank.listAccounts();
  const created = live.filter((a) => String(a.account_no) === accountNo).sort((a, b) => b.id - a.id)[0];
  if (!created) throw new ApiError(httpStatus.BAD_GATEWAY, 'Bank account was not found on Mutasibank after creation');

  const connection = await BankConnection.create({
    site,
    account: account.id,
    bank,
    module: module || created.module || null,
    accountNo,
    mutasibankId: created.id,
    createdBy: userId,
  });
  return withLiveStatus(connection, created);
};

const submitOtp = async (id, site, { token1, token2 }) => {
  const connection = await getConnection(id, site);
  await mutasibank.inputToken(connection.mutasibankId, { token1, ...(token2 && { token2 }) });
  return { submitted: true };
};

const rerun = async (id, site) => {
  const connection = await getConnection(id, site);
  await mutasibank.rerun(connection.mutasibankId);
  return { queued: true };
};

/**
 * Pulls statements into BankStatement. Idempotent: `reference = mb:<transaction_id>` is the key, and rows the user
 * deleted stay deleted (the match ignores the `deleted` flag).
 */
const syncStatements = async (id, site, { dateFrom, dateTo }) => {
  const connection = await getConnection(id, site);
  const to = moment(dateTo || undefined).startOf('day');
  const from = dateFrom ? moment(dateFrom).startOf('day') : to.clone().subtract(7, 'days');
  if (from.isAfter(to) || to.diff(from, 'days') > MAX_SYNC_DAYS) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Date range must be 0-${MAX_SYNC_DAYS} days`);
  }

  const rows = await mutasibank.getStatements(connection.mutasibankId, from.format('YYYY-MM-DD'), to.format('YYYY-MM-DD'));
  const statements = rows.map(toStatementFields).filter(Boolean);

  let inserted = 0;
  if (statements.length > 0) {
    const result = await BankStatement.bulkWrite(
      statements.map((s) => ({
        updateOne: {
          filter: { account: connection.account, site, reference: s.reference },
          update: { $setOnInsert: { ...s, account: connection.account, site, deleted: false } },
          upsert: true,
        },
      }))
    );
    inserted = result.upsertedCount;
  }

  connection.lastSyncAt = new Date();
  connection.lastSyncCount = inserted;
  await connection.save();
  return {
    fetched: rows.length,
    skippedInvalid: rows.length - statements.length,
    inserted,
    duplicates: statements.length - inserted,
  };
};

const disconnect = async (id, site) => {
  const connection = await getConnection(id, site);
  await mutasibank.deleteAccount(connection.mutasibankId);
  await connection.delete();
  return { disconnected: true };
};

module.exports = { listBanks, listConnections, getConnectionStatus, connect, submitOtp, rerun, syncStatements, disconnect };
