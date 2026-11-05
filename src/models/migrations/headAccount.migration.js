/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
/**
 * Head account migration. A head account only groups its sub accounts and is never posted to, so every head that
 * still has postings or is still used as a default account is moved to a new sub account "<name> - Umum":
 *
 *  1. sub accounts get `headAccount` and `level: 'sub'`, dangling sub account ids are removed;
 *  2. a head with journal history, an opening balance, or any reference (see account.references.js) gets a sub account;
 *  3. its journal details, opening balance snapshot and draft rows move to that sub account;
 *  4. every reference to the head (mappings, taxes, products, payment methods, contacts, documents...) points to it;
 *  5. the old `taxType` value is copied to `defaultTax` when it names a tax of the site.
 *
 * Not part of the automatic startup migrations (it moves data): run `npm run migrate:head-accounts` (dry run, only
 * prints the report), then `npm run migrate:head-accounts -- --apply`. Safe to run again.
 */
const mongoose = require('mongoose');
const logger = require('../../config/logger');
// registered for the autopopulate of `site` on accounts, details and taxes: a script does not boot the app
require('../site.model');
const { Account } = require('../../modules/account/account.model');
const { AccountDraft } = require('../../modules/account/accountDraft.model');
const { JournalTransactionDetail } = require('../../modules/journal/journalDetail.model');
const { Tax } = require('../../modules/tax/tax.model');
const { isHeadAccount, idOf, nextSubAccountNumber } = require('../../modules/account/account.hierarchy');
const { findReferencesTo, repointReferences } = require('../../modules/account/account.references');

const GENERAL_SUB_SUFFIX = ' - Umum';

const backfillHierarchy = async (site, accounts, { dryRun, session }) => {
  const byId = new Map(accounts.map((a) => [idOf(a), a]));
  const report = { subsLinked: 0, danglingRemoved: 0 };
  for (const head of accounts) {
    const ids = (head.subAccount || []).map(idOf);
    const existing = ids.filter((id) => byId.has(id));
    const dangling = ids.filter((id) => !byId.has(id));
    const toLink = existing.filter((id) => {
      const sub = byId.get(id);
      return idOf(sub.headAccount) !== idOf(head) || sub.level !== 'sub';
    });
    report.subsLinked += toLink.length;
    report.danglingRemoved += dangling.length;
    if (!dryRun) {
      if (toLink.length > 0) {
        await Account.updateMany({ _id: { $in: toLink } }, { $set: { headAccount: head._id, level: 'sub' } }, { session });
      }
      if (dangling.length > 0) {
        await Account.updateOne({ _id: head._id }, { $pull: { subAccount: { $in: dangling } } }, { session });
      }
    }
  }
  logger.info('Head account migration: hierarchy backfilled', { site: String(site), ...report });
  return report;
};

const copyTaxType = async (site, { dryRun, session }) => {
  const rows = await Account.collection
    .find(
      { site, taxType: { $exists: true } },
      { projection: { taxType: 1, subAccount: 1, defaultTax: 1 }, ...(session ? { session } : {}) }
    )
    .toArray();
  const taxes = await Tax.find({ site }, 'name taxCode').setOptions({ autopopulate: false }).lean();
  const byKey = new Map();
  taxes.forEach((t) => {
    byKey.set(String(t.name).toLowerCase(), t);
    if (t.taxCode) byKey.set(String(t.taxCode).toLowerCase(), t);
  });

  const report = { copied: 0, cleared: 0, unmatched: [] };
  for (const row of rows) {
    const text = row.taxType ? String(row.taxType).trim() : '';
    const tax = text ? byKey.get(text.toLowerCase()) : null;
    const isHead = Array.isArray(row.subAccount) && row.subAccount.length > 0;
    if (tax && !isHead) {
      report.copied += 1;
      if (!dryRun) {
        await Account.collection.updateOne(
          { _id: row._id },
          { $set: { defaultTax: row.defaultTax || tax._id }, $unset: { taxType: '' } },
          { session }
        );
      }
    } else if (!text) {
      report.cleared += 1;
      if (!dryRun) await Account.collection.updateOne({ _id: row._id }, { $unset: { taxType: '' } }, { session });
    } else {
      // kept as is: nothing in the tax settings matches this value
      report.unmatched.push({ accountId: String(row._id), taxType: text });
    }
  }
  return report;
};

