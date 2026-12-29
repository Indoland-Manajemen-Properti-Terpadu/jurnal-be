const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { queryList } = require('../purchase/purchase.listQuery');
const { periodFilter, resolvePeriod } = require('../purchase/purchase.period');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { PurchaseReturn } = require('./purchaseReturn.model');
const {
  RETURN_STATUS,
  RETURN_STATUS_LABEL,
  RETURN_SETTLEMENT,
  RETURN_SETTLEMENT_LABEL,
} = require('./purchaseReturn.constant');
const { calculateReturn } = require('./purchaseReturn.calc');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { BILL_STATUS, BILL_PAYABLE_STATUSES } = require('../purchaseBill/purchaseBill.constant');
const { billRemaining, billStatusAfterSettlement } = require('../purchaseBill/purchaseBill.calc');
const { buildBillJournalLines } = require('../purchaseBill/purchaseBill.journal');
const { Contact } = require('../contact/contact.model');
const { GoodsReceipt } = require('../goodsReceipt/goodsReceipt.model');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { resolveItemAccounts } = require('../purchase/purchaseAccounts');
const { MOVEMENT_TYPE, STOCK_SOURCE } = require('../stock/stock.constant');
const stockService = require('../stock/stock.service');
const { StockMovement } = require('../stock/stockMovement.model');
const warehouseService = require('../warehouse/warehouse.service');
const { assertDifferentUser } = require('../approval/approval.engine');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const journalService = require('../journal/journal.service');
const common = require('../purchase/purchase.common');
const { refsOf, pick } = require('../purchase/purchase.refs');
const { journalsOf } = require('../purchase/purchase.journals');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'finalAmount'];
// a bill can be returned against once it is verified and until it is void
const RETURNABLE_BILL_STATUSES = [...BILL_PAYABLE_STATUSES, BILL_STATUS.PAID];

const idOf = (value) => (value && value._id ? value._id : value) || null;

const baseView = (doc) => ({
  ...doc.toJSON(),
  statusLabel: RETURN_STATUS_LABEL[doc.status],
  settlementLabel: RETURN_SETTLEMENT_LABEL[doc.settlement],
});

const toView = async (doc, site, { includeJournals = true } = {}) => {
  const [bills, journals] = await Promise.all([
    refsOf('PurchaseBill', [doc.bill], site),
    includeJournals
      ? journalsOf(
          [
            { id: doc.journalTransaction, role: 'RETURN', label: 'Posting retur pembelian' },
            { id: doc.refundJournal, role: 'REFUND', label: 'Refund dari vendor' },
          ],
          site
        )
      : [],
  ]);
  const history = [
    { type: 'CREATED', label: 'Retur dibuat', at: doc.createdAt, by: doc.createdBy },
    ...(doc.postedAt ? [{ type: 'POSTED', label: 'Retur diposting', at: doc.postedAt, by: doc.postedBy }] : []),
    ...(doc.refundDate ? [{ type: 'REFUND', label: 'Refund dicatat', at: doc.refundDate }] : []),
    ...(doc.status === RETURN_STATUS.VOID
      ? [{ type: 'VOID', label: 'Retur dibatalkan', at: doc.updatedAt, by: doc.updatedBy, reason: doc.voidReason }]
      : []),
  ];
  return { ...baseView(doc), billRef: pick(bills, doc.bill), journals, history };
};

