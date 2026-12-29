/* eslint-disable no-await-in-loop, no-restricted-syntax */
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');
const { roundMoney } = require('../../utils/money');
const { round } = require('../../utils/math');
const { MENU, ACCESS_ROLE_DEFAULT } = require('../../constant/roles');
const { AccessRole } = require('../../models/roleMenus/accessRole.model');
const { Menu } = require('../../models/roleMenus/menu.model');
const { MenuAccessRolePermission } = require('../../models/roleMenus/menuAccessRolePermission.model');
const { User } = require('../../models/user.model');
const { StockOpening } = require('./opening.model');
const { StockMovement } = require('./stockMovement.model');
const { StockOpname } = require('./stockOpname.model');
const { MOVEMENT_TYPE, STOCK_SOURCE, VALUE_PRECISION } = require('./stock.constant');
const stock = require('./stock.service');
const { assertNotFrozen } = require('./stock.freeze');
const { Warehouse } = require('../warehouse/warehouse.model');
const { Product } = require('../product/product.model');
const { Account } = require('../account/account.model');
const { AccountDraft } = require('../account/accountDraft.model');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { assertPeriodOpen } = require('../purchase/purchase.common');
const journal = require('../journal/journal.service');
const settings = require('../setting/setting.service');
const { day, dateOf } = require('./opening.file');

const fail = (message) => {
  throw new ApiError(400, message);
};
const id = (v) => String(v?._id || v);
const available = { isActive: true, deleted: { $ne: true } };
const validId = (v) => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);
async function catalog(site, session = null) {
  const precision = await settings.getDecimalPrecision(site);
  const warehouses = await Warehouse.find({ site, ...available })
    .select('code name')
    .session(session)
    .lean();
  const products = await Product.find({
    site,
    deleted: { $ne: true },
    productType: { $in: ['goods', null] },
    'inventoryInfo.isTracked': true,
  })
    .setOptions({ autopopulate: false })
    .select('name sku unit inventoryInfo.inventoryAccount')
    .populate('unit', 'name')
    .session(session)
    .lean();
  const accounts = await Account.find({
    site,
    deleted: { $ne: true },
    isArchived: { $ne: true },
    $or: [
      { accountNumber: '3-10000' },
      { _id: { $in: products.map((p) => p.inventoryInfo.inventoryAccount).filter(Boolean) } },
    ],
  })
    .setOptions({ autopopulate: false })
    .select('accountNumber debit credit')
    .session(session)
    .lean();
  const draft = await AccountDraft.findOne({ site, deleted: { $ne: true } })
    .setOptions({ autopopulate: false })
    .session(session)
    .lean();
  const warnings = new Set(
    (draft?.publishedDate ? [] : draft?.accounts || []).filter((a) => a.debit || a.credit).map((a) => id(a.account))
  );
  const byAccount = new Map(accounts.map((a) => [id(a), a]));
  products.forEach((p) => {
    const account = byAccount.get(id(p.inventoryInfo.inventoryAccount));
    Object.assign(p, {
      account,
      warning: Boolean(account && (account.debit || account.credit || warnings.has(id(account)))),
    });
  });
  return {
    precision,
    warehouses,
    products,
    byProduct: new Map(products.map((p) => [id(p), p])),
    equity: accounts.find((a) => a.accountNumber === '3-10000'),
  };
}
async function validate(group, site, refs, session = null, exclude = null) {
  if (!group || typeof group !== 'object') fail('Data stok awal wajib diisi.');
  const { warehouse, date, lines, note } = group;
  if (note !== undefined && (typeof note !== 'string' || note.length > 1000)) fail('Catatan maksimal 1.000 karakter.');
  const w = refs.warehouses.find((item) => id(item) === warehouse);
  if (!w) fail('Pilih gudang aktif.');
  if (typeof date !== 'string' || !date || dateOf(date) !== date || date > day(new Date()))
    fail('Tanggal stok awal tidak valid atau melewati hari ini.');
  const when = new Date(date);
  await assertPeriodOpen(when, site);
  await assertNotFrozen(site, warehouse, session);
  if (!Array.isArray(lines) || !lines.length || lines.length > 5000) fail('Isi 1 sampai 5.000 produk.');
  const seen = new Set();
  const accounts = new Set();
  if (!refs.equity) fail('Akun 3-10000 Ekuitas Saldo Awal tidak tersedia.');
  accounts.add(id(refs.equity));
  let warning = false;
  const normalized = lines.map((line) => {
    const p = refs.byProduct.get(line?.product);
    if (!p) fail('Pilih produk barang yang dilacak.');
    if (seen.has(id(p))) fail(`Produk ganda: ${p.name}`);
    seen.add(id(p));
    const { quantity, unitCost } = line;
    if (
      ![quantity, unitCost].every((n) => Number.isFinite(n) && n > 0 && round(n, 4) === n) ||
      quantity * unitCost > Number.MAX_SAFE_INTEGER / 10000 ||
      !round(quantity * unitCost, VALUE_PRECISION)
    )
      fail(`${p.name}: jumlah dan harga harus positif, maksimal 4 desimal dan nilai harus dapat dibukukan.`);
    if (!p.account || id(p.account) === id(refs.equity)) fail(`Periksa akun Persediaan ${p.name}`);
    accounts.add(id(p.account));
    warning = warning || p.warning;
    return { product: id(p), name: p.name, quantity, unitCost };
  });
  await assertPostableAccounts([...accounts], { session, force: true });
  const product = { $in: [...seen] };
  const conflict = await StockOpening.findOne({
    site,
    warehouse,
    active: true,
    'lines.product': product,
    ...(exclude ? { _id: { $ne: exclude } } : {}),
  }).session(session);
  if (conflict) fail(`Produk sudah diajukan atau disetujui di ${conflict.number}`);
  // Cancelled openings and their reversals are not business transactions.
  const start = moment.tz(date, 'Asia/Jakarta');
  const prior = await StockMovement.findOne({
    site,
    warehouse,
    product,
    sourceType: { $ne: STOCK_SOURCE.OPENING },
    movementDate: { $lt: start.clone().add(1, 'day').toDate() },
  }).session(session);
  if (prior) fail(`${refs.byProduct.get(id(prior.product)).name}: tanggal harus sebelum transaksi pertama di gudang.`);
  const count = await StockOpname.findOne({
    site,
    warehouse,
    status: 'posted',
    date: { $gte: start.toDate() },
    'lines.product': product,
  }).session(session);
  if (count) fail(`Produk sudah dihitung di opname ${count.number}`);
  return { site, warehouse, warehouseName: w.name, date: when, lines: normalized, note: note?.trim() || '', warning };
}
async function create(groups, site, userId, session, refs) {
  const docs = [];
  for (const group of groups) {
    const data = await validate(group, site, refs, session);
    const number = await generatePurchaseNumber(site, 'stockOpening', { session });
    docs.push(new StockOpening({ ...data, number, createdBy: userId }));
  }
  await StockOpening.insertMany(docs, { session });
  return { imported: docs.length, failed: 0, documentIds: docs.map((doc) => id(doc)) };
}
const submit = (body, site, userId) =>
  stock.runInTransaction(async (session) => create([body], site, userId, session, await catalog(site, session)));
