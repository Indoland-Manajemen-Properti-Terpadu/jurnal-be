/* eslint-disable no-await-in-loop */
const httpStatus = require('http-status');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { roundMoney } = require('../../utils/money');
const { StockOpname } = require('./stockOpname.model');
const { StockMovement } = require('./stockMovement.model');
const stockService = require('./stock.service');
const queryService = require('./stock.query.service');
const { frozenBy } = require('./stock.freeze');
const rules = require('./opname.rules');
const { MOVEMENT_TYPE, STOCK_SOURCE, OPNAME_STATUS, OPNAME_JOURNAL_SOURCE } = require('./stock.constant');
const { Warehouse } = require('../warehouse/warehouse.model');
const { Product } = require('../product/product.model');
const { Account } = require('../account/account.model');
const { AccountMapping } = require('../setting/setting.model');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');
const { User } = require('../../models/user.model');
const { isHeadAccount } = require('../account/account.hierarchy');
const journalService = require('../journal/journal.service');
const { JournalTransaction } = require('../journal/journal.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const common = require('../purchase/purchase.common');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { isUnrestricted } = require('../../utils/permissionRights');
const opnameApproval = require('./opname.approval');

const APP_TIMEZONE = 'Asia/Jakarta';
const dayOf = (date) => moment.tz(date, APP_TIMEZONE).format('YYYY-MM-DD');
const idOf = (value) => (value && value._id ? value._id : value) || null;
const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getOpname = async (id, site, { session } = {}) => {
  const doc = await StockOpname.findOne({ _id: id, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Stok opname tidak ditemukan');
  return doc;
};

const assertAction = (doc, action, message) => {
  if (!rules.canTransition(doc.status, action)) throw new ApiError(httpStatus.BAD_REQUEST, message);
};

const assertCounting = (doc, message) => {
  if (doc.status !== OPNAME_STATUS.COUNTING) throw new ApiError(httpStatus.BAD_REQUEST, message);
};

const log = (doc, userId, action, note = '') => doc.history.push({ at: new Date(), user: userId, action, note });

/** O2: not in the future, not in a locked period, not before the last movement of the warehouse. */
const assertDateAllowed = async (site, warehouse, date, session) => {
  if (dayOf(date) > dayOf(new Date())) throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal tidak boleh di masa depan');
  await common.assertPeriodOpen(date, site);
  const last = await StockMovement.findOne({ site, warehouse: idOf(warehouse) })
    .sort({ movementDate: -1 })
    .select('movementDate')
    .session(session || null)
    .lean();
  if (last && dayOf(date) < dayOf(last.movementDate)) {
    const { name } = await Warehouse.findOne({ _id: warehouse }).select('name').lean();
    const day = moment.tz(last.movementDate, APP_TIMEZONE).format('D MMM YYYY');
    throw new ApiError(httpStatus.BAD_REQUEST, `Ada mutasi di ${name} tanggal ${day}. Pilih tanggal ${day} atau sesudahnya`);
  }
};

const assertWarehouseFree = async (site, warehouse, session) => {
  const running = await frozenBy(site, warehouse, session);
  if (running) {
    throw new ApiError(httpStatus.CONFLICT, `Gudang ini sedang diopname (${running.number})`, { opname: running });
  }
};

const assertScope = (scope = {}) => {
  const type = scope.type || 'all';
  if (type === 'category' && !(scope.categoryIds || []).length)
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih minimal satu kategori');
  if (type === 'manual' && !(scope.productIds || []).length)
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih minimal satu produk');
  return { type, categoryIds: scope.categoryIds || [], productIds: scope.productIds || [] };
};

const assertCounter = async (site, userId) => {
  if (userId && !(await User.exists({ _id: userId, site })))
    throw new ApiError(httpStatus.BAD_REQUEST, 'Petugas hitung tidak ditemukan');
};

/** Draft: one document for one warehouse and one count date. The books are frozen when counting starts, not now. */
const createOpname = async (data, site, userId) => {
  const warehouse = await Warehouse.findOne({ _id: data.warehouse, site });
  if (!warehouse) throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang tidak ditemukan');
  if (!warehouse.isActive) throw new ApiError(httpStatus.BAD_REQUEST, `Gudang ${warehouse.name} tidak aktif`);
  await assertWarehouseFree(site, warehouse._id);
  await assertDateAllowed(site, warehouse._id, data.date);
  const scope = assertScope(data.scope);
  await assertCounter(site, data.counterUser);
  const doc = await stockService.runInTransaction(async (session) => {
    const number = await generatePurchaseNumber(site, 'stockOpname', { session });
    const [created] = await StockOpname.create(
      [
        {
          site,
          number,
          warehouse: warehouse._id,
          date: data.date,
          scope,
          counterUser: data.counterUser || null,
          notes: data.notes || '',
          createdBy: userId,
          history: [{ at: new Date(), user: userId, action: 'Dokumen dibuat', note: '' }],
        },
      ],
      { session }
    );
    return created;
  });
  logger.info('Stok opname dibuat', { id: doc.id, number: doc.number, by: userId });
  return doc;
};

/** Change the header of a draft. */
const updateHeader = async (doc, data, site) => {
  assertAction(doc, 'start', 'Data opname hanya bisa diubah selama masih draf');
  if (data.warehouse && String(data.warehouse) !== String(doc.warehouse)) {
    const warehouse = await Warehouse.findOne({ _id: data.warehouse, site });
    if (!warehouse || !warehouse.isActive)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang tidak ditemukan atau tidak aktif');
    await assertWarehouseFree(site, warehouse._id);
    // eslint-disable-next-line no-param-reassign
    doc.warehouse = warehouse._id;
  }
  if (data.date) {
    await assertDateAllowed(site, doc.warehouse, data.date);
    // eslint-disable-next-line no-param-reassign
    doc.date = data.date;
  }
  if (data.scope) doc.set('scope', assertScope(data.scope));
  if (data.counterUser !== undefined) {
    await assertCounter(site, data.counterUser);
    // eslint-disable-next-line no-param-reassign
    doc.counterUser = data.counterUser || null;
  }
  if (data.notes !== undefined) {
    // eslint-disable-next-line no-param-reassign
    doc.notes = data.notes;
  }
};

/** Combined average cost per product at the end of a day: the value over the quantity of every warehouse (M6). */
const averageCostsAt = async (site, date) => {
  const balances = await queryService.loadBalances(site, { asOf: dayOf(date) });
  const totals = new Map();
  balances.forEach((b) => {
    const t = totals.get(String(b.product)) || { quantity: 0, value: 0 };
    t.quantity += b.quantity;
    t.value += b.value;
    totals.set(String(b.product), t);
  });
  return new Map([...totals].map(([product, t]) => [product, t.quantity > 0 ? t.value / t.quantity : 0]));
};

/** The products an opname counts: stocked products only, by scope (O14). */
const productsInScope = async (site, warehouse, scope) => {
  const filter = { site, deleted: false, 'inventoryInfo.isTracked': true };
  if (scope.type === 'category') filter.productCategory = { $in: scope.categoryIds };
  else if (scope.type === 'manual') filter._id = { $in: scope.productIds };
  else {
    // every stocked product that ever had a movement here, also the ones now at zero: gone stock must be proven
    filter._id = { $in: await StockMovement.distinct('product', { site, warehouse }) };
  }
  return Product.find(filter).setOptions({ autopopulate: false }).select('name').lean();
};

/** Start counting: the books are frozen as `bookQty` and the warehouse is locked (O3, O4). */
const startOpname = async (id, site, userId) => {
  const doc = await stockService.runInTransaction(async (session) => {
    const current = await getOpname(id, site, { session });
    assertAction(current, 'start', 'Hanya opname berstatus draf yang bisa dimulai');
    const warehouse = await Warehouse.findOne({ _id: current.warehouse, site }).session(session);
    if (!warehouse || !warehouse.isActive)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang tidak ditemukan atau tidak aktif');
    await assertWarehouseFree(site, current.warehouse, session);
    await assertDateAllowed(site, current.warehouse, current.date, session);

    const products = await productsInScope(site, current.warehouse, current.scope);
    if (products.length === 0)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada produk yang bisa dihitung di cakupan ini');
    const [books, average] = await Promise.all([
      queryService.loadBalances(site, { asOf: dayOf(current.date), warehouse: current.warehouse }),
      averageCostsAt(site, current.date),
    ]);
    const bookOf = new Map(books.map((b) => [String(b.product), b.quantity]));
    current.lines = products
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .map((product) => {
        const cost = average.get(String(product._id)) || 0;
        return {
          product: product._id,
          bookQty: bookOf.get(String(product._id)) || 0,
          unitCost: round(cost, 4),
          costFromBooks: cost > 0,
        };
      });
    current.status = OPNAME_STATUS.COUNTING;
    current.startedAt = new Date();
    log(current, userId, 'Hitungan dimulai');
    await current.save({ session });
    return current;
  });
  logger.info('Stok opname dimulai', { id: doc.id, number: doc.number, by: userId });
  return doc;
};

const SUBMIT_ACTION = 'Dikirim untuk persetujuan';

const lineOf = (doc, productId) => {
  const line = doc.lines.find((l) => String(l.product) === String(productId));
  if (!line) throw new ApiError(httpStatus.BAD_REQUEST, 'Produk tidak ada di opname ini');
  return line;
};

/** A product on the shelf that was not in the list (isFound): its book is the frozen balance here, usually 0. */
const addFoundProduct = async (doc, data, site, actor) => {
  assertCounting(doc, 'Produk hanya bisa ditambah selama opname berstatus menghitung');
  const product = await Product.findOne({
    _id: data.product,
    site,
    deleted: false,
    'inventoryInfo.isTracked': true,
  }).setOptions({ autopopulate: false });
  if (!product)
    throw new ApiError(httpStatus.BAD_REQUEST, 'Produk jasa atau yang tidak dilacak stoknya tidak bisa dihitung');
  if (data.countedQty !== undefined && data.countedQty !== null && !(Number(data.countedQty) >= 0))
    throw new ApiError(httpStatus.BAD_REQUEST, 'Qty tidak boleh negatif');
  if (doc.lines.some((l) => String(l.product) === String(product._id)))
    throw new ApiError(httpStatus.BAD_REQUEST, 'Produk sudah ada di opname ini');
  const [average, books] = await Promise.all([
    averageCostsAt(site, doc.date),
    queryService.loadBalances(site, { asOf: dayOf(doc.date), warehouse: doc.warehouse }),
  ]);
  const cost = average.get(String(product._id)) || 0;
  const book = books.find((b) => String(b.product) === String(product._id));
  doc.lines.push({
    product: product._id,
    bookQty: book ? book.quantity : 0,
    unitCost: round(cost, 4),
    costFromBooks: cost > 0,
    isFound: true,
    countedQty: data.countedQty === undefined ? null : data.countedQty,
    countedBy: actor.id,
    countedAt: data.countedQty === undefined ? undefined : new Date(),
  });
};

/**
 * Fill counts and review fields. A counter may only give `countedQty`; the reason, note, price and recount belong
 * to review (O12). A reason must fit the direction of the difference, and is cleared when the direction turns.
 * @param {Array<{product: string, countedQty?: number|null, reason?: string|null, note?: string, unitCost?: number, needsRecount?: boolean}>} items
 * @param {{id: string, canReview: boolean}} actor
 */
const saveLines = async (doc, items, actor, site) => {
  assertCounting(doc, 'Hitungan hanya bisa diisi selama opname berstatus menghitung');
  // a product that is not in the list yet is one found on the shelf: it joins the list (isFound) with this count
  // eslint-disable-next-line no-restricted-syntax
  for (const item of items) {
    if (!doc.lines.some((l) => String(l.product) === String(item.product))) {
      if (item.countedQty === undefined || item.countedQty === null)
        throw new ApiError(httpStatus.BAD_REQUEST, 'Produk tidak ada di opname ini. Isi qty hitungnya untuk menambahkannya');
      // eslint-disable-next-line no-await-in-loop
      await addFoundProduct(doc, { product: item.product, countedQty: Number(item.countedQty) }, site, actor);
    }
  }
  items.forEach((item) => {
    const line = lineOf(doc, item.product);
    const reviewing = ['reason', 'note', 'unitCost', 'needsRecount'].some((key) => item[key] !== undefined);
    if (reviewing && !actor.canReview)
      throw new ApiError(httpStatus.FORBIDDEN, 'Alasan, catatan, harga, dan hitung ulang diisi oleh Accounting');

    if (item.countedQty !== undefined) {
      if (item.countedQty !== null && !(Number(item.countedQty) >= 0))
        throw new ApiError(httpStatus.BAD_REQUEST, 'Qty tidak boleh negatif');
      line.countedQty = item.countedQty === null ? null : round(Number(item.countedQty), 4);
      line.countedBy = actor.id;
      line.countedAt = line.countedQty === null ? undefined : new Date();
      if (line.countedQty !== null) line.needsRecount = false;
      // the direction may have turned: the old reason no longer fits
      if (line.reason && !rules.allowedReasons(rules.diffOf(line)).includes(line.reason)) line.reason = null;
    }
    if (item.needsRecount) {
      line.needsRecount = true;
      line.countedQty = null;
      line.reason = null;
    }
    if (item.reason !== undefined) {
      if (item.reason !== null && !rules.allowedReasons(rules.diffOf(line)).includes(item.reason)) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Alasan tidak sesuai dengan arah selisih');
      }
      line.reason = item.reason;
    }
    if (item.note !== undefined) line.note = item.note;
    if (item.unitCost !== undefined) {
      if (line.costFromBooks)
        throw new ApiError(httpStatus.BAD_REQUEST, 'Harga produk ini diambil dari harga rata-rata, tidak bisa diubah');
      line.unitCost = round(Number(item.unitCost) || 0, 4);
    }
  });
};

/** Update an opname: the header of a draft and/or the lines while counting. */
const updateOpname = async (id, data, site, actor) => {
  const doc = await getOpname(id, site);
  const { lines, found, ...header } = data;
  if (Object.keys(header).length > 0) await updateHeader(doc, header, site);
  if (lines) await saveLines(doc, lines, actor, site);
  if (found) await addFoundProduct(doc, found, site, actor);
  await doc.save();
  return doc;
};

/** Send for approval: every line counted (0 is a count) and every difference explained (O7, O8). */
const submitOpname = async (id, site, userId) => {
  const doc = await getOpname(id, site);
  assertAction(doc, 'submit', 'Hanya opname berstatus menghitung yang bisa dikirim');
  const { uncounted, problems } = rules.submitProblems(doc.lines);
  if (uncounted > 0) throw new ApiError(httpStatus.BAD_REQUEST, `${uncounted} produk belum dihitung`, { uncounted });
  if (problems.length > 0) throw new ApiError(httpStatus.BAD_REQUEST, problems[0].message, { problems });
  doc.status = OPNAME_STATUS.PENDING_APPROVAL;
  log(doc, userId, SUBMIT_ACTION);
  await doc.save();
  return doc;
};

/** Building Manager sends it back to counting (the warehouse stays frozen). The reason is required. */
const rejectOpname = async (id, reason, site, actor) => {
  const userId = actor.id || actor._id;
  const doc = await getOpname(id, site);
  assertAction(doc, 'reject', 'Hanya opname yang menunggu persetujuan yang bisa ditolak');
  if (
    !opnameApproval.canDecide(doc, userId, {
      canApprove: true,
      isSuperAdmin: isUnrestricted(actor) && !actor.isApiToken,
    })
  )
    throw new ApiError(httpStatus.FORBIDDEN, 'Pembuat atau pengirim opname tidak boleh memutuskan opnamenya sendiri');
  doc.status = OPNAME_STATUS.COUNTING;
  log(doc, userId, 'Ditolak, dikembalikan ke petugas', reason);
  await doc.save();
  return doc;
};

/** Account of each reason from the mapping; a reason without one is refused when posting (never a silent default). */
const loadReasonAccounts = async (site, session) => {
  const rows = await AccountMapping.find({ site, key: { $in: Object.values(rules.REASON).map(rules.mappingKeyOf) } })
    .setOptions({ autopopulate: false })
    .session(session || null)
    .lean();
  const byKey = new Map(rows.map((row) => [row.key, row.account]));
  return (reason) => byKey.get(rules.mappingKeyOf(reason)) || null;
};

/** Inventory account of every product of the opname (the account of the product, else the `inventory` mapping). */
const loadInventoryAccounts = async (site, doc, session) => {
  const products = await Product.find({ _id: { $in: doc.lines.map((l) => l.product) }, site })
    .setOptions({ autopopulate: false })
    .select('name inventoryInfo')
    .session(session || null)
    .lean();
  let fallback = null;
  try {
    fallback = await common.getMappedAccount(site, 'inventory');
  } catch (error) {
    fallback = null;
  }
  return new Map(
    products.map((p) => [
      String(p._id),
      { name: p.name, account: (p.inventoryInfo && p.inventoryInfo.inventoryAccount) || fallback },
    ])
  );
};

const planOf = async (site, doc, session) => {
  const [accountOf, inventories] = await Promise.all([
    loadReasonAccounts(site, session),
    loadInventoryAccounts(site, doc, session),
  ]);
  return { accountOf, inventories, precision: await common.getPrecision(site) };
};

/**
 * Approve and post: one movement and one journal per line whose difference is not zero, dated on the count date
 * (O9, O10). The accounts are locked on the movement. Posting refuses a reason or product without an account.
 */
const approveOpname = async (id, note, site, actor) => {
  const userId = actor.id || actor._id;
  const doc = await stockService.runInTransaction(async (session) => {
    const current = await getOpname(id, site, { session });
    assertAction(current, 'approve', 'Hanya opname yang menunggu persetujuan yang bisa disetujui');
    if (
      !opnameApproval.canDecide(current, userId, {
        canApprove: true,
        isSuperAdmin: isUnrestricted(actor) && !actor.isApiToken,
      })
    )
      throw new ApiError(httpStatus.FORBIDDEN, 'Pembuat atau pengirim opname tidak boleh menyetujuinya sendiri');
    const { accountOf, inventories, precision } = await planOf(site, current, session);
    const plan = rules.postingPlan(
      current.lines,
      (reason) => {
        const account = accountOf(reason);
        if (!account)
          throw new ApiError(httpStatus.BAD_REQUEST, `Akun untuk alasan ${rules.REASON_LABEL[reason]} belum diatur`, {
            reason,
          });
        return account;
      },
      (line) => {
        const inventory = inventories.get(String(line.product));
        if (!inventory || !inventory.account) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            `Akun persediaan untuk produk ${inventory ? inventory.name : ''} belum diatur`
          );
        }
        return inventory.account;
      },
      precision
    );
    if (plan.length > 0) await common.assertPeriodOpen(current.date, site);

    // one line after the other: each reads the balance the one before wrote
    // eslint-disable-next-line no-restricted-syntax
    for (const entry of plan) {
      const line = current.lines[entry.index];
      const base = {
        site,
        product: entry.product,
        warehouse: current.warehouse,
        quantity: entry.quantity,
        date: current.date,
        source: { type: STOCK_SOURCE.OPNAME, id: current._id, itemId: line._id },
        extra: { adjustmentReason: entry.reason, adjustmentAccount: entry.reasonAccount },
        bypassFreeze: true,
        userId,
        session,
      };
      // eslint-disable-next-line no-await-in-loop
      const movement =
        entry.direction === 'gain'
          ? await stockService.receive({ ...base, value: entry.value, type: MOVEMENT_TYPE.OPNAME_GAIN })
          : await stockService.issue({ ...base, unitCost: entry.unitCost, type: MOVEMENT_TYPE.OPNAME_LOSS });
      // the journal carries what the stock really moved (the whole balance value when everything is taken out)
      const value = Math.abs(movement.value);
      const gain = entry.direction === 'gain';
      const description = `Penyesuaian opname ${current.number} (${rules.REASON_LABEL[entry.reason]})`;
      // eslint-disable-next-line no-await-in-loop
      const journal = await journalService.createJournalTransaction(
        {
          site,
          transactionDate: current.date,
          notes: description,
          transactionDetail: [
            { account: gain ? entry.inventoryAccount : entry.reasonAccount, description, debit: value, credit: 0 },
            { account: gain ? entry.reasonAccount : entry.inventoryAccount, description, debit: 0, credit: value },
          ],
          sourceType: OPNAME_JOURNAL_SOURCE,
          sourceId: current._id,
        },
        session,
        userId
      );
      // eslint-disable-next-line no-await-in-loop
      await StockMovement.updateOne({ _id: movement._id }, { $set: { journalTransaction: journal._id } }, { session });
    }
    current.status = OPNAME_STATUS.POSTED;
    current.postedAt = new Date();
    current.approvedBy = userId;
    log(current, userId, 'Disetujui dan diposting', note || `${plan.length} mutasi penyesuaian`);
    await current.save({ session });
    return current;
  });
  logger.info('Stok opname diposting', { id: doc.id, number: doc.number, by: userId });
  return doc;
};