const getPurchaseReturnById = async (returnId, site, { session } = {}) => {
  const doc = await PurchaseReturn.findOne({ _id: returnId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Retur pembelian tidak ditemukan');
  return doc;
};

/** `calculateReturn` with its errors answered as 400. */
const compute = (bill, lines) => {
  try {
    return calculateReturn(bill, lines);
  } catch (error) {
    if (error.code) throw new ApiError(httpStatus.BAD_REQUEST, error.message);
    throw error;
  }
};

/** The fields a return stores: its lines (with the bill item's product, unit and description) and the totals. */
const returnFields = (bill, lines) => {
  const result = compute(bill, lines);
  const items = result.items.map((line) => {
    const billItem = bill.items.id(line.billItem);
    // a faktur DP is a prepayment held on Uang Muka Pembelian, not goods: it is voided, not returned
    if (billItem && billItem.advanceCost > 0) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `${billItem.description || 'Baris DP'} adalah uang muka dan tidak bisa diretur`
      );
    }
    return {
      ...line,
      product: idOf(billItem.product),
      description: billItem.description,
      unit: idOf(billItem.unit),
    };
  });
  const { items: ignored, ...totals } = result;
  return { items, ...totals };
};

const getReturnableBill = async (billId, site, session) => {
  const bill = await PurchaseBill.findOne({ _id: billId, site }).session(session || null);
  if (!bill) throw new ApiError(httpStatus.NOT_FOUND, 'Faktur vendor tidak ditemukan');
  common.assertStatus(bill, RETURNABLE_BILL_STATUSES, 'Retur hanya bisa dibuat untuk faktur yang sudah diverifikasi');
  return bill;
};

/** Preview the journal-facing return amount and how it settles the bill before saving. */
const previewPurchaseReturn = async (data, site) => {
  const bill = await getReturnableBill(data.bill, site);
  const fields = returnFields(bill, data.items);
  const remaining = billRemaining(bill);
  const appliedToBill = Math.min(fields.finalAmount, remaining);
  return {
    ...fields,
    billStatus: bill.status,
    billRemaining: remaining,
    appliedToBill,
    vendorCredit: round(fields.finalAmount - appliedToBill, 2),
  };
};

/**
 * Make a purchase return (debit note) as a draft against a verified bill.
 * @param {Object} data - validated body
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<PurchaseReturn>}
 */