async function approve(doc, userId, session) {
  const { site, warehouse, date, lines } = doc;
  const refs = await catalog(site, session);
  const checked = await validate(
    {
      warehouse: id(warehouse),
      date: day(date),
      lines: lines.map((l) => ({ product: id(l.product), quantity: l.quantity, unitCost: l.unitCost })),
    },
    site,
    refs,
    session,
    doc._id
  );

  const description = `Stok awal ${doc.number}`;
  const transactionDetail = [];
  for (const line of lines) {
    const movement = await stock.receive({
      site,
      warehouse,
      date,
      product: line.product,
      quantity: line.quantity,
      value: round(line.quantity * line.unitCost, VALUE_PRECISION),
      type: MOVEMENT_TYPE.OPENING,
      source: { type: STOCK_SOURCE.OPENING, id: doc._id, itemId: line._id },
      userId,
      session,
    });
    transactionDetail.push(
      { account: refs.byProduct.get(id(line.product)).account._id, debit: movement.value, credit: 0, description },
      { account: refs.equity._id, credit: movement.value, debit: 0, description }
    );
  }
  const entry = await journal.createJournalTransaction(
    { site, transactionDate: date, notes: description, transactionDetail, sourceType: 'STOCK_OPENING', sourceId: doc._id },
    session,
    userId
  );
  await StockMovement.updateMany(
    { site, sourceType: STOCK_SOURCE.OPENING, sourceId: doc._id },
    { $set: { journalTransaction: entry._id } },
    { session }
  );
  doc.set({ journal: entry._id, status: 'posted', approvedBy: userId, approvedAt: new Date(), warning: checked.warning });
}
async function cancel(doc, userId, session) {
  const { site, warehouse } = doc;
  if (!(await Warehouse.exists({ _id: warehouse, site, ...available }).session(session))) fail('Gudang tidak aktif.');
  await assertNotFrozen(site, warehouse, session);
  const date = new Date();
  await assertPeriodOpen(date, site);
  for (const line of doc.lines) {
    const current = await stock.getBalance(site, line.product, warehouse, { session });
    const used = await StockMovement.exists({
      site,
      warehouse,
      product: line.product,
      quantity: { $lt: 0 },
      createdAt: { $gte: doc.approvedAt },
      sourceType: { $ne: STOCK_SOURCE.OPENING },
    }).session(session);
    if (used || current.quantity < line.quantity || current.value < round(line.quantity * line.unitCost, VALUE_PRECISION))
      fail(`${line.name} sudah terpakai. Sisa stok ${current.quantity}. Gunakan Stok Opname.`);
  }
  const source = { type: STOCK_SOURCE.OPENING, id: doc._id };
  await stock.reverse({ site, source, date, userId, session });
  const reversal = await journal.voidJournalTransaction(doc.journal, userId, {
    session,
    bypassSourceBlock: true,
    reversalDate: date,
  });
  await stock.pointReversalsToJournal({ site, source, from: doc.journal, to: reversal.reversedBy, session });
}
const decide = (action, documentId, reason, site, userId) =>
  stock.runInTransaction(async (session) => {
    if (!validId(documentId)) fail('Nomor dokumen tidak valid.');
    const doc = await StockOpening.findOne({ _id: documentId, site }).session(session);
    if (!doc) throw new ApiError(404, 'Stok awal tidak ditemukan.');
    if (doc.status !== (action === 'cancel' ? 'posted' : 'pending')) fail('Status dokumen sudah berubah.');
    if (action === 'approve') await approve(doc, userId, session);
    else {
      if (action !== 'withdraw' && !reason) fail('Alasan wajib diisi.');
      if (action === 'cancel') await cancel(doc, userId, session);
      doc.active = false;
      doc.status = action === 'reject' ? 'rejected' : 'void';
      doc.reason = reason;
      doc.closedBy = userId;
    }
    await doc.save({ session });
    return { id: doc.id, status: doc.status };
  });