/**
 * Cancel. Before posting it only changes the status (the warehouse opens again). After posting it needs a reason and
 * undoes every movement and journal with reversals dated today (O11); refused when stock would go negative.
 */
const cancelOpname = async (id, reason, site, userId) => {
  const doc = await stockService.runInTransaction(async (session) => {
    const current = await getOpname(id, site, { session });
    assertAction(current, 'cancel', 'Opname sudah dibatalkan');
    const wasPosted = current.status === OPNAME_STATUS.POSTED;
    if (wasPosted && !String(reason || '').trim())
      throw new ApiError(httpStatus.BAD_REQUEST, 'Alasan pembatalan wajib diisi');
    if (wasPosted) {
      const source = { type: STOCK_SOURCE.OPNAME, id: current._id };
      const journals = await StockMovement.distinct('journalTransaction', {
        site,
        sourceType: source.type,
        sourceId: current._id,
        isReversal: false,
      });
      await stockService.reverse({ site, source, userId, session });
      // eslint-disable-next-line no-restricted-syntax
      for (const journalId of journals.filter(Boolean)) {
        // eslint-disable-next-line no-await-in-loop
        const voided = await journalService.voidJournalTransaction(journalId, userId, {
          session,
          bypassSourceBlock: true,
          reversalDate: new Date(),
        });
        // eslint-disable-next-line no-await-in-loop
        await stockService.pointReversalsToJournal({
          site,
          source,
          from: journalId,
          to: voided && voided.reversedBy,
          session,
        });
      }
    }
    current.status = OPNAME_STATUS.CANCELLED;
    current.cancelledAt = new Date();
    log(current, userId, wasPosted ? 'Dibatalkan, mutasi dan jurnal dibalik' : 'Dibatalkan', reason || '');
    await current.save({ session });
    return current;
  });
  logger.info('Stok opname dibatalkan', { id: doc.id, number: doc.number, by: userId });
  return doc;
};

