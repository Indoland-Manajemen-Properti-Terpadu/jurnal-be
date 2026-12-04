/* eslint-disable no-console, no-restricted-syntax, no-await-in-loop */
/**
 * Add the stock movement omitted by a legacy posted purchase return, only when its existing
 * inventory journal credit equals the stock value that would leave at today's moving average.
 * The dry run makes no writes. An unequal value needs a separately reviewed reconciliation.
 *
 * node scripts/backfill-purchase-return-stock.js --site=<24-char-id> --return=RB/2026/12/0001
 * node scripts/backfill-purchase-return-stock.js --site=<24-char-id> --return=RB/2026/12/0001 --apply
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { PurchaseReturn } = require('../src/modules/purchaseReturn/purchaseReturn.model');
const { PurchaseBill } = require('../src/modules/purchaseBill/purchaseBill.model');
const { GoodsReceipt } = require('../src/modules/goodsReceipt/goodsReceipt.model');
const { StockMovement } = require('../src/modules/stock/stockMovement.model');
const { StockBalance } = require('../src/modules/stock/stockBalance.model');
const { JournalTransaction } = require('../src/modules/journal/journal.model');
const { JournalTransactionDetail } = require('../src/modules/journal/journalDetail.model');
const { resolveItemAccounts } = require('../src/modules/purchase/purchaseAccounts');
const stockService = require('../src/modules/stock/stock.service');
const stockCalc = require('../src/modules/stock/stock.calc');
const { MOVEMENT_TYPE, STOCK_SOURCE } = require('../src/modules/stock/stock.constant');

const idOf = (value) => (value && value._id ? value._id : value) || null;
const keyOf = (product, warehouse) => `${product}:${warehouse}`;

const planFor = async (site, number, session) => {
  const scope = { site, transactionNumber: number };
  const doc = await PurchaseReturn.findOne(scope)
    .setOptions({ autopopulate: false })
    .session(session || null);
  if (!doc || doc.status !== 'POSTED' || !doc.journalTransaction) {
    throw new Error('Retur harus POSTED dan memiliki jurnal asli');
  }
  const existing = await StockMovement.exists({ site, sourceType: STOCK_SOURCE.PURCHASE_RETURN, sourceId: doc._id }).session(
    session || null
  );
  if (existing) throw new Error('Retur sudah memiliki mutasi stok; tidak boleh diulang');
  const bill = await PurchaseBill.findOne({ _id: doc.bill, site })
    .setOptions({ autopopulate: false })
    .session(session || null);
  if (!bill) throw new Error('Faktur retur tidak ditemukan');
  const journal = await JournalTransaction.findOne({ _id: doc.journalTransaction, site, status: 'ACTIVE' })
    .setOptions({ autopopulate: false })
    .session(session || null);
  if (!journal) throw new Error('Jurnal retur aktif tidak ditemukan');
  const details = await JournalTransactionDetail.find({ _id: { $in: journal.transactionDetail }, site })
    .setOptions({ autopopulate: false })
    .session(session || null);
  const accountOf = await resolveItemAccounts(
    doc.items.map((line) => {
      const item = bill.items.id(line.billItem);
      if (!item) throw new Error('Baris faktur retur tidak ditemukan');
      return { product: idOf(item.product), account: idOf(item.account), tax: idOf(item.tax), taxAmount: line.taxAmount };
    }),
    site,
    session
  );
  const candidates = [];
  for (const [index, line] of doc.items.entries()) {
    if (accountOf[index].isInventory) {
      const billItem = bill.items.id(line.billItem);
      let warehouse = idOf(doc.warehouse);
      if (!warehouse && billItem.goodsReceipt) {
        const receipt = await GoodsReceipt.findOne({ _id: billItem.goodsReceipt, site })
          .setOptions({ autopopulate: false })
          .select('warehouse')
          .session(session || null);
        warehouse = receipt && idOf(receipt.warehouse);
      }
      if (!warehouse) throw new Error(`Gudang untuk baris retur ${index + 1} tidak diketahui`);
      candidates.push({
        itemId: line._id,
        product: idOf(line.product),
        warehouse,
        quantity: line.quantity,
        account: accountOf[index].expenseAccount,
      });
    }
  }
  if (candidates.length === 0) throw new Error('Retur tidak memiliki baris persediaan');
  const balances = new Map();
  const journalCredits = new Map();
  details.forEach((entry) => {
    const account = String(idOf(entry.account));
    journalCredits.set(account, (journalCredits.get(account) || 0) + Number(entry.credit || 0) - Number(entry.debit || 0));
  });
  const plannedCredits = new Map();
  const rows = [];
  for (const candidate of candidates) {
    const key = keyOf(candidate.product, candidate.warehouse);
    if (!balances.has(key)) {
      const balance = await StockBalance.findOne({ site, product: candidate.product, warehouse: candidate.warehouse })
        .setOptions({ autopopulate: false })
        .session(session || null);
      if (!balance) throw new Error(`Saldo stok tidak ditemukan: ${key}`);
      balances.set(key, { quantity: balance.quantity, value: balance.value });
    }
    const result = stockCalc.issue(balances.get(key), candidate.quantity);
    balances.set(key, result.balance);
    const account = String(candidate.account);
    plannedCredits.set(account, (plannedCredits.get(account) || 0) - result.movement.value);
    rows.push({ ...candidate, value: -result.movement.value });
  }
  for (const [account, amount] of plannedCredits) {
    if (Math.abs(amount - (journalCredits.get(account) || 0)) > 0.005) {
      throw new Error(
        `Akun persediaan ${account}: jurnal ${
          journalCredits.get(account) || 0
        }, stok ${amount}; rekonsiliasi manual diperlukan`
      );
    }
  }
  return { doc, journal, rows };
};

const main = async (args) => {
  const site = (args.find((arg) => arg.startsWith('--site=')) || '').slice(7);
  const number = (args.find((arg) => arg.startsWith('--return=')) || '').slice(9);
  const apply = args.includes('--apply');
  if (!mongoose.isValidObjectId(site) || !number || args.some((arg) => !/^(--site=|--return=|--apply$)/.test(arg))) {
    throw new Error('Usage: node scripts/backfill-purchase-return-stock.js --site=<id> --return=<number> [--apply]');
  }
  await mongoose.connect(config.mongoose.url, { ...config.mongoose.options, autoCreate: false, autoIndex: false });
  try {
    if (!apply) {
      const plan = await planFor(site, number);
      console.log(JSON.stringify({ mode: 'dry-run', site, number, rows: plan.rows }));
      return;
    }
    await stockService.runInTransaction(async (session) => {
      const plan = await planFor(site, number, session);
      for (const row of plan.rows) {
        await stockService.issue({
          site,
          product: row.product,
          warehouse: row.warehouse,
          quantity: row.quantity,
          date: new Date(),
          type: MOVEMENT_TYPE.PURCHASE_RETURN,
          source: { type: STOCK_SOURCE.PURCHASE_RETURN, id: plan.doc._id, itemId: row.itemId },
          journalTransaction: plan.journal._id,
          userId: idOf(plan.doc.postedBy) || idOf(plan.doc.createdBy),
          session,
        });
      }
      console.log(JSON.stringify({ mode: 'apply', site, number, rows: plan.rows }));
    });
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