const createPurchaseReturn = async (data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await getReturnableBill(data.bill, site, session);
    const fields = returnFields(bill, data.items);
    const transactionNumber = await generatePurchaseNumber(site, 'purchaseReturn', { session });
    const [doc] = await PurchaseReturn.create(
      [
        {
          site,
          transactionNumber,
          transactionDate: data.transactionDate,
          vendor: idOf(bill.vendor),
          bill: bill._id,
          reason: data.reason,
          settlement: data.settlement || RETURN_SETTLEMENT.DEDUCT,
          warehouse: data.warehouse || null,
          memo: data.memo,
          ...fields,
          status: RETURN_STATUS.DRAFT,
          createdBy: userId,
          updatedBy: userId,
        },
      ],
      { session }
    );
    await session.commitTransaction();
    logger.info('Retur pembelian dibuat', { id: doc.id, transactionNumber, bill: bill.id });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * List returns with filters and pagination.
 */
const getPurchaseReturns = async (site, query = {}, options = {}) => {
  const filter = { site };
  if (query.status) filter.status = { $in: [].concat(query.status) };
  if (query.settlement) filter.settlement = query.settlement;
  if (query.vendor) filter.vendor = query.vendor;
  if (query.bill) filter.bill = query.bill;
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  Object.assign(filter, periodFilter(query));
  if (query.withCredit) {
    filter.status = RETURN_STATUS.POSTED;
    filter.creditRemaining = { $gt: 0 };
  }
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  const result = await queryList(
    PurchaseReturn,
    filter,
    {
      sortBy,
      page: query.page,
      limit: query.limit,
      // vendor, department, products and units as objects, like the detail
      autopopulate: true,
    },
    options.all
  );
  const bills = await refsOf(
    'PurchaseBill',
    result.results.map((r) => r.bill),
    site
  );
  result.results = result.results.map((doc) => ({ ...baseView(doc), billRef: pick(bills, doc.bill) }));
  return { ...result, period: resolvePeriod(query) };
};

/** Update a draft return; its amounts are worked out again. */
const updatePurchaseReturn = async (returnId, data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseReturnById(returnId, site, { session });
    common.assertStatus(doc, [RETURN_STATUS.DRAFT], 'Hanya retur berstatus draft yang bisa diubah');
    const bill = await getReturnableBill(doc.bill, site, session);

    const lines = data.items || doc.items.map((i) => ({ billItem: i.billItem, quantity: i.quantity }));
    Object.assign(doc, {
      transactionDate: data.transactionDate ?? doc.transactionDate,
      reason: data.reason ?? doc.reason,
      settlement: data.settlement ?? doc.settlement,
      warehouse: data.warehouse !== undefined ? data.warehouse : doc.warehouse,
      memo: data.memo ?? doc.memo,
      ...returnFields(bill, lines),
      updatedBy: userId,
    });
    await doc.save({ session });
    await session.commitTransaction();
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Post a return: the amounts are worked out again from the bill as it is now, the debit note journal is made
 * (the bill journal for the returned part, the other way round) and the bill owes less. What the bill cannot
 * take off (it is already paid) stays as credit with the vendor.
 *   Dr accounts payable, purchase discount, withholding payable
 *     Cr expense / inventory, input VAT
 * The poster must be someone other than the maker.
 * @param {string} returnId
 * @param {string} site
 * @param {Object} actor - `req.user`
 * @returns {Promise<PurchaseReturn>}
 */
const postPurchaseReturn = async (returnId, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseReturnById(returnId, site, { session });
    common.assertStatus(doc, [RETURN_STATUS.DRAFT], 'Hanya retur berstatus draft yang bisa diposting');
    assertDifferentUser(
      doc.createdBy,
      actor,
      'Retur harus diposting oleh orang yang berbeda dari pembuatnya',
      await common.getSegregationOfDuties(site)
    );
    await common.assertPeriodOpen(doc.transactionDate, site);

    const bill = await getReturnableBill(doc.bill, site, session);
    const vendor = await Contact.findOne({ _id: idOf(bill.vendor), site }).session(session);
    const fields = returnFields(
      bill,
      doc.items.map((i) => ({ billItem: i.billItem, quantity: i.quantity }))
    );

    // the journal: the bill journal of the returned part, turned round
    const billItems = fields.items.map((line) => {
      const billItem = bill.items.id(line.billItem);
      return {
        product: idOf(billItem.product),
        account: idOf(billItem.account),
        tax: idOf(billItem.tax),
        taxDetails: line.taxDetails,
        taxAmount: line.taxAmount,
      };
    });
    const itemAccounts = await resolveItemAccounts(billItems, site, session);
    const stockMovements = [];
    if (itemAccounts.some((account) => account.isInventory)) {
      let warehouseId = idOf(doc.warehouse);
      if (!warehouseId) {
        const receiptIds = fields.items
          .filter((line, index) => itemAccounts[index].isInventory)
          .map((line) => idOf(bill.items.id(line.billItem).goodsReceipt))
          .filter(Boolean);
        if (receiptIds.length > 0) {
          const receipts = await GoodsReceipt.find({ _id: { $in: receiptIds }, site })
            .setOptions({ autopopulate: false })
            .select('warehouse')
            .session(session)
            .lean();
          const sourceWarehouses = [
            ...new Set(
              receipts
                .map((receipt) => idOf(receipt.warehouse))
                .filter(Boolean)
                .map(String)
            ),
          ];
          if (sourceWarehouses.length > 1) {
            throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih gudang untuk retur yang berasal dari beberapa gudang');
          }
          warehouseId = sourceWarehouses[0] || null;
        }
      }
      const warehouse = await warehouseService.resolveWarehouse(site, warehouseId, session);
      doc.warehouse = warehouse._id;
      await fields.items.reduce(
        (previous, line, index) =>
          previous.then(async () => {
            if (itemAccounts[index].isInventory) {
              stockMovements.push(
                await stockService.issue({
                  site,
                  product: idOf(line.product),
                  warehouse: warehouse._id,
                  quantity: line.quantity,
                  date: doc.transactionDate,
                  type: MOVEMENT_TYPE.PURCHASE_RETURN,
                  source: { type: STOCK_SOURCE.PURCHASE_RETURN, id: doc._id, itemId: doc.items[index]._id },
                  userId: actor.id,
                  session,
                })
              );
            }
          }),
        Promise.resolve()
      );
    }
    const expensedDiscount = round(
      fields.items.reduce((sum, line, index) => sum + (itemAccounts[index].isInventory ? 0 : line.discountAmount), 0),
      2
    );
    const accounts = {
      payable:
        idOf(bill.payableAccount) ||
        idOf(vendor.mappingAccount && vendor.mappingAccount.apAccount) ||
        (await common.getMappedAccount(site, 'accounts_payable')),
      discount: expensedDiscount > 0 ? await common.getMappedAccount(site, 'purchase_discount') : null,
      withholding:
        fields.withholdingAmount > 0
          ? idOf(bill.withholdingAccount) || (await common.getMappedAccount(site, 'purchase_withholding_payable'))
          : null,
      accrual: null,
    };
    const description = `Retur pembelian ${doc.transactionNumber} (faktur ${bill.transactionNumber})`;
    let transactionDetail;
    try {
      transactionDetail = buildBillJournalLines({
        items: fields.items.map((line, index) => ({
          expenseAccount: itemAccounts[index].expenseAccount,
          taxAccount: itemAccounts[index].taxAccount,
          taxAccounts: itemAccounts[index].taxAccounts,
          amount: line.amount,
          discountAmount: line.discountAmount,
          taxAmount: line.taxAmount,
          capitalizeDiscount: itemAccounts[index].isInventory,
          accrualCleared: 0,
        })),
        accounts,
        amounts: fields,
        description,
      }).map((entry) => ({ ...entry, debit: entry.credit, credit: entry.debit }));
    } catch (error) {
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, error.message);
    }

    // Stock leaves at moving-average cost. Keep the journal's inventory credit at that same value; put the
    // difference from the vendor-bill cost on the existing purchase inventory adjustment account.
    if (stockMovements.length > 0) {
      const addSignedLine = (account, amount, lineDescription) => {
        if (!amount) return;
        const existing = transactionDetail.find((entry) => String(entry.account) === String(account));
        if (existing) {
          const signed = round(existing.debit - existing.credit + amount, 2);
          existing.debit = Math.max(signed, 0);
          existing.credit = Math.max(-signed, 0);
        } else {
          transactionDetail.push({
            account,
            description: lineDescription,
            debit: amount > 0 ? amount : 0,
            credit: amount < 0 ? -amount : 0,
          });
        }
      };
      const movementByItem = new Map(stockMovements.map((movement) => [String(movement.sourceItemId), movement]));
      const inventoryAdjustments = fields.items
        .map((line, index) => {
          if (!itemAccounts[index].isInventory) return null;
          const movement = movementByItem.get(String(doc.items[index]._id));
          const billedCost = round(line.amount - line.discountAmount, 2);
          const stockCost = round(Math.abs(movement.value), 2);
          return { account: itemAccounts[index].expenseAccount, delta: round(stockCost - billedCost, 2) };
        })
        .filter((entry) => entry && entry.delta !== 0);
      if (inventoryAdjustments.length > 0) {
        const adjustmentAccount = await common.getMappedAccount(site, 'purchase_inventory_adjustment');
        if (inventoryAdjustments.some((entry) => String(entry.account) === String(adjustmentAccount))) {
          throw new ApiError(httpStatus.BAD_REQUEST, 'Akun penyesuaian harga persediaan harus berbeda dari akun persediaan');
        }
        inventoryAdjustments.forEach(({ account, delta }) => {
          addSignedLine(account, -delta, description);
          addSignedLine(adjustmentAccount, delta, `${description} (penyesuaian nilai persediaan)`);
        });
      }
    }

    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: doc.transactionDate,
        notes: description,
        transactionDetail,
        sourceType: JOURNAL_SOURCE.RETURN,
        sourceId: doc._id,
      },
      session,
      actor.id
    );
    if (stockMovements.length > 0) {
      await StockMovement.updateMany(
        { _id: { $in: stockMovements.map((movement) => movement._id) }, site },
        { $set: { journalTransaction: journal._id } },
        { session }
      );
    }

    // DEDUCT: the bill owes less, as far as it still owes anything; the rest (and all of CREDIT and REFUND) stays
    // as credit with the vendor
    const applied =
      doc.settlement === RETURN_SETTLEMENT.DEDUCT && BILL_PAYABLE_STATUSES.includes(bill.status)
        ? Math.min(fields.finalAmount, billRemaining(bill))
        : 0;
    fields.items.forEach((line) => {
      const billItem = bill.items.id(line.billItem);
      billItem.returnedQty = round(billItem.returnedQty + line.quantity, 4);
    });
    bill.returnedNet = round(bill.returnedNet + fields.net, 2);
    bill.returnedWithholding = round(bill.returnedWithholding + fields.withholdingAmount, 2);
    bill.returnedAmount = round(bill.returnedAmount + applied, 2);
    bill.remainingAmount = billRemaining(bill);
    bill.status = billStatusAfterSettlement(bill);
    bill.updatedBy = actor.id;
    await bill.save({ session });

    Object.assign(doc, fields, {
      appliedToBill: applied,
      creditRemaining: round(fields.finalAmount - applied, 2),
      journalTransaction: journal._id,
      status: RETURN_STATUS.POSTED,
      postedAt: new Date(),
      postedBy: actor.id,
      updatedBy: actor.id,
    });
    await doc.save({ session });

    await session.commitTransaction();
    logger.info('Retur pembelian diposting dan dijurnal', {
      id: doc.id,
      transactionNumber: doc.transactionNumber,
      journal: journal.id,
      finalAmount: doc.finalAmount,
      appliedToBill: applied,
    });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Void a return. A posted one reverses its journal and gives its quantities and amounts back to the bill; it is
 * not possible once its credit has been used on other bills (undo that first).
 * @returns {Promise<PurchaseReturn>}
 */