/**
 * Delete a draft that is no longer needed. It holds no stock and no journal, so nothing else changes; an opname that
 * was started is cancelled instead (its history stays).
 */
const deleteOpname = async (id, site, userId) => {
  const doc = await getOpname(id, site);
  if (doc.status !== OPNAME_STATUS.DRAFT) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Hanya opname berstatus draf yang bisa dihapus. Batalkan opname yang sudah dimulai'
    );
  }
  await StockOpname.deleteOne({ _id: doc._id, site, status: OPNAME_STATUS.DRAFT });
  logger.info('Draf stok opname dihapus', { id: doc.id, number: doc.number, by: userId });
};

// ---------------------------------------------------------------------------------------------- views

const usersOf = async (ids) => {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (unique.length === 0) return new Map();
  const rows = await User.find({ _id: { $in: unique } })
    .setOptions({ autopopulate: false })
    .select('name email')
    .lean();
  return new Map(rows.map((u) => [String(u._id), { id: String(u._id), name: u.name || u.email }]));
};

/** Lines with their product, and for a reviewer the books, the difference, the cost and the value. A counter gets none of those. */
const describeLines = async (site, doc, { canSeeValues, precision }) => {
  const products = await Product.find({ _id: { $in: doc.lines.map((l) => l.product) }, site })
    .setOptions({ autopopulate: false })
    .populate({ path: 'unit', select: 'name', options: { autopopulate: false } })
    .select('name sku unit')
    .lean();
  const productOf = new Map(products.map((p) => [String(p._id), p]));
  return doc.lines.map((line) => {
    const p = productOf.get(String(line.product));
    const base = {
      id: String(line._id),
      productId: String(line.product),
      name: p ? p.name : '-',
      sku: p ? p.sku : null,
      unit: p && p.unit ? p.unit.name : null,
    };
    if (!canSeeValues) return { ...base, ...rules.blindLine(line), product: undefined };
    const diff = rules.diffOf(line);
    return {
      ...base,
      bookQty: line.bookQty,
      countedQty: line.countedQty,
      diffQty: rules.isCounted(line) ? diff : null,
      unitCost: roundMoney(line.unitCost, precision),
      costEditable: !line.costFromBooks,
      diffValue: rules.isCounted(line) ? roundMoney(rules.diffValueOf(line, precision), precision) : null,
      reason: line.reason,
      allowedReasons: rules.allowedReasons(diff),
      note: line.note,
      isFound: !!line.isFound,
      needsRecount: !!line.needsRecount,
      countedAt: line.countedAt,
    };
  });
};