// The decision route checks update on this menu. Super Admin can always intervene.
async function openingApprovers(site) {
  const menu = await Menu.findOne({ menuId: MENU.STOCK_OPENING_APPROVAL }).select('_id').lean();
  if (!menu) return [ACCESS_ROLE_DEFAULT.SUPERADMIN];
  const permissions = await MenuAccessRolePermission.find({ menu: menu._id, update: true })
    .setOptions({ autopopulate: false })
    .select('_id')
    .lean();
  const roles = await AccessRole.find({
    $or: [{ site }, { isDefault: true, name: { $ne: ACCESS_ROLE_DEFAULT.SUPERADMIN } }],
    menuAccessRolePermission: { $in: permissions.map((entry) => entry._id) },
  })
    .setOptions({ autopopulate: false })
    .select('name')
    .sort({ name: 1 })
    .lean();
  return roles.length ? [...new Set(roles.map((role) => role.name))] : [ACCESS_ROLE_DEFAULT.SUPERADMIN];
}

async function list(site) {
  const precision = await settings.getDecimalPrecision(site);
  const docs = await StockOpening.find({ site }).sort({ createdAt: -1 }).lean();
  const approvers = docs.some((doc) => doc.status === 'pending') ? await openingApprovers(site) : [];
  const users = await User.find({
    _id: { $in: docs.flatMap((d) => [d.createdBy, d.approvedBy, d.closedBy]).filter(Boolean) },
  })
    .setOptions({ autopopulate: false })
    .select('name')
    .lean();
  const names = new Map(users.map((u) => [id(u), u.name]));
  const products = await Product.find({ site, _id: { $in: docs.flatMap((d) => d.lines.map((l) => l.product)) } })
    .setOptions({ autopopulate: false })
    .select('sku unit')
    .populate('unit', 'name')
    .lean();
  const items = new Map(products.map((p) => [id(p), p]));
  return docs.map((d) => ({
    createdByName: names.get(id(d.createdBy)),
    createdAt: d.createdAt,
    approvedByName: names.get(id(d.approvedBy)),
    approvedAt: d.approvedAt,
    closedByName: names.get(id(d.closedBy)),
    precision,
    total: roundMoney(
      d.lines.reduce((sum, l) => sum + l.quantity * l.unitCost, 0),
      precision
    ),
    id: id(d),
    number: d.number,
    warehouse: d.warehouseName,
    date: d.date,
    status: d.status,
    waitingFor: d.status === 'pending' ? approvers : [],
    reason: d.reason,
    warning: d.warning,
    note: d.note,
    lines: d.lines.map((l) => ({
      product: id(l.product),
      name: l.name,
      sku: items.get(id(l.product))?.sku,
      unit: items.get(id(l.product))?.unit?.name,
      value: roundMoney(l.quantity * l.unitCost, precision),
      quantity: l.quantity,
      unitCost: roundMoney(l.unitCost, precision),
    })),
  }));
}
module.exports = { catalog, validate, create, submit, decide, list };