const voidPurchaseReturn = async (returnId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseReturnById(returnId, site, { session });
    common.assertStatus(doc, [RETURN_STATUS.DRAFT, RETURN_STATUS.POSTED], 'Retur sudah dibatalkan');

    if (doc.status === RETURN_STATUS.POSTED) {
      if (doc.creditUsed > 0) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          'Kredit retur sudah dipakai pada faktur lain. Batalkan alokasi kredit itu terlebih dahulu'
        );
      }
      await common.assertPeriodOpen(doc.transactionDate, site);
      if (doc.refundJournal) {
        await common.assertPeriodOpen(doc.refundDate, site);
        await journalService.voidJournalTransaction(doc.refundJournal, userId, { session, bypassSourceBlock: true });
        doc.refundAmount = 0;
      }
      const voided = await journalService.voidJournalTransaction(doc.journalTransaction, userId, {
        session,
        bypassSourceBlock: true,
      });
      const returnSource = { type: STOCK_SOURCE.PURCHASE_RETURN, id: doc._id };
      await stockService.reverse({ site, source: returnSource, userId, session });
      await stockService.pointReversalsToJournal({
        site,
        source: returnSource,
        from: doc.journalTransaction,
        to: voided && voided.reversedBy,
        session,
      });

      const bill = await PurchaseBill.findOne({ _id: doc.bill, site }).session(session);
      doc.items.forEach((line) => {
        const billItem = bill.items.id(line.billItem);
        billItem.returnedQty = Math.max(0, round(billItem.returnedQty - line.quantity, 4));
      });
      bill.returnedNet = Math.max(0, round(bill.returnedNet - doc.net, 2));
      bill.returnedWithholding = Math.max(0, round(bill.returnedWithholding - doc.withholdingAmount, 2));
      bill.returnedAmount = Math.max(0, round(bill.returnedAmount - doc.appliedToBill, 2));
      bill.remainingAmount = billRemaining(bill);
      bill.status = billStatusAfterSettlement(bill);
      bill.updatedBy = userId;
      await bill.save({ session });
    }

    doc.status = RETURN_STATUS.VOID;
    doc.voidReason = reason;
    doc.creditRemaining = 0;
    doc.updatedBy = userId;
    await doc.save({ session });

    await session.commitTransaction();
    logger.info('Retur pembelian dibatalkan', { id: doc.id, by: userId });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * The vendor paid back (part of) the credit of a posted return: Dr cash/bank, Cr accounts payable (the payable
 * the return debited). The credit left goes down by the amount.
 * @param {Object} data - `{ transactionDate, depositAccount, amount? }` (amount: default all the credit left)
 */