const progressOf = (lines) => ({ counted: lines.filter(rules.isCounted).length, total: lines.length });

const describe = async (site, doc, { canSeeValues, userId = null, canApprove = false, isSuperAdmin = false }) => {
  const precision = await common.getPrecision(site);
  const [warehouse, users, lines] = await Promise.all([
    Warehouse.findOne({ _id: doc.warehouse }).select('code name').lean(),
    usersOf([doc.counterUser, doc.createdBy, doc.approvedBy, ...doc.history.map((h) => h.user)]),
    describeLines(site, doc, { canSeeValues, precision }),
  ]);
  const progress = progressOf(doc.lines);
  return {
    id: String(doc._id),
    number: doc.number,
    status: doc.status,
    date: doc.date,
    warehouse: warehouse ? { id: String(doc.warehouse), code: warehouse.code, name: warehouse.name } : null,
    scope: doc.scope,
    notes: doc.notes,
    counterUser: users.get(String(doc.counterUser)) || null,
    createdBy: users.get(String(doc.createdBy)) || null,
    approvedBy: users.get(String(doc.approvedBy)) || null,
    // `canDecide` mirrors the same maker/submitter rule enforced by approve and reject.
    canDecide: opnameApproval.canDecide(doc, userId, { canApprove, isSuperAdmin }),
    createdAt: doc.createdAt,
    startedAt: doc.startedAt,
    postedAt: doc.postedAt,
    cancelledAt: doc.cancelledAt,
    precision,
    canSeeValues,
    progress,
    lines,
    history: doc.history.map((h) => ({ at: h.at, action: h.action, note: h.note, user: users.get(String(h.user)) || null })),
    ...(canSeeValues && { summary: rules.summarize(doc.lines, precision) }),
  };
};

