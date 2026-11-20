/* eslint-disable no-console, no-restricted-syntax, no-await-in-loop */
/**
 * Delete every purchase document (test data made before the purchase flow was rebuilt) together with the journals
 * they posted, so the new flow starts clean. Account balances are computed from the journals when read, so nothing
 * else has to be recalculated.
 *
 *   npm run purchase:reset                       dry run: prints what would be deleted, changes nothing
 *   npm run purchase:reset -- --apply            deletes (one transaction per site)
 *   npm run purchase:reset -- --site=<siteId>    only one site
 *
 * Deleted: purchase requests, orders, receipts, bills, payment requests, vouchers, returns, their number counters,
 * the journals with a `PURCHASE*` source (and their reversals, details and audit logs), and the purchase approval
 * rules with the rights they gave (they are made again with the new defaults on first use).
 * A site whose purchase journal lines are already bank-reconciled is skipped.
 * Back up the database before --apply. Only for data that may be thrown away.
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { Site } = require('../src/models/site.model');
const { PURCHASE_NUMBER_TYPES } = require('../src/modules/purchase/purchase.constant');
const { APPROVAL_STEPS } = require('../src/modules/approval/approval.catalog');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const siteArg = args.find((arg) => arg.startsWith('--site='));

const DOCUMENT_COLLECTIONS = [
  'purchaserequests',
  'purchaseorders',
  'goodsreceipts',
  'purchasebills',
  'purchasepaymentrequests',
  'purchasepayments',
  'purchasereturns',
];
// approval steps of the purchase flow, current and removed ones
const PURCHASE_RULE_KEYS = [
  ...Object.values(APPROVAL_STEPS)
    .filter((step) => step.feature === 'PURCHASE')
    .map((step) => step.key),
  'PURCHASE_REQUEST',
  'PURCHASE_ORDER',
];

const resetSite = async (db, site) => {
  const siteId = site._id;
  const journals = db.collection('journaltransactions');
  const projection = { projection: { _id: 1, transactionDetail: 1 } };
  const sourced = await journals.find({ site: siteId, sourceType: /^PURCHASE/ }, projection).toArray();
  const reversals = await journals
    .find({ site: siteId, reverses: { $in: sourced.map((j) => j._id) } }, projection)
    .toArray();
  const all = [...sourced, ...reversals];
  const journalIds = all.map((j) => j._id);
  // a journal lists its lines in `transactionDetail`
  const detailIds = all.flatMap((j) => j.transactionDetail || []);
  const details = db.collection('journaltransactiondetails');
  const reconciled = await details.countDocuments({ _id: { $in: detailIds }, isReconciled: true });

  const counters = await db
    .collection('purchasesequences')
    .find({ _id: { $regex: `^${siteId}:(${PURCHASE_NUMBER_TYPES.join('|')}):` } }, { projection: { _id: 1 } })
    .toArray();

  const report = { site: String(siteId), name: site.name, documents: {}, journals: journalIds.length, reconciled };
  for (const name of DOCUMENT_COLLECTIONS) {
    report.documents[name] = await db.collection(name).countDocuments({ site: siteId });
  }
  report.journalDetails = detailIds.length;
  report.counters = counters.length;
  report.approvalRules = await db
    .collection('approvalrules')
    .countDocuments({ site: siteId, key: { $in: PURCHASE_RULE_KEYS } });
  report.approvalGrants = await db
    .collection('approvalgrants')
    .countDocuments({ site: siteId, ruleKey: { $in: PURCHASE_RULE_KEYS } });

  if (reconciled > 0) {
    report.skipped = 'Ada baris jurnal pembelian yang sudah direkonsiliasi bank; batalkan rekonsiliasinya dulu';
    return report;
  }
  if (!apply) return report;

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      for (const name of DOCUMENT_COLLECTIONS) {
        await db.collection(name).deleteMany({ site: siteId }, { session });
      }
      await details.deleteMany({ _id: { $in: detailIds } }, { session });
      await db.collection('journalauditlogs').deleteMany({ journal: { $in: journalIds } }, { session });
      await journals.deleteMany({ _id: { $in: journalIds } }, { session });
      await db.collection('purchasesequences').deleteMany({ _id: { $in: counters.map((c) => c._id) } }, { session });
      await db.collection('approvalrules').deleteMany({ site: siteId, key: { $in: PURCHASE_RULE_KEYS } }, { session });
      await db.collection('approvalgrants').deleteMany({ site: siteId, ruleKey: { $in: PURCHASE_RULE_KEYS } }, { session });
    });
    report.applied = true;
  } finally {
    await session.endSession();
  }
  return report;
};

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(async () => {
    const { db } = mongoose.connection;
    const filter = siteArg ? { _id: new mongoose.Types.ObjectId(siteArg.split('=')[1]) } : {};
    const sites = await Site.find(filter).select('_id name').lean();
    const reports = [];
    for (const site of sites) {
      reports.push(await resetSite(db, site));
    }
    console.log(JSON.stringify(reports, null, 2));
    console.log(apply ? 'Applied: purchase data deleted.' : 'Dry run: nothing deleted. Use --apply to delete.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Purchase reset failed:', err);
    process.exit(1);
  });
