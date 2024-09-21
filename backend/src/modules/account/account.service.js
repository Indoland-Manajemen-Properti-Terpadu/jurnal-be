const httpStatus = require('http-status');
const moment = require('moment');
const { Account } = require('./account.model');
const ApiError = require('../../utils/ApiError');
const { AccountDraft } = require('./accountDraft.model');
const { ld } = require('../../utils/lodash');
const { idMap } = require('../../utils/arrayMap');

module.exports.getDraftCashAccount = async (site) => {
  const accountDraftExist = await AccountDraft.findOne({ site, deleted: false });
  return accountDraftExist;
};

module.exports.draftCashAccount = async (data, site) => {
  const accountDraftExist = await AccountDraft.findOne({ period: data.period, site, deleted: false });
  if (accountDraftExist) throw new ApiError(httpStatus.BAD_REQUEST, `Data draft sudah ada ID:${accountDraftExist.id}`);

  const checkAccounts = await Account.find({ _id: { $in: data.accounts.map(idMap) }, site });
  if (checkAccounts.length !== data.accounts.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Data account salah');
  }

  const accountDraft = new AccountDraft({ ...data, site });
  await accountDraft.save();

  return accountDraft;
};

module.exports.commitCashAccount = async (draftId, data, site) => {
  let accountDraft = data || [];
  let accountIds = (data.accounts || []).map(idMap);
  if (draftId) {
    accountDraft = await AccountDraft.findOne({ _id: draftId, site, deleted: false });
    if (!accountDraft) throw new ApiError(httpStatus.BAD_REQUEST, 'Data draft tidak ditemukan');
    accountIds = accountDraft.accounts.map(idMap);
  }
  const accounts = await Account.find({ _id: { $in: accountIds }, site });
  if (accounts.length !== accountIds.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Data account salah');
  }
  const draftAmount = ld.keyBy(accountDraft.accounts, 'id');
  accounts.forEach(async (account) => {
    const accountModel = account;
    accountModel.amount += draftAmount[accountModel.id].debit || 0;
    accountModel.amount -= draftAmount[accountModel.id].credit || 0;
    accountModel.isPublished = true;
    await accountModel.save();
  });

  const acocuntDrafts = await AccountDraft.find({ site, deleted: false });
  acocuntDrafts.forEach(async (accDraft) => {
    const accountDraftModel = accDraft;
    accountDraftModel.deleted = true;
    accountDraftModel.publishedDate = moment().format('YYYY-MM-DD HH:mm:ss');
    await accountDraftModel.save();
  });
  return accounts;
};