/** Opnames of a site, newest first, with the summary cards. */
const getOpnames = async (site, query = {}, { canSeeValues, canApprove = false, userId = null, isSuperAdmin = false }) => {
  const filter = { site };
  if (query.warehouse) filter.warehouse = query.warehouse;
  if (query.status) filter.status = { $in: [].concat(query.status) };
  if (query.q) filter.number = { $regex: escapeRegex(String(query.q)), $options: 'i' };
  if (query.startDate || query.endDate) {
    filter.date = {};
    if (query.startDate) filter.date.$gte = moment.tz(query.startDate, APP_TIMEZONE).startOf('day').toDate();
    if (query.endDate) filter.date.$lte = moment.tz(query.endDate, APP_TIMEZONE).endOf('day').toDate();
  }
  const monthStart = moment.tz(APP_TIMEZONE).startOf('month').toDate();
  const [result, running, pending, postedThisMonth, precision] = await Promise.all([
    StockOpname.paginate(filter, { sortBy: 'date:desc,createdAt:desc', page: query.page, limit: query.limit }),
    StockOpname.countDocuments({ site, status: { $in: rules.FROZEN_STATUSES } }),
    StockOpname.countDocuments({ site, status: OPNAME_STATUS.PENDING_APPROVAL }),
    StockOpname.find({ site, status: OPNAME_STATUS.POSTED, date: { $gte: monthStart } })
      .select('lines')
      .lean(),
    common.getPrecision(site),
  ]);
  const [warehouses, users] = await Promise.all([
    Warehouse.find({ _id: { $in: result.results.map((d) => d.warehouse) } })
      .select('code name')
      .lean(),
    usersOf(result.results.map((d) => d.createdBy)),
  ]);
  const warehouseOf = new Map(warehouses.map((w) => [String(w._id), { id: String(w._id), code: w.code, name: w.name }]));
  const net = postedThisMonth.reduce((sum, d) => sum + rules.summarize(d.lines, precision).netValue, 0);
  return {
    ...result,
    precision,
    canSeeValues,
    results: result.results.map((doc) => {
      const summary = rules.summarize(doc.lines, precision);
      return {
        id: String(doc._id),
        number: doc.number,
        status: doc.status,
        date: doc.date,
        submittedAt: opnameApproval.submittedAt(doc),
        warehouse: warehouseOf.get(String(doc.warehouse)) || null,
        progress: progressOf(doc.lines),
        createdBy: users.get(String(doc.createdBy)) || null,
        canDecide: opnameApproval.canDecide(doc, userId, { canApprove, isSuperAdmin }),
        // the number of products with a difference and its value are for reviewers (blind count)
        ...(canSeeValues && { diffProducts: summary.withDiff, diffValue: summary.withDiff ? summary.netValue : null }),
      };
    }),
    summary: { running, pending, ...(canSeeValues && { diffThisMonth: roundMoney(net, precision) }) },
  };
};