const migrateSite = async (site, { dryRun }) => {
  const session = dryRun ? null : await mongoose.startSession();
  if (session) session.startTransaction();
  try {
    const accounts = await Account.find({ site, deleted: false })
      .setOptions({ autopopulate: false })
      .session(session)
      .lean();
    const report = { site: String(site), heads: [] };

    report.hierarchy = await backfillHierarchy(site, accounts, { dryRun, session });
    report.taxType = await copyTaxType(site, { dryRun, session });

    const heads = accounts.filter(isHeadAccount);
    const headIds = heads.map((h) => h._id);
    const withHistory = new Set(
      (
        await JournalTransactionDetail.aggregate([
          { $match: { account: { $in: headIds } } },
          { $group: { _id: '$account' } },
        ]).session(session)
      ).map((r) => String(r._id))
    );
    const references = await findReferencesTo(headIds, { session });
    const drafts = await AccountDraft.find({ site, 'accounts.account': { $in: headIds } })
      .setOptions({ autopopulate: false })
      .session(session)
      .lean();
    const inDraft = new Set(
      drafts.flatMap((d) =>
        d.accounts.filter((row) => (row.debit || 0) > 0 || (row.credit || 0) > 0).map((row) => String(row.account))
      )
    );

    const used = new Set(accounts.map((a) => a.accountNumber));
    for (const head of heads) {
      const key = String(head._id);
      const hasSnapshot = (head.debit || 0) > 0 || (head.credit || 0) > 0 || (head.amount || 0) !== 0;
      const needsSub = withHistory.has(key) || references.has(key) || inDraft.has(key) || hasSnapshot;
      if (needsSub) {
        const siblings = accounts.filter((a) => (head.subAccount || []).map(idOf).includes(idOf(a)));
        const number = nextSubAccountNumber(
          head.accountNumber,
          siblings.map((s) => s.accountNumber),
          used
        );
        used.add(number);
        const entry = {
          headId: key,
          headNumber: head.accountNumber,
          headName: head.name,
          newSubNumber: number,
          newSubName: `${head.name}${GENERAL_SUB_SUFFIX}`,
          journalDetails: await JournalTransactionDetail.countDocuments({ account: head._id }).session(session),
          references: await repointReferences(head._id, head._id, { dryRun: true, session }),
        };

        if (!dryRun) {
          const [sub] = await Account.create(
            [
              {
                site,
                accountNumber: number,
                name: entry.newSubName,
                category: head.category,
                isContra: head.isContra,
                desc: 'Dibuat otomatis dari migrasi akun induk',
                level: 'sub',
                headAccount: head._id,
                isLocked: withHistory.has(key),
                amount: head.amount || 0,
                debit: head.debit || 0,
                credit: head.credit || 0,
                isAllUser: true,
              },
            ],
            { session }
          );
          await Account.updateOne(
            { _id: head._id },
            { $addToSet: { subAccount: sub._id }, $set: { amount: 0, debit: 0, credit: 0, defaultTax: null } },
            { session }
          );
          // the whole history moves at once, so the running balance kept on every detail stays correct
          await JournalTransactionDetail.updateMany({ account: head._id }, { $set: { account: sub._id } }, { session });
          await AccountDraft.updateMany(
            { site, 'accounts.account': head._id },
            { $set: { 'accounts.$[row].account': sub._id } },
            { arrayFilters: [{ 'row.account': head._id }], session }
          );
          entry.references = await repointReferences(head._id, sub._id, { session });
          entry.newSubId = String(sub._id);
          logger.info('Head account migration: head moved to sub account', {
            site: String(site),
            head: head.accountNumber,
            sub: number,
          });
        }
        report.heads.push(entry);
      }
    }

    if (!dryRun) {
      // nothing may point to a head account any more
      const left = await findReferencesTo(
        heads.map((h) => h._id),
        { session }
      );
      const stillUsed = (
        await JournalTransactionDetail.aggregate([
          { $match: { account: { $in: heads.map((h) => h._id) } } },
          { $group: { _id: '$account' } },
        ]).session(session)
      ).length;
      if (left.size > 0 || stillUsed > 0) {
        throw new Error(`Head accounts of site ${site} are still used after the migration, rolled back`);
      }
      await session.commitTransaction();
    }
    return report;
  } catch (error) {
    if (session) await session.abortTransaction();
    throw error;
  } finally {
    if (session) session.endSession();
  }
};

/**
 * @param {Object} [options]
 * @param {boolean} [options.dryRun=true] only build the report
 * @param {string} [options.siteId] a single site
 * @returns {Promise<Array<Object>>} one report per site
 */
const migrate = async ({ dryRun = true, siteId = null } = {}) => {
  const sites = siteId ? [new mongoose.Types.ObjectId(siteId)] : await Account.distinct('site', { deleted: false });
  const reports = [];
  for (const site of sites) {
    reports.push(await migrateSite(site, { dryRun }));
  }
  return reports;
};

module.exports = { migrate, GENERAL_SUB_SUFFIX };