const refundPurchaseReturn = async (returnId, data, site, actor) => {
  await common.assertAccountInSite(data.depositAccount, site);
  await assertPostableAccounts([data.depositAccount]);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseReturnById(returnId, site, { session });
    common.assertStatus(doc, [RETURN_STATUS.POSTED], 'Refund hanya bisa dicatat untuk retur yang sudah diposting');
    if (doc.refundJournal) throw new ApiError(httpStatus.BAD_REQUEST, 'Refund retur ini sudah dicatat');
    const amount = round(data.amount ?? doc.creditRemaining, 2);
    if (!(amount > 0) || amount > doc.creditRemaining) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Jumlah refund harus lebih dari 0 dan tidak melebihi sisa kredit retur (${doc.creditRemaining})`
      );
    }
    if (new Date(data.transactionDate) < new Date(doc.transactionDate)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal refund tidak boleh sebelum tanggal retur');
    }
    await common.assertPeriodOpen(data.transactionDate, site);
    const bill = await PurchaseBill.findOne({ _id: doc.bill, site }).session(session);
    const vendor = await Contact.findOne({ _id: idOf(doc.vendor), site }).session(session);
    const payable =
      idOf(bill && bill.payableAccount) ||
      idOf(vendor.mappingAccount && vendor.mappingAccount.apAccount) ||
      (await common.getMappedAccount(site, 'accounts_payable'));
    const description = `Refund retur pembelian ${doc.transactionNumber}`;
    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: data.transactionDate,
        notes: description,
        transactionDetail: [
          { account: data.depositAccount, description, debit: amount, credit: 0 },
          { account: payable, description, debit: 0, credit: amount },
        ],
        sourceType: JOURNAL_SOURCE.RETURN_REFUND,
        sourceId: doc._id,
      },
      session,
      actor.id
    );
    Object.assign(doc, {
      refundAmount: amount,
      refundDate: data.transactionDate,
      refundAccount: data.depositAccount,
      refundJournal: journal._id,
      creditRemaining: round(doc.creditRemaining - amount, 2),
      updatedBy: actor.id,
    });
    await doc.save({ session });
    await session.commitTransaction();
    logger.info('Refund retur pembelian dicatat', { id: doc.id, amount, journal: journal.id });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Add uploaded files to a return that is not void. */
const addPurchaseReturnAttachments = async (returnId, files, site) => {
  const doc = await getPurchaseReturnById(returnId, site);
  if (doc.status === RETURN_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran tidak bisa ditambahkan pada retur yang dibatalkan');
  }
  return common.addAttachments(doc, files, site);
};

module.exports = {
  toView,
  refundPurchaseReturn,
  getPurchaseReturnById,
  previewPurchaseReturn,
  createPurchaseReturn,
  getPurchaseReturns,
  updatePurchaseReturn,
  postPurchaseReturn,
  voidPurchaseReturn,
  addPurchaseReturnAttachments,
};