/** The opname that is freezing a warehouse (banner and checks), or null. */
const getRunning = async (site, warehouse) => {
  const running = await frozenBy(site, warehouse);
  if (!running) return null;
  const doc = await StockOpname.findOne({ _id: running.id }).select('date').lean();
  return { ...running, date: doc.date };
};

/** Preview of the journal per account before posting; the numbers equal the journals made by posting. */
/**
 * What a posted opname really booked: the lines of its journals, added up per account. The reason accounts were locked
 * on the movements when it was posted, so this does not change when the mapping in Settings does.
 */
const postedJournalPreview = async (site, doc) => {
  const precision = await common.getPrecision(site);
  const movements = await StockMovement.find({
    site,
    sourceType: STOCK_SOURCE.OPNAME,
    sourceId: doc._id,
    isReversal: false,
    journalTransaction: { $ne: null },
  })
    .select('adjustmentReason adjustmentAccount journalTransaction')
    .lean();
  const journals = await JournalTransaction.find({ _id: { $in: movements.map((m) => m.journalTransaction) } })
    .setOptions({ autopopulate: false })
    .select('transactionDetail')
    .lean();
  const details = await JournalTransactionDetail.find({ _id: { $in: journals.flatMap((j) => j.transactionDetail) } })
    .setOptions({ autopopulate: false })
    .select('account debit credit')
    .lean();
  const detailOf = new Map(details.map((d) => [String(d._id), d]));
  const reasonOf = new Map(movements.map((m) => [String(m.journalTransaction), m]));

  const byAccount = new Map();
  journals.forEach((journal) => {
    const movement = reasonOf.get(String(journal._id));
    journal.transactionDetail.forEach((detailId) => {
      const detail = detailOf.get(String(detailId));
      if (!detail) return;
      const key = String(detail.account);
      const entry = byAccount.get(key) || { account: key, debit: 0, credit: 0, reasons: new Set(), count: 0 };
      entry.debit += detail.debit || 0;
      entry.credit += detail.credit || 0;
      entry.count += 1;
      if (movement && String(movement.adjustmentAccount) === key) entry.reasons.add(movement.adjustmentReason);
      byAccount.set(key, entry);
    });
  });
  const accounts = await Account.find({ _id: { $in: [...byAccount.keys()] }, site })
    .setOptions({ autopopulate: false })
    .select('accountNumber name')
    .lean();
  const named = new Map(accounts.map((a) => [String(a._id), a]));
  return {
    precision,
    entries: [...byAccount.values()].map((e) => ({
      account: e.account,
      accountNumber: named.has(e.account) ? named.get(e.account).accountNumber : null,
      accountName: named.has(e.account) ? named.get(e.account).name : null,
      reasons: [...e.reasons],
      count: e.count,
      debit: roundMoney(e.debit, precision),
      credit: roundMoney(e.credit, precision),
    })),
    missing: [],
  };
};

