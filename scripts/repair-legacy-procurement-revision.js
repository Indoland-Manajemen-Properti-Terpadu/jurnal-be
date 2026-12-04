/* eslint-disable no-console */
/**
 * Repair one legacy procurement rejection that was a revision request but incorrectly locked its vendor.
 * No write without an explicit site, document number and --apply. Review the dry-run output first.
 *
 * node scripts/repair-legacy-procurement-revision.js --request=FPPBJ/2026/12/0031
 * node scripts/repair-legacy-procurement-revision.js --site=<24-char-id> --request=FPPBJ/2026/12/0031 --apply
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { PurchaseRequest } = require('../src/modules/purchaseRequest/purchaseRequest.model');
const rules = require('../src/modules/purchaseRequest/procurement.rules');

const idOf = (value) => String((value && value._id) || value || '');

const planFor = (doc) => {
  if (doc.status !== 'IN_PROCUREMENT' || doc.procurement.status !== 'REJECTED') {
    throw new Error('FPPBJ harus dalam pengadaan dengan status REJECTED');
  }
  if ((doc.procurement.rejectionHistory || []).length) throw new Error('Sudah ada riwayat penolakan baru');
  if ((doc.procurement.rejectedWinners || []).length !== 1 || doc.procurement.winner) {
    throw new Error('Perbaikan hanya untuk satu pemenang lama yang terkunci dan pemenang sekarang kosong');
  }
  if ((doc.purchaseOrders || []).length) throw new Error('FPPBJ sudah punya PO/SPK');
  const rejected = doc.procurement.rejectedWinners[0];
  const winner = idOf(rejected.vendor);
  if (!(doc.procurement.quotes || []).some((quote) => idOf(quote.vendor) === winner)) {
    throw new Error('Penawaran vendor lama tidak ditemukan');
  }
  const history = {
    rejectKind: 'REVISION',
    reason: rejected.reason || doc.rejectionReason || 'Revisi pengadaan lama',
    rejectedAt: rejected.rejectedAt || doc.rejectedAt,
    rejectedBy: rejected.rejectedBy || doc.rejectedBy,
    winner: rejected.vendor,
    amount: rejected.amount || doc.procurement.amount || 0,
    // The original submission cannot be reconstructed after edits made before this repair.
    snapshot: rules.submissionSnapshot(doc.items, doc.procurement),
    legacy: true,
  };
  if (!history.rejectedAt || !history.rejectedBy) throw new Error('Waktu atau approver penolakan tidak tersedia');
  return { winner, history };
};

const main = async (args) => {
  const number = (args.find((arg) => arg.startsWith('--request=')) || '').slice(10);
  const site = (args.find((arg) => arg.startsWith('--site=')) || '').slice(7);
  const apply = args.includes('--apply');
  if (!number || (site && !mongoose.isValidObjectId(site)) || (apply && !site)) {
    throw new Error('Usage: node scripts/repair-legacy-procurement-revision.js --request=<number> [--site=<id> --apply]');
  }
  await mongoose.connect(config.mongoose.url, { ...config.mongoose.options, autoCreate: false, autoIndex: false });
  try {
    const doc = await PurchaseRequest.findOne({ transactionNumber: number, ...(site ? { site } : {}) }).setOptions({
      autopopulate: false,
    });
    if (!doc) throw new Error('FPPBJ tidak ditemukan');
    const plan = planFor(doc);
    console.log(
      JSON.stringify({
        mode: apply ? 'apply' : 'dry-run',
        site: idOf(doc.site),
        number,
        winner: plan.winner,
        history: plan.history,
      })
    );
    if (!apply) return;
    const result = await PurchaseRequest.collection.updateOne(
      { _id: doc._id, site: doc.site, updatedAt: doc.updatedAt, 'procurement.status': 'REJECTED' },
      {
        $set: {
          'procurement.winner': plan.winner,
          'procurement.rejectedWinners': [],
          'procurement.rejectionHistory': [plan.history],
          'procurement.revisionNote': '',
          updatedAt: new Date(),
        },
      }
    );
    if (result.matchedCount !== 1) throw new Error('FPPBJ berubah setelah dry-run; ulangi pemeriksaan');
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { planFor };
