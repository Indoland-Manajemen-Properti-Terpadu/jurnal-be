const { installmentsDue, isFullyDepreciated } = require('./asset.depreciation');
const { JOURNAL_SOURCE } = require('./asset.constant');
const { roundMoney } = require('../../utils/money');
const journalService = require('../journal/journal.service');
const { todayJakarta } = require('./asset.import.rules');

const createCatchUpJournal = async (asset, site, actor, session, through, precision, source = 'import') => {
  const due = installmentsDue(asset, through);
  if (!due.length) return { amount: 0, journal: null };
  const updatedAsset = asset;
  const amount = roundMoney(
    due.reduce((total, row) => total + row.amount, 0),
    2
  );
  if (amount <= 0) return { amount: 0, journal: null };
  const today = new Date(`${todayJakarta()}T00:00:00.000Z`);
  const description = `Penyusutan catch-up Aset ${asset.code} - ${asset.name}`;
  const journal = await journalService.createJournalTransaction(
    {
      site,
      transactionDate: today,
      notes: description,
      transactionDetail: [
        { account: asset.deprExpenseAccount, description, debit: amount, credit: 0 },
        { account: asset.accumDeprAccount, description, debit: 0, credit: amount },
      ],
      tags: asset.tags.map((tag) => String(tag._id || tag)),
      sourceType: JOURNAL_SOURCE.DEPRECIATION,
      sourceId: asset._id,
      externalId: `asset-${asset._id}-depr-${source}-${due[due.length - 1].month}`,
    },
    session,
    actor,
    { skipAuditLog: true }
  );
  updatedAsset.accumulatedDepreciation = roundMoney(updatedAsset.accumulatedDepreciation + amount, 2);
  updatedAsset.netBookValue = roundMoney(updatedAsset.acquisitionCost - updatedAsset.accumulatedDepreciation, 2);
  updatedAsset.depreciatedThrough = due[due.length - 1].month;
  if (isFullyDepreciated(updatedAsset)) updatedAsset.status = 'fully_depreciated';
  await updatedAsset.save({ session });
  return { amount: roundMoney(amount, precision), journal };
};

module.exports = { createCatchUpJournal };