const getJournalPreview = async (id, site) => {
  const doc = await getOpname(id, site);
  if (doc.status === OPNAME_STATUS.POSTED) return postedJournalPreview(site, doc);
  const { accountOf, inventories, precision } = await planOf(site, doc);
  const plan = rules.postingPlan(
    doc.lines.filter(rules.isCounted),
    (reason) => accountOf(reason),
    (line) => (inventories.get(String(line.product)) || {}).account,
    precision
  );
  const entries = rules.journalPreview(plan, precision);
  const accounts = await Account.find({ _id: { $in: entries.map((e) => e.account).filter(Boolean) }, site })
    .setOptions({ autopopulate: false })
    .select('accountNumber name')
    .lean();
  const named = new Map(accounts.map((a) => [String(a._id), a]));
  return {
    precision,
    entries: entries.map((e) => ({
      account: e.account ? String(e.account) : null,
      accountNumber: e.account && named.get(String(e.account)) ? named.get(String(e.account)).accountNumber : null,
      accountName: e.account && named.get(String(e.account)) ? named.get(String(e.account)).name : null,
      reasons: e.reasons,
      count: e.count,
      debit: roundMoney(e.debit, precision),
      credit: roundMoney(e.credit, precision),
    })),
    missing: plan.filter((p) => !p.reasonAccount).map((p) => p.reason),
  };
};

// ------------------------------------------------------------------------------ accounts per reason

/** Settings > Persediaan > Akun selisih opname: the account of each reason, with the accounts it may pick from. */
const getReasonAccounts = async (site) => {
  const [rows, categories] = await Promise.all([
    AccountMapping.find({ site, key: { $in: Object.values(rules.REASON).map(rules.mappingKeyOf) } })
      .setOptions({ autopopulate: false })
      .lean(),
    CategoryAccount.find({}).select('categoryID').lean(),
  ]);
  const accounts = await Account.find({ site, isArchived: { $ne: true } })
    .setOptions({ autopopulate: false })
    .select('accountNumber name category level subAccount')
    .lean();
  const categoryId = new Map(categories.map((c) => [String(c._id), c.categoryID]));
  const byKey = new Map(rows.map((row) => [row.key, row.account]));
  const accountById = new Map(accounts.map((a) => [String(a._id), a]));
  return Object.values(rules.REASON).map((reason) => {
    const current = byKey.get(rules.mappingKeyOf(reason));
    const account = current ? accountById.get(String(current)) : null;
    return {
      reason,
      label: rules.REASON_LABEL[reason],
      directions: rules.REASON_DIRECTION[reason],
      accountId: current ? String(current) : null,
      account: account ? { id: String(account._id), accountNumber: account.accountNumber, name: account.name } : null,
      // sub accounts that can be posted to (never a head account), of the categories that fit the reason
      options: accounts
        .filter((a) => rules.REASON_CATEGORIES[reason].includes(categoryId.get(String(a.category))) && !isHeadAccount(a))
        .sort((a, b) => String(a.accountNumber).localeCompare(String(b.accountNumber)))
        .map((a) => ({ id: String(a._id), accountNumber: a.accountNumber, name: a.name })),
    };
  });
};

/** Save the account per reason. Only a postable sub account of a category that fits the reason is accepted. */
const setReasonAccounts = async (site, map) => {
  const current = await getReasonAccounts(site);
  const byReason = new Map(current.map((row) => [row.reason, row]));
  Object.entries(map).forEach(([reason, accountId]) => {
    const row = byReason.get(reason);
    if (!row) throw new ApiError(httpStatus.BAD_REQUEST, `Alasan ${reason} tidak dikenal`);
    if (!row.options.some((o) => o.id === String(accountId))) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Akun untuk alasan ${row.label} harus sub akun beban atau pendapatan lain-lain yang bisa dijurnal`
      );
    }
  });
  // eslint-disable-next-line no-restricted-syntax
  for (const [reason, accountId] of Object.entries(map)) {
    // eslint-disable-next-line no-await-in-loop
    await AccountMapping.updateOne(
      { site, key: rules.mappingKeyOf(reason) },
      {
        $set: { account: accountId },
        $setOnInsert: {
          label: `Selisih opname: ${rules.REASON_LABEL[reason]}`,
          group: 'inventory',
          isDebit: reason !== 'ditemukan',
        },
      },
      { upsert: true }
    );
  }
  return getReasonAccounts(site);
};

module.exports = {
  createOpname,
  updateOpname,
  startOpname,
  submitOpname,
  rejectOpname,
  approveOpname,
  cancelOpname,
  deleteOpname,
  getOpname,
  describe,
  getOpnames,
  getRunning,
  getJournalPreview,
  getReasonAccounts,
  setReasonAccounts,
};
