const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment-timezone');
const { queryList } = require('../purchase/purchase.listQuery');
const { periodFilter, resolvePeriod } = require('../purchase/purchase.period');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { roundMoney, roundAll } = require('../../utils/money');
const { expenseAmounts } = require('./purchaseBill.expense.presentation');
const { PurchaseBill } = require('./purchaseBill.model');
const { Tax } = require('../tax/tax.model');
const { taxTypeForExpense, effectiveTaxRate } = require('../tax/tax.type');
const { Tag } = require('../tag/tag.model');
const {
  BILL_STATUS,
  BILL_STATUS_LABEL,
  BILL_SOURCE,
  BILL_TYPE,
  EXPENSE_STAGE,
  BILL_PAYABLE_STATUSES,
} = require('./purchaseBill.constant');
const {
  EXPENSE_CATEGORIES,
  EXPENSE_PPH,
  EXPENSE_PPN_ACCOUNT_NUMBER,
  expensePphType,
  isExpenseAccountSelectable,
  resolveExpensePayableAccountId,
  calculateExpense,
  applyExpensePricing,
} = require('./purchaseBill.expense');
const { Account } = require('../account/account.model');
const { Contact } = require('../contact/contact.model');
const { Department } = require('../department/department.model');
const { User } = require('../../models/user.model');
const { AccessRole } = require('../../models/roleMenus/accessRole.model');
const { ACCESS_ROLE_DEFAULT } = require('../../constant/roles');
const { assertPostableAccounts, isHeadAccount } = require('../account/account.hierarchy');
const { isUnrestricted } = require('../../utils/permissionRights');
const approvalEngine = require('../approval/approval.engine');
const approvalService = require('../approval/approval.service');
const journalService = require('../journal/journal.service');
const purchaseBillService = require('./purchaseBill.service');
const common = require('../purchase/purchase.common');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const settingService = require('../setting/setting.service');
const evidence = require('../pettyCash/pettyCashEvidence.service');

const APP_TIMEZONE = 'Asia/Jakarta';
const CATEGORY_BY_ID = new Map(EXPENSE_CATEGORIES.map((category) => [category.id, category]));
const STAGE_LABEL = {
  [EXPENSE_STAGE.DRAFT]: 'Draf',
  [EXPENSE_STAGE.PENDING_VERIFICATION]: 'Menunggu verifikasi',
  [EXPENSE_STAGE.RETURNED]: 'Dikembalikan',
  [EXPENSE_STAGE.PENDING_APPROVAL]: 'Menunggu persetujuan',
  [EXPENSE_STAGE.REJECTED]: 'Ditolak',
  [EXPENSE_STAGE.POSTED]: 'Dibukukan',
  [EXPENSE_STAGE.CANCELLED]: 'Dibatalkan',
};
const TERMINAL_APPROVAL_STAGES = [EXPENSE_STAGE.REJECTED, EXPENSE_STAGE.CANCELLED];
let postExpense;

const idOf = (value) => (value && value._id ? value._id : value) || null;
const sameId = (left, right) => !!left && !!right && String(idOf(left)) === String(idOf(right));
const toNumber = (value) => Number(value || 0);
const moneyUnits = (value, precision) => Math.round(toNumber(value) * 10 ** precision);
const isPosted = (doc) => doc.expenseStage === EXPENSE_STAGE.POSTED;

const getExpenseById = async (expenseId, site, { session } = {}) => {
  const query = PurchaseBill.findOne({ _id: expenseId, site, type: BILL_TYPE.EXPENSE });
  const doc = await (session ? query.session(session) : query);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Biaya tidak ditemukan');
  return doc;
};

const accountByNumber = async (accountNumber, site, session) => {
  const query = Account.findOne({ site, accountNumber, deleted: false }).setOptions({ autopopulate: false });
  return session ? query.session(session) : query;
};

const accountById = async (accountId, site, session) => {
  const query = Account.findOne({ _id: accountId, site, deleted: false })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID', options: { autopopulate: false } });
  return session ? query.session(session) : query;
};

const assertExpenseAccount = async (accountId, site, session) => {
  const account = await accountById(accountId, site, session);
  if (
    !isExpenseAccountSelectable({
      accountNumber: account && account.accountNumber,
      name: account && account.name,
      isArchived: account && account.isArchived,
      isHead: account ? isHeadAccount(account) : false,
    })
  ) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih akun daun kelompok 5 atau 6 yang bisa dipakai untuk biaya');
  }
  await assertPostableAccounts([account._id]);
  return account;
};

const assertReferenceAccount = async (account, site, session, { bankAndCash = false } = {}) => {
  if (!account || account.site?.toString() !== site.toString() || account.isArchived || isHeadAccount(account)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun tidak ditemukan atau tidak bisa dipakai');
  }
  if (bankAndCash && !account.isBankAndCash) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih rekening kas atau bank sebagai sumber pembayaran');
  }
  await assertPostableAccounts([account._id]);
  return account;
};

const buildExpenseItems = (items) => {
  return items.map((item, index) => {
    const name = String(item.category || '').trim();
    const description = String(item.description || '').trim();
    const gross = toNumber(item.gross);
    if (!name || !description || !(gross > 0)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Baris ${index + 1}: nama biaya, keterangan, dan nilai lebih dari 0 wajib diisi`
      );
    }
    return {
      purchaseOrder: null,
      purchaseOrderItem: null,
      goodsReceipt: null,
      goodsReceiptItem: null,
      product: null,
      account: null,
      expenseCategory: name,
      expenseGross: gross,
      expensePpn: false,
      expenseTaxAccount: null,
      expenseWithholdingTax: null,
      expenseWithholdingAccount: null,
      expenseWithholdingAmount: 0,
      description,
      quantity: 1,
      unit: null,
      unitPrice: gross,
      tax: null,
      discountAmount: 0,
      freightAmount: 0,
      taxAmount: 0,
      amount: gross,
      accrualCleared: 0,
      advanceCost: 0,
      retentionAmount: 0,
      returnedQty: 0,
    };
  });
};

const assertDepartment = async (departmentId, site, session) => {
  const query = Department.findOne({ _id: departmentId, site, isActive: true, deleted: false }).setOptions({
    autopopulate: false,
  });
  const department = await (session ? query.session(session) : query);
  if (!department) throw new ApiError(httpStatus.BAD_REQUEST, 'Departemen tidak ditemukan atau tidak aktif');
  return department;
};

const assertRecipient = async (contactId, site, session) => {
  const query = Contact.findOne({ _id: contactId, site, deleted: false }).setOptions({ autopopulate: false });
  const recipient = await (session ? query.session(session) : query);
  if (!recipient) throw new ApiError(httpStatus.BAD_REQUEST, 'Penerima tidak ditemukan');
  return recipient;
};

const assertMakerOrAccounting = async (doc, actor) => {
  if (sameId(doc.createdBy, actor) || isUnrestricted(actor)) return;
  const roleIds = (actor.accessRole || []).map((role) => idOf(role)).filter(Boolean);
  const accounting = roleIds.length
    ? await AccessRole.exists({ _id: { $in: roleIds }, name: ACCESS_ROLE_DEFAULT.ACCOUNTANT })
    : false;
  if (!accounting) throw new ApiError(httpStatus.FORBIDDEN, 'Hanya pembuat biaya atau Accounting yang bisa melakukan ini');
};

const ensureExpenseVerificationPlan = async (doc, site) => {
  if (doc.approvalPlan && doc.approvalPlan.length > 0) return doc.approvalPlan;
  const plan = await approvalService.getPlanFor(site, 'EXPENSE', doc.total);
  doc.set({ approvalPlan: plan, approvalStage: 0, approvals: [] });
  return plan;
};

const addEvent = (doc, action, actor, note = '', roleName = '') => {
  doc.expenseLog.push({
    action,
    by: actor._id || actor.id,
    at: new Date(),
    note: String(note || '').trim(),
    roleName: String(roleName || '').trim(),
  });
};

const configuredExpenseTax = async (taxId, expectedType, site, session) => {
  if (!taxId) return null;
  const query = Tax.findOne({ _id: taxId, site, deleted: false }).setOptions({ autopopulate: false });
  const tax = await (session ? query.session(session) : query);
  if (!tax) throw new ApiError(httpStatus.BAD_REQUEST, 'Pajak tidak ditemukan untuk site ini');
  if (tax.isActive === false) throw new ApiError(httpStatus.BAD_REQUEST, `Pajak ${tax.name} tidak aktif`);
  const type = expectedType || taxTypeForExpense(tax);
  if (taxTypeForExpense(tax) !== type) {
    const typeLabel = expectedType === 'other' ? 'Lainnya' : expectedType.toUpperCase();
    throw new ApiError(httpStatus.BAD_REQUEST, `Pilih pajak bertipe ${typeLabel} untuk kolom ini`);
  }
  const mappingKey = type === 'ppn' ? 'purchase_tax' : 'purchase_withholding_payable';
  const mapped = tax.purchaseAccount ? null : await settingService.getAccountMappingByKey(site, mappingKey);
  const accountId = idOf(tax.purchaseAccount || mapped?.account);
  if (!accountId) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Akun pembelian untuk ${tax.name} belum diatur di Pengaturan Pajak atau Pemetaan Akun`
    );
  }
  const account = await accountById(accountId, site, session);
  await assertReferenceAccount(account, site, session);
  return {
    _id: tax._id,
    name: tax.name,
    rate: tax.rate,
    dppNumerator: tax.dppNumerator,
    dppDenominator: tax.dppDenominator,
    purchaseAccount: account._id,
    impact: type === 'ppn' ? 'add' : 'deduct',
  };
};

const priceExpenseLines = async (lines, pphType = 'none', site, session, requestPrecision) => {
  const precision = requestPrecision ?? (await settingService.getDecimalPrecision(site));
  const pricedInput = await Promise.all(
    lines.map(async (line) => {
      const account = await assertExpenseAccount(line.account, site, session);
      const configured = [];
      // eslint-disable-next-line no-restricted-syntax
      for (const taxId of line.taxes || []) {
        // eslint-disable-next-line no-await-in-loop
        configured.push(await configuredExpenseTax(taxId, null, site, session));
      }
      const ppnTax = configured.length
        ? configured.find((tax) => tax.impact === 'add')
        : await configuredExpenseTax(line.ppnTaxId, 'ppn', site, session);
      const pphTax = configured.length
        ? configured.find((tax) => tax.impact === 'deduct')
        : await configuredExpenseTax(line.pphTaxId, 'other', site, session);
      let ppnRate = 0;
      if (ppnTax) ppnRate = effectiveTaxRate(ppnTax);
      else if (line.ppn) ppnRate = 11;
      let expenseTaxAccount = ppnTax ? idOf(ppnTax.purchaseAccount) : null;
      if (!ppnTax && line.ppn) {
        const legacyPpnAccount = await accountByNumber(EXPENSE_PPN_ACCOUNT_NUMBER, site, session);
        if (!legacyPpnAccount) {
          throw new ApiError(httpStatus.BAD_REQUEST, `Akun PPN Masukan ${EXPENSE_PPN_ACCOUNT_NUMBER} tidak tersedia`);
        }
        await assertReferenceAccount(legacyPpnAccount, site, session);
        expenseTaxAccount = legacyPpnAccount._id;
      }
      const expenseWithholdingAccount = pphTax ? idOf(pphTax.purchaseAccount) : null;
      return {
        ...line,
        expenseAccount: account._id,
        ppn: Boolean(ppnTax || line.ppn),
        ppnTaxId: ppnTax ? ppnTax._id : null,
        ppnRate,
        ppnTaxCode: ppnTax ? ppnTax.name : '',
        expenseTaxAccount,
        pphTaxId: pphTax ? pphTax._id : null,
        pphRate: pphTax ? effectiveTaxRate(pphTax) : undefined,
        pphTaxCode: pphTax ? pphTax.name : '',
        expenseWithholdingAccount,
        ...(configured.length
          ? {
              taxRules: configured.map((tax) => ({
                tax: tax._id,
                account: tax.purchaseAccount,
                name: tax.name,
                rate: tax.rate,
                dppNumerator: tax.dppNumerator,
                dppDenominator: tax.dppDenominator,
                impact: tax.impact,
              })),
              pphTaxCode: configured
                .filter((tax) => tax.impact === 'deduct')
                .map((tax) => tax.name)
                .join(', '),
            }
          : {}),
      };
    })
  );
  const totals = calculateExpense({ lines: pricedInput, pphType }, precision);
  const pph = EXPENSE_PPH[pphType];
  if (!pph) throw new ApiError(httpStatus.BAD_REQUEST, 'Jenis PPh tidak dikenal');
  const withholdingAccount = pph.accountNumber ? await accountByNumber(pph.accountNumber, site, session) : null;
  if (pph.accountNumber && !withholdingAccount) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Akun Hutang ${pph.taxCode} ${pph.accountNumber} tidak tersedia`);
  }
  if (withholdingAccount) await assertReferenceAccount(withholdingAccount, site, session);
  return { totals, precision, withholdingAccount };
};

const assertNoActiveExpenseDuplicate = async ({ doc, vendorId, invoiceNumber, transactionDate, site, session }) => {
  if (!invoiceNumber) return;

  const filter = {
    site,
    type: BILL_TYPE.EXPENSE,
    vendor: vendorId,
    vendorInvoiceNumber: invoiceNumber,
    transactionDate: {
      $gte: moment.tz(transactionDate, APP_TIMEZONE).startOf('day').toDate(),
      $lte: moment.tz(transactionDate, APP_TIMEZONE).endOf('day').toDate(),
    },
    expenseStage: { $nin: [EXPENSE_STAGE.REJECTED, EXPENSE_STAGE.CANCELLED] },
    status: { $ne: BILL_STATUS.VOID },
  };
  if (doc._id) filter._id = { $ne: doc._id };

  let query = PurchaseBill.findOne(filter).select('transactionNumber').setOptions({ autopopulate: false });
  if (session) query = query.session(session);
  const duplicate = await query;
  if (duplicate) {
    const message = `Nomor tagihan "${invoiceNumber}" sudah digunakan pada biaya ${duplicate.transactionNumber} untuk vendor ini`;
    throw new ApiError(httpStatus.BAD_REQUEST, message, [
      { field: 'vendorInvoiceNumber', code: 'DUPLICATE_VENDOR_INVOICE', message },
    ]);
  }
};

const assertExpenseTagsBelongToSite = async (tagIds, site, session) => {
  const ids = [...new Set((tagIds || []).map(String))];
  if (!ids.length) return [];
  const query = Tag.countDocuments({ _id: { $in: ids }, site, deleted: false });
  if (session) query.session(session);
  const count = await query;
  if (count !== ids.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Satu atau lebih tag tidak ditemukan');
  return ids.map((id) => new mongoose.Types.ObjectId(id));
};

const saveDraftData = async (doc, data, site, actorId, session, precision) => {
  const vendor = await assertRecipient(data.vendor, site, session);
  const vendorInvoiceNumber = String(data.vendorInvoiceNumber || '').trim();
  await assertNoActiveExpenseDuplicate({
    doc,
    vendorId: vendor._id,
    invoiceNumber: vendorInvoiceNumber,
    transactionDate: data.transactionDate,
    site,
    session,
  });
  const department = data.department ? await assertDepartment(data.department, site, session) : null;
  const transactionDate = new Date(data.transactionDate);
  if (Number.isNaN(transactionDate.getTime())) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal tagihan tidak valid');
  }
  if (moment.tz(transactionDate, APP_TIMEZONE).isAfter(moment.tz(APP_TIMEZONE), 'day')) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal tagihan tidak boleh melewati hari ini');
  }
  const payLater = data.paidDirect ? false : data.payLater !== false;
  if (!payLater && !data.paidDirect) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Sumber dan rekening pembayaran langsung wajib ditentukan');
  }
  const items = buildExpenseItems(data.lines);
  const tags = await assertExpenseTagsBelongToSite(data.tags || [], site, session);
  const { totals, withholdingAccount } = await priceExpenseLines(
    data.lines.map((line, index) => ({
      expenseCategory: items[index].expenseCategory,
      description: items[index].description,
      gross: items[index].expenseGross,
      ppn: line.ppn,
      ppnTaxId: line.ppnTax || null,
      pphTaxId: line.pphTax || null,
      taxes: line.taxes,
      account: line.account,
    })),
    data.pphType,
    site,
    session,
    precision
  );
  const pricedItems = applyExpensePricing(items, totals.lines);
  const dueDate = payLater
    ? new Date(data.dueDate || moment.tz(transactionDate, APP_TIMEZONE).add(14, 'days').toDate())
    : transactionDate;
  if (payLater && moment.tz(dueDate, APP_TIMEZONE).isBefore(moment.tz(transactionDate, APP_TIMEZONE), 'day')) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Jatuh tempo wajib diisi dan tidak boleh sebelum tanggal tagihan');
  }
  if (data.paidDirect) {
    const sourceAccount = await accountById(data.paidDirect.account, site, session);
    await assertReferenceAccount(sourceAccount, site, session, { bankAndCash: true });
    const paidDate = new Date(data.paidDirect.date);
    if (Number.isNaN(paidDate.getTime()) || moment.tz(paidDate, APP_TIMEZONE).isAfter(moment.tz(APP_TIMEZONE), 'day')) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal bayar tidak valid atau melewati hari ini');
    }
    if (moment.tz(paidDate, APP_TIMEZONE).isBefore(moment.tz(transactionDate, APP_TIMEZONE), 'day')) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal bayar tidak boleh sebelum tanggal tagihan');
    }
    doc.set('paidDirect', { date: paidDate, source: data.paidDirect.source || '', account: sourceAccount._id });
  } else {
    doc.set('paidDirect', null);
  }

  Object.assign(doc, {
    transactionDate,
    vendor: vendor._id,
    vendorInvoiceNumber,
    taxInvoiceNumber: totals.taxAmount > 0 || totals.withholdingAmount > 0 ? String(data.taxInvoiceNumber || '').trim() : '',
    department: department ? department._id : null,
    source: BILL_SOURCE.MANUAL,
    purchaseOrders: [],
    goodsReceipts: [],
    paymentTerm: null,
    termSnapshot: null,
    dueDate,
    isPriceIncludeTax: true,
    items: pricedItems,
    subtotal: totals.subtotal,
    discountType: null,
    discountValue: 0,
    discountAmount: 0,
    freightAmount: 0,
    taxAmount: totals.taxAmount,
    total: totals.total,
    retentionAmount: 0,
    withholdingType: totals.withholdingType,
    withholdingValue: totals.withholdingValue,
    withholdingAmount: totals.withholdingAmount,
    withholdingAccount: withholdingAccount ? withholdingAccount._id : null,
    withholdingTaxCode: totals.withholdingTaxCode,
    finalAmount: totals.finalAmount,
    paidAmount: 0,
    returnedAmount: 0,
    returnedNet: 0,
    returnedWithholding: 0,
    creditAppliedAmount: 0,
    remainingAmount: totals.finalAmount,
    status: BILL_STATUS.DRAFT,
    payableAccount: null,
    memo: data.memo || '',
    tags,
    updatedBy: actorId,
  });
  return doc;
};

/** Prepare an imported draft through the form's reference, account and pricing guards, without persisting. */
const prepareImportedExpense = async (data, site, actor, session, precision) => {
  const doc = new PurchaseBill({
    site,
    type: BILL_TYPE.EXPENSE,
    kind: 'BILL',
    expenseStage: EXPENSE_STAGE.DRAFT,
    createdBy: actor.id,
    updatedBy: actor.id,
  });
  await saveDraftData(doc, data, site, actor.id, session, precision);
  addEvent(doc, 'DRAFT_SAVED', actor, 'Impor Excel/CSV');
  return doc;
};

/** Persist a validated import inside the caller's batch transaction; never submit or post a journal. */
const saveImportedExpense = async (doc, site, session) => {
  doc.set('transactionNumber', await generatePurchaseNumber(site, 'expense', { session }));
  await doc.save({ session });
  return doc;
};

/** Save a biaya draft in the vendor-bill collection. Files and submission are separate so an upload failure stays editable. */
const createExpenseDraft = async (data, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = new PurchaseBill({
      site,
      type: BILL_TYPE.EXPENSE,
      kind: 'BILL',
      expenseStage: EXPENSE_STAGE.DRAFT,
      transactionNumber: await generatePurchaseNumber(site, 'expense', { session }),
      transactionDate: data.transactionDate,
      createdBy: actor.id,
      updatedBy: actor.id,
    });
    await saveDraftData(doc, data, site, actor.id, session);
    addEvent(doc, 'DRAFT_SAVED', actor);
    await doc.save({ session });
    await session.commitTransaction();
    logger.info('Draf biaya disimpan', { id: doc.id, transactionNumber: doc.transactionNumber, by: actor.id });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Update a draft or returned expense; the submitter may only change their own request. */
const updateExpenseDraft = async (expenseId, data, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getExpenseById(expenseId, site, { session });
    if (![EXPENSE_STAGE.DRAFT, EXPENSE_STAGE.RETURNED].includes(doc.expenseStage)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Hanya draf atau biaya yang dikembalikan yang bisa diubah');
    }
    await assertMakerOrAccounting(doc, actor);
    await saveDraftData(doc, data, site, actor.id, session);
    if (doc.expenseStage === EXPENSE_STAGE.RETURNED) {
      addEvent(doc, 'DRAFT_UPDATED', actor, doc.expenseReturnNote);
    } else {
      addEvent(doc, 'DRAFT_UPDATED', actor);
    }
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

const addExpenseAttachments = async (expenseId, files, site, actor) => {
  const doc = await getExpenseById(expenseId, site);
  if (![EXPENSE_STAGE.DRAFT, EXPENSE_STAGE.RETURNED].includes(doc.expenseStage)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Bukti hanya bisa ditambah pada draf atau biaya yang dikembalikan');
  }
  await assertMakerOrAccounting(doc, actor);
  return common.addAttachments(doc, files, site);
};

const assertReadyToSubmit = (doc) => {
  if (
    !doc.items.length ||
    doc.items.some(
      (item) =>
        !item.expenseCategory ||
        !item.description ||
        !(item.expenseGross > 0) ||
        !item.account ||
        (item.expensePpn && !item.expenseTaxAccount) ||
        (item.expenseWithholdingTax && !item.expenseWithholdingAccount)
    )
  ) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Setiap baris harus memiliki nama biaya, keterangan, nilai, akun beban, dan status PPN'
    );
  }
  if (
    doc.withholdingTaxCode &&
    !doc.withholdingAccount &&
    (!doc.items.some((item) => item.expenseWithholdingTax) ||
      doc.items.some((item) => item.expenseWithholdingAmount > 0 && !item.expenseWithholdingAccount))
  ) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun hutang PPh belum tersedia untuk jenis PPh yang dipilih');
  }
  if (!doc.attachments || doc.attachments.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampirkan minimal satu bukti tagihan atau bukti bayar');
  }
};

/** Submit or resubmit a complete expense to the configured verifier roles. */
const submitExpense = async (expenseId, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getExpenseById(expenseId, site, { session });
    if (![EXPENSE_STAGE.DRAFT, EXPENSE_STAGE.RETURNED].includes(doc.expenseStage)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya tidak bisa diajukan dari status ini');
    }
    if (!sameId(doc.createdBy, actor) && !isUnrestricted(actor)) {
      throw new ApiError(httpStatus.FORBIDDEN, 'Hanya pembuat biaya yang bisa mengajukan biaya ini');
    }
    assertReadyToSubmit(doc);
    await common.assertPeriodOpen(doc.transactionDate, site);
    await evidence.claimEvidence(
      {
        site,
        ownerType: 'EXPENSE',
        ownerId: doc._id,
        receiptNumber: doc.vendorInvoiceNumber,
        taxInvoiceNumber: doc.taxInvoiceNumber,
        expenseIdentity: { vendor: idOf(doc.vendor), transactionDate: doc.transactionDate },
      },
      session
    );
    const wasReturned = doc.expenseStage === EXPENSE_STAGE.RETURNED;
    const plan = await approvalService.getPlanFor(site, 'EXPENSE', doc.total);
    doc.expenseStage = EXPENSE_STAGE.PENDING_VERIFICATION;
    doc.expenseReturnNote = '';
    approvalEngine.submitForApproval(doc, plan);
    addEvent(doc, wasReturned ? 'RESUBMITTED' : 'SUBMITTED', actor);
    await doc.save({ session });
    await session.commitTransaction();
    logger.info('Biaya diajukan untuk verifikasi', { id: doc.id, by: actor.id });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const previewExpenseVerification = async (expenseId, data, site) => {
  const doc = await getExpenseById(expenseId, site);
  if (doc.expenseStage !== EXPENSE_STAGE.PENDING_VERIFICATION) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya tidak sedang menunggu verifikasi');
  }
  if (doc.items.some((item) => item.taxes?.length)) {
    const { totals, precision } = await priceExpenseLines(
      doc.items.map((item) => ({
        gross: item.expenseGross,
        account: idOf(item.account),
        ppn: item.expensePpn,
        ppnTaxId: idOf(item.tax),
        pphTaxId: idOf(item.expenseWithholdingTax),
        taxes: (item.taxes || []).map(idOf),
      })),
      expensePphType(doc),
      site
    );
    return { ...totals, precision };
  }
  const updates = new Map(data.lines.map((line) => [line.index, line]));
  if (updates.size !== doc.items.length || doc.items.some((_, index) => !updates.has(index))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tetapkan status PPN untuk semua baris biaya');
  }
  const lines = doc.items.map((item, index) => ({
    expenseCategory: item.expenseCategory,
    description: item.description,
    gross: item.expenseGross,
    ppn: updates.get(index).ppn,
  }));
  const precision = await settingService.getDecimalPrecision(site);
  return { ...calculateExpense({ lines, pphType: data.pphType }, precision), precision };
};

/** Preview an expense draft with the same server-owned VAT and withholding rules used for posting. */
const previewExpenseDraft = async (data, site) => {
  const precision = await settingService.getDecimalPrecision(site);
  const lines = await Promise.all(
    data.lines.map(async (line) => {
      if (line.taxes?.length) {
        const taxes = await Promise.all(line.taxes.map((id) => configuredExpenseTax(id, null, site)));
        return {
          gross: line.gross,
          taxRules: taxes.map((tax) => ({
            tax: tax._id,
            account: tax.purchaseAccount,
            name: tax.name,
            rate: tax.rate,
            dppNumerator: tax.dppNumerator,
            dppDenominator: tax.dppDenominator,
            impact: tax.impact,
          })),
        };
      }
      const ppnTax = await configuredExpenseTax(line.ppnTax, 'ppn', site);
      const pphTax = await configuredExpenseTax(line.pphTax, 'other', site);
      let ppnRate = 0;
      if (ppnTax) ppnRate = effectiveTaxRate(ppnTax);
      else if (line.ppn) ppnRate = 11;
      return {
        gross: line.gross,
        ppn: Boolean(ppnTax || line.ppn),
        ppnRate,
        ppnTaxCode: ppnTax ? ppnTax.name : '',
        pphRate: pphTax ? effectiveTaxRate(pphTax) : undefined,
        pphTaxCode: pphTax ? pphTax.name : '',
        pphTaxId: pphTax ? pphTax._id : null,
      };
    })
  );
  const totals = calculateExpense({ lines, pphType: data.pphType || 'none' }, precision);
  return {
    lines: totals.lines.map(({ gross, amount, taxAmount, withholdingAmount }) => ({
      gross,
      amount,
      taxAmount,
      withholdingAmount,
    })),
    subtotal: totals.subtotal,
    taxAmount: totals.taxAmount,
    total: totals.total,
    withholdingAmount: totals.withholdingAmount,
    finalAmount: totals.finalAmount,
    precision,
  };
};

const verifyExpense = async (expenseId, data, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getExpenseById(expenseId, site, { session });
    if (doc.expenseStage !== EXPENSE_STAGE.PENDING_VERIFICATION) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya tidak sedang menunggu verifikasi');
    }
    await ensureExpenseVerificationPlan(doc, site);
    const segregation = await common.getSegregationOfDuties(site);
    const decision = approvalEngine.assertCanDecide(doc, actor, { segregation });
    const legacyConfig = doc.items.some((item) => !item.account);
    const legacyUpdates = new Map((data.lines || []).map((line) => [line.index, line]));
    const pricingLines = doc.items.map((item, index) => {
      const legacyUpdate = legacyUpdates.get(index);
      return {
        expenseCategory: item.expenseCategory,
        description: item.description,
        gross: item.expenseGross,
        ppn: legacyConfig && legacyUpdate ? legacyUpdate.ppn : item.expensePpn,
        account: item.account || (legacyConfig && legacyUpdate ? legacyUpdate.account : null),
      };
    });
    if (pricingLines.some((line) => !line.account)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Akun beban belum ditetapkan. Kembalikan biaya agar pengaju melengkapinya di formulir.'
      );
    }
    const pphType = legacyConfig ? data.pphType || 'none' : expensePphType(doc);
    const selectedTaxes = doc.items.some((item) => item.tax || item.expenseWithholdingTax);
    const resolvedPricingLines = pricingLines.map((line, index) => {
      const item = doc.items[index];
      return {
        ...line,
        ppnTaxId: idOf(item.tax),
        pphTaxId: idOf(item.expenseWithholdingTax),
        taxes: (item.taxes || []).map(idOf),
        pphRate: selectedTaxes ? undefined : line.pphRate,
      };
    });
    const { totals, withholdingAccount } = await priceExpenseLines(resolvedPricingLines, pphType, site, session);
    const verificationComplete = approvalEngine.recordApproval(doc, actor, data.note, { segregation });
    addEvent(doc, 'VERIFIED', actor, data.note, decision.role.name);
    if (!verificationComplete) {
      doc.updatedBy = actor.id;
      await doc.save({ session });
      await session.commitTransaction();
      logger.info('Keputusan verifikasi biaya dicatat', {
        id: doc.id,
        by: actor.id,
        role: decision.role.name,
        approvalStage: decision.index,
      });
      return doc;
    }
    const vendor = doc.paidDirect ? null : await Contact.findOne({ _id: idOf(doc.vendor), site }).session(session);
    const payableAccountId = await resolveExpensePayableAccountId(
      Boolean(doc.paidDirect),
      idOf(vendor && vendor.mappingAccount && vendor.mappingAccount.apAccount),
      () => common.getMappedAccount(site, 'accounts_payable')
    );
    const payableAccount = payableAccountId ? await accountById(payableAccountId, site, session) : null;
    if (!doc.paidDirect && !payableAccount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun Hutang Usaha pada pemetaan tidak tersedia');
    }
    if (payableAccount) await assertReferenceAccount(payableAccount, site, session);

    doc.items.forEach((item, index) => {
      const line = totals.lines[index];
      item.set({
        account: line.expenseAccount,
        expensePpn: line.ppn,
        expenseTaxAccount: line.expenseTaxAccount,
        ...(Object.prototype.hasOwnProperty.call(line, 'ppnTaxId') && { tax: line.ppnTaxId || null }),
        expenseWithholdingTax: line.pphTaxId || null,
        expenseWithholdingAccount: line.expenseWithholdingAccount || null,
        expenseWithholdingAmount: line.withholdingAmount || 0,
        ...(line.taxDetails ? { taxes: line.taxDetails.map((tax) => tax.tax), taxDetails: line.taxDetails } : {}),
        amount: line.amount,
        unitPrice: line.amount,
        tax: line.ppnTaxId || null,
        taxAmount: line.taxAmount,
      });
    });
    Object.assign(doc, {
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      total: totals.total,
      withholdingType: totals.withholdingType,
      withholdingValue: totals.withholdingValue,
      withholdingAmount: totals.withholdingAmount,
      withholdingTaxCode: totals.withholdingTaxCode,
      withholdingAccount: withholdingAccount ? withholdingAccount._id : null,
      payableAccount: doc.paidDirect ? doc.paidDirect.account : payableAccount._id,
      finalAmount: totals.finalAmount,
      dueDate: doc.paidDirect ? doc.paidDirect.date : doc.dueDate,
      taxInvoiceNumber: legacyConfig ? String(data.taxInvoiceNumber || '').trim() : doc.taxInvoiceNumber,
      verifiedAt: new Date(),
      verifiedBy: actor.id,
    });
    await evidence.claimEvidence(
      {
        site,
        ownerType: 'EXPENSE',
        ownerId: doc._id,
        receiptNumber: doc.vendorInvoiceNumber,
        taxInvoiceNumber: doc.taxInvoiceNumber,
        expenseIdentity: { vendor: idOf(doc.vendor), transactionDate: doc.transactionDate },
      },
      session
    );
    doc.expenseReturnNote = '';
    await postExpense(doc, site, actor, session);
    addEvent(doc, 'POSTED', actor);
    await doc.save({ session });
    await session.commitTransaction();
    logger.info('Biaya diverifikasi dan dibukukan', {
      id: doc.id,
      by: actor.id,
      role: decision.role.name,
      total: doc.total,
    });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const returnExpense = async (expenseId, reason, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getExpenseById(expenseId, site, { session });
    if (doc.expenseStage !== EXPENSE_STAGE.PENDING_VERIFICATION) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya tidak sedang menunggu verifikasi');
    }
    await ensureExpenseVerificationPlan(doc, site);
    const segregation = await common.getSegregationOfDuties(site);
    const decision = approvalEngine.assertCanDecide(doc, actor, { segregation });
    doc.set({
      expenseStage: EXPENSE_STAGE.RETURNED,
      expenseReturnNote: reason,
      approvalStage: null,
      approvalPlan: [],
      approvals: [],
      updatedBy: actor.id,
    });
    addEvent(doc, 'RETURNED', actor, reason, decision.role.name);
    await doc.save({ session });
    await session.commitTransaction();
    logger.info('Biaya dikembalikan ke pengaju', { id: doc.id, by: actor.id, role: decision.role.name });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const assertExpenseAccounts = async (doc, site, session) => {
  const query = Account.find({
    site,
    _id: {
      $in: [
        ...doc.items.map((item) => idOf(item.account)),
        ...doc.items.map((item) => idOf(item.expenseTaxAccount)),
        ...doc.items.map((item) => idOf(item.expenseWithholdingAccount)),
        ...doc.items.flatMap((item) => (item.taxDetails || []).map((tax) => idOf(tax.account))),
        idOf(doc.withholdingAccount),
        idOf(doc.payableAccount),
      ].filter(Boolean),
    },
    deleted: false,
  }).setOptions({ autopopulate: false });
  if (session) query.session(session);
  const accounts = await query;
  const byId = new Map(accounts.map((account) => [String(account._id), account]));
  const required = [
    ...doc.items.flatMap((item) => (item.taxDetails || []).map((tax) => idOf(tax.account))),
    ...doc.items.map((item) => idOf(item.account)),
    ...doc.items.filter((item) => item.expensePpn).map((item) => idOf(item.expenseTaxAccount)),
    ...doc.items
      .filter((item) => toNumber(item.expenseWithholdingAmount) > 0)
      .map((item) => idOf(item.expenseWithholdingAccount)),
    idOf(doc.withholdingAccount),
    idOf(doc.payableAccount),
  ].filter(Boolean);
  if (required.some((id) => !byId.has(String(id)))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun biaya, pajak, hutang, atau rekening sumber tidak tersedia');
  }
  await assertPostableAccounts(required);
  doc.items.forEach((item) => {
    const account = byId.get(String(idOf(item.account)));
    if (!account || account.isArchived || isHeadAccount(account) || !/^[56]-/.test(account.accountNumber)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun beban sudah tidak bisa dipakai; verifikasi ulang akun biaya');
    }
  });
};

postExpense = async (doc, site, actor, session) => {
  await assertExpenseAccounts(doc, site, session);
  const precision = await settingService.getDecimalPrecision(site);
  await common.assertPeriodOpen(doc.transactionDate, site);
  const net = new Map();
  const post = (account, amount, debit, description) => {
    const value = roundMoney(amount, precision);
    if (!value) return;
    if (!account) throw new ApiError(httpStatus.BAD_REQUEST, `Akun ${description} belum ditentukan`);
    const id = String(account);
    const row = net.get(id) || { account, debit: 0, credit: 0 };
    row[debit ? 'debit' : 'credit'] = roundMoney(row[debit ? 'debit' : 'credit'] + value, precision);
    net.set(id, row);
  };
  doc.items.forEach((item) => {
    post(item.account, item.amount, true, 'beban');
    if (item.taxDetails?.length) {
      item.taxDetails.forEach((tax) => post(tax.account, Math.abs(tax.amount), tax.impact === 'add', tax.name));
      return;
    }
    post(item.expenseTaxAccount, item.taxAmount, true, 'PPN masukan');
    if (item.expenseWithholdingTax) {
      post(item.expenseWithholdingAccount, item.expenseWithholdingAmount, false, 'hutang PPh');
    }
  });
  if (!doc.items.some((item) => item.expenseWithholdingTax)) {
    post(doc.withholdingAccount, doc.withholdingAmount, false, 'hutang PPh');
  }
  post(doc.payableAccount, doc.finalAmount, false, doc.paidDirect ? 'rekening sumber' : 'hutang usaha');
  const transactionDetail = [...net.values()].map((line) => ({
    account: line.account,
    description: `Biaya ${doc.transactionNumber}`,
    debit: line.debit,
    credit: line.credit,
  }));
  const debitUnits = transactionDetail.reduce((sum, line) => sum + moneyUnits(line.debit, precision), 0);
  const creditUnits = transactionDetail.reduce((sum, line) => sum + moneyUnits(line.credit, precision), 0);
  if (debitUnits !== creditUnits) throw new ApiError(httpStatus.BAD_REQUEST, 'Jurnal biaya tidak seimbang');

  const journal = await journalService.createJournalTransaction(
    {
      site,
      transactionDate: doc.transactionDate,
      notes: doc.vendorInvoiceNumber
        ? `Biaya ${doc.transactionNumber} (${doc.vendorInvoiceNumber})`
        : `Biaya ${doc.transactionNumber}`,
      transactionDetail,
      sourceType: JOURNAL_SOURCE.BILL,
      sourceId: doc._id,
      tags: doc.tags,
    },
    session,
    actor.id
  );
  Object.assign(doc, {
    journalTransaction: journal._id,
    status: doc.paidDirect ? BILL_STATUS.PAID : BILL_STATUS.VERIFIED,
    paidAmount: doc.paidDirect ? doc.finalAmount : 0,
    remainingAmount: doc.paidDirect ? 0 : doc.finalAmount,
    verifiedAt: doc.verifiedAt || new Date(),
    verifiedBy: doc.verifiedBy || actor.id,
    bookedAt: new Date(),
    bookedBy: actor.id,
    expenseStage: EXPENSE_STAGE.POSTED,
    updatedBy: actor.id,
  });
};

const approveExpense = async (expenseId, note, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getExpenseById(expenseId, site, { session });
    if (doc.expenseStage !== EXPENSE_STAGE.PENDING_APPROVAL) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya tidak sedang menunggu persetujuan');
    }
    const segregation = await common.getSegregationOfDuties(site);
    const fullyApproved = approvalEngine.recordApproval(doc, actor, note, { segregation });
    addEvent(doc, 'APPROVED', actor, note);
    if (fullyApproved) {
      await postExpense(doc, site, actor, session);
      addEvent(doc, 'POSTED', actor);
    }
    await doc.save({ session });
    await session.commitTransaction();
    logger.info('Persetujuan biaya dicatat', { id: doc.id, status: doc.status, by: actor.id });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const rejectExpense = async (expenseId, reason, site, actor) => {
  const doc = await getExpenseById(expenseId, site);
  if (doc.expenseStage !== EXPENSE_STAGE.PENDING_APPROVAL) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya tidak sedang menunggu persetujuan');
  }
  const segregation = await common.getSegregationOfDuties(site);
  approvalEngine.recordRejection(doc, actor, reason, { segregation });
  doc.expenseStage = EXPENSE_STAGE.REJECTED;
  doc.updatedBy = actor.id;
  addEvent(doc, 'REJECTED', actor, reason);
  await doc.save();
  logger.info('Biaya ditolak', { id: doc.id, by: actor.id });
  return doc;
};

const voidExpense = async (expenseId, reason, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getExpenseById(expenseId, site, { session });
    if (TERMINAL_APPROVAL_STAGES.includes(doc.expenseStage) || doc.status === BILL_STATUS.VOID) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya yang ditolak atau dibatalkan tidak bisa dibatalkan lagi');
    }
    if (!isPosted(doc)) {
      await assertMakerOrAccounting(doc, actor);
      doc.status = BILL_STATUS.VOID;
      doc.expenseStage = EXPENSE_STAGE.CANCELLED;
      doc.remainingAmount = 0;
      doc.voidReason = reason;
      doc.updatedBy = actor.id;
      addEvent(doc, 'CANCELLED', actor, reason);
      await doc.save({ session });
      await evidence.releaseEvidence(site, 'EXPENSE', doc._id, session);
      await session.commitTransaction();
      logger.info('Biaya sebelum dibukukan dibatalkan', { id: doc.id, by: actor.id });
      return doc;
    }
    if (doc.paidDirect) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya yang dibayar langsung tidak bisa dibatalkan setelah dibukukan');
    }
    if (toNumber(doc.paidAmount) > 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Batalkan payment voucher biaya terlebih dahulu');
    }
    // eslint-disable-next-line global-require
    const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
    // eslint-disable-next-line global-require
    const { PAYMENT_REQUEST_OPEN_STATUSES, PAYMENT_REQUEST_STATUS } = require('../purchasePayment/paymentRequest.constant');
    const activeRequestStatuses = PAYMENT_REQUEST_OPEN_STATUSES.filter(
      (status) => status !== PAYMENT_REQUEST_STATUS.REJECTED
    );
    const request = await PurchasePaymentRequest.findOne({
      site,
      'items.bill': doc._id,
      status: { $in: activeRequestStatuses },
    })
      .select('transactionNumber')
      .session(session);
    if (request) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Biaya masih ada di payment request ${request.transactionNumber}. Batalkan payment request itu terlebih dahulu`
      );
    }
    if (doc.returnedAmount > 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya sudah memiliki retur. Batalkan retur terlebih dahulu');
    }
    const { PurchaseReturn } = mongoose.models;
    if (PurchaseReturn && (await PurchaseReturn.exists({ site, bill: doc._id, status: { $ne: 'VOID' } }).session(session))) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya sudah memiliki retur. Batalkan retur terlebih dahulu');
    }
    if (doc.creditApplications.some((application) => !application.voided && application.source !== 'ADVANCE')) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya masih memakai kredit retur. Batalkan alokasi itu terlebih dahulu');
    }
    const reversalDate = new Date();
    await common.assertPeriodOpen(reversalDate, site);
    await journalService.voidJournalTransaction(doc.journalTransaction, actor.id, {
      session,
      bypassSourceBlock: true,
      reversalDate,
    });
    doc.status = BILL_STATUS.VOID;
    doc.expenseStage = EXPENSE_STAGE.CANCELLED;
    doc.remainingAmount = 0;
    doc.voidReason = reason;
    doc.voidedAt = reversalDate;
    doc.voidedBy = actor.id;
    doc.updatedBy = actor.id;
    addEvent(doc, 'CANCELLED', actor, reason);
    await doc.save({ session });
    await evidence.releaseEvidence(site, 'EXPENSE', doc._id, session);
    await session.commitTransaction();
    logger.info('Biaya dibukukan dibatalkan', { id: doc.id, by: actor.id });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const eventUsers = async (docs) => {
  const ids = [
    ...new Set(
      docs
        .flatMap((doc) => [doc.createdBy, ...(doc.expenseLog || []).map((entry) => entry.by)])
        .filter(Boolean)
        .map(String)
    ),
  ];
  if (!ids.length) return new Map();
  const [users, userRoles] = await Promise.all([
    User.find({ _id: { $in: ids } })
      .setOptions({ autopopulate: false })
      .select('name email role')
      .lean(),
    User.collection.find({ _id: { $in: ids } }, { projection: { _id: 1, accessRole: 1 } }).toArray(),
  ]);
  const rolesByUser = new Map(
    userRoles.map((user) => [String(user._id), (user.accessRole || []).filter(Boolean).map(String)])
  );
  const roleIds = [...new Set([...rolesByUser.values()].flat())];
  const roles = roleIds.length
    ? await AccessRole.find({ _id: { $in: roleIds } })
        .setOptions({ autopopulate: false })
        .select('name')
        .lean()
    : [];
  const roleNames = new Map(roles.map((role) => [String(role._id), role.name]));
  return new Map(
    users.map((user) => [
      String(user._id),
      {
        id: String(user._id),
        name: user.name || user.email,
        roles: (rolesByUser.get(String(user._id)) || []).map((role) => roleNames.get(role)).filter(Boolean),
        role: user.role || '',
      },
    ])
  );
};

const expenseStatusLabel = (doc) => {
  if (doc.expenseStage && doc.expenseStage !== EXPENSE_STAGE.POSTED && doc.expenseStage !== EXPENSE_STAGE.CANCELLED) {
    return STAGE_LABEL[doc.expenseStage];
  }
  if (doc.expenseStage === EXPENSE_STAGE.CANCELLED || doc.status === BILL_STATUS.VOID)
    return STAGE_LABEL[EXPENSE_STAGE.CANCELLED];
  if (
    BILL_PAYABLE_STATUSES.includes(doc.status) &&
    doc.remainingAmount > 0 &&
    doc.dueDate &&
    moment.tz(doc.dueDate, APP_TIMEZONE).isBefore(moment.tz(APP_TIMEZONE).startOf('day'))
  ) {
    return 'Jatuh tempo';
  }
  return BILL_STATUS_LABEL[doc.status] || STAGE_LABEL[EXPENSE_STAGE.POSTED];
};

const toExpenseViews = async (docs, { site, actor = null, detailed = false } = {}) => {
  const [users, departments, paymentRequestRefs] = await Promise.all([
    eventUsers(docs),
    Department.find({ _id: { $in: docs.map((doc) => idOf(doc.department)).filter(Boolean) }, site })
      .setOptions({ autopopulate: false })
      .select('name')
      .lean(),
    detailed ? Promise.resolve(null) : purchaseBillService.paymentRequestRefsOf(docs, site),
  ]);
  const departmentNames = new Map(departments.map((department) => [String(department._id), department.name]));
  const accountIds = docs
    .flatMap((doc) => [
      idOf(doc.paidDirect && doc.paidDirect.account),
      ...doc.items.flatMap((item) => [
        idOf(item.account),
        idOf(item.expenseTaxAccount),
        idOf(item.expenseWithholdingAccount),
      ]),
    ])
    .filter(Boolean);
  const accounts = accountIds.length
    ? await Account.find({ _id: { $in: accountIds }, site })
        .setOptions({ autopopulate: false })
        .select('accountNumber name')
        .lean()
    : [];
  const accountByIdMap = new Map(accounts.map((account) => [String(account._id), account]));
  const tagIds = [...new Set(docs.flatMap((doc) => (doc.tags || []).map(String)))];
  const tags = tagIds.length
    ? await Tag.find({ _id: { $in: tagIds }, site, deleted: false })
        .setOptions({ autopopulate: false })
        .select('_id name')
        .lean()
    : [];
  const tagNames = new Map(tags.map((tag) => [String(tag._id), tag.name]));
  const segregation = actor ? await common.getSegregationOfDuties(site) : false;
  const hasLegacyPendingVerification =
    actor &&
    docs.some(
      (doc) =>
        doc.expenseStage === EXPENSE_STAGE.PENDING_VERIFICATION && (!doc.approvalPlan || doc.approvalPlan.length === 0)
    );
  let legacyVerificationPlan = [];
  if (hasLegacyPendingVerification) {
    try {
      legacyVerificationPlan = await approvalService.getPlanFor(site, 'EXPENSE');
    } catch (error) {
      if (error.statusCode !== httpStatus.BAD_REQUEST) throw error;
    }
  }
  const actorRoleIds = actor ? (actor.accessRole || []).map((role) => idOf(role)).filter(Boolean) : [];
  const actorIsAccounting = actorRoleIds.length
    ? !!(await AccessRole.exists({ _id: { $in: actorRoleIds }, name: ACCESS_ROLE_DEFAULT.ACCOUNTANT }))
    : false;
  return Promise.all(
    docs.map(async (doc) => {
      const base = detailed
        ? await purchaseBillService.toView(doc, site)
        : { ...doc.toJSON(), paymentRequestRefs: paymentRequestRefs.get(String(doc._id)) || [] };
      const usesLegacyVerificationPlan =
        doc.expenseStage === EXPENSE_STAGE.PENDING_VERIFICATION &&
        (!doc.approvalPlan || doc.approvalPlan.length === 0) &&
        legacyVerificationPlan.length > 0;
      const approvalDoc = usesLegacyVerificationPlan
        ? {
            ...doc.toObject(),
            approvalPlan: legacyVerificationPlan,
            approvalStage: 0,
            approvals: [],
          }
        : doc;
      const usedApprovalIndexes = new Set();
      const expenseLog = (doc.expenseLog || []).map((entry) => {
        const approvalIndex =
          entry.action === 'APPROVED'
            ? (doc.approvals || []).findIndex(
                (approval, index) => !usedApprovalIndexes.has(index) && sameId(approval.by, entry.by)
              )
            : -1;
        const approval = approvalIndex >= 0 ? doc.approvals[approvalIndex] : null;
        if (approvalIndex >= 0) usedApprovalIndexes.add(approvalIndex);
        const level = approval && doc.approvalPlan && doc.approvalPlan[approval.level];
        const role = level && level.roles.find((candidate) => sameId(candidate.role, approval.role));
        return {
          action: entry.action,
          by: users.get(String(idOf(entry.by))) || null,
          at: entry.at,
          note: entry.note,
          roleName: entry.roleName || (role ? role.name : ''),
        };
      });
      const json = {
        ...base,
        type: BILL_TYPE.EXPENSE,
        expenseStage: doc.expenseStage,
        tagNames: (doc.tags || []).map((tag) => tagNames.get(String(tag))).filter(Boolean),
        statusLabel: expenseStatusLabel(doc),
        expenseReturnNote: doc.expenseReturnNote,
        department: doc.department
          ? { id: String(idOf(doc.department)), name: departmentNames.get(String(idOf(doc.department))) || '' }
          : null,
        paidDirect: doc.paidDirect
          ? {
              date: doc.paidDirect.date,
              source: doc.paidDirect.source,
              account: accountByIdMap.get(String(idOf(doc.paidDirect.account))) || null,
            }
          : null,
        items: (base.items || []).map((item, index) => {
          const source = doc.items[index];
          const category = CATEGORY_BY_ID.get(source && source.expenseCategory);
          return {
            ...item,
            expenseCategory: source && source.expenseCategory,
            expenseCategoryName: category ? category.name : (source && source.expenseCategory) || '',
            expenseGross: source && source.expenseGross,
            expensePpn: Boolean(source && source.expensePpn),
            account: accountByIdMap.get(String(idOf(source && source.account))) || null,
            expenseTaxAccount: accountByIdMap.get(String(idOf(source && source.expenseTaxAccount))) || null,
            expenseWithholdingAccount: accountByIdMap.get(String(idOf(source && source.expenseWithholdingAccount))) || null,
          };
        }),
        createdByInfo: users.get(String(idOf(doc.createdBy))) || null,
        ...(usesLegacyVerificationPlan && { approvalPlan: legacyVerificationPlan }),
        expenseLog,
      };
      if (actor) {
        const approvalView = approvalEngine.approvalView(approvalDoc, actor, { segregation });
        Object.assign(json, approvalView, {
          isOwner: sameId(doc.createdBy, actor),
          canVoid:
            !TERMINAL_APPROVAL_STAGES.includes(doc.expenseStage) &&
            doc.status !== BILL_STATUS.VOID &&
            (isPosted(doc) ? !doc.paidDirect : sameId(doc.createdBy, actor) || actorIsAccounting || isUnrestricted(actor)),
          canVerify: doc.expenseStage === EXPENSE_STAGE.PENDING_VERIFICATION && approvalView.canDecide,
          canReturn: doc.expenseStage === EXPENSE_STAGE.PENDING_VERIFICATION && approvalView.canDecide,
          canEdit:
            [EXPENSE_STAGE.DRAFT, EXPENSE_STAGE.RETURNED].includes(doc.expenseStage) &&
            (sameId(doc.createdBy, actor) || actorIsAccounting || isUnrestricted(actor)),
          canSubmit:
            [EXPENSE_STAGE.DRAFT, EXPENSE_STAGE.RETURNED].includes(doc.expenseStage) &&
            (sameId(doc.createdBy, actor) || isUnrestricted(actor)),
        });
      }
      return json;
    })
  );
};

const statusFilter = (status, today) => {
  if (status === 'draft') return { expenseStage: EXPENSE_STAGE.DRAFT };
  if (status === 'pending_verification') return { expenseStage: EXPENSE_STAGE.PENDING_VERIFICATION };
  if (status === 'pending_approval') return { expenseStage: EXPENSE_STAGE.PENDING_APPROVAL };
  if (status === 'returned') return { expenseStage: EXPENSE_STAGE.RETURNED };
  if (status === 'rejected') return { expenseStage: EXPENSE_STAGE.REJECTED };
  if (status === 'cancelled') return { $or: [{ expenseStage: EXPENSE_STAGE.CANCELLED }, { status: BILL_STATUS.VOID }] };
  if (status === 'overdue')
    return { status: { $in: BILL_PAYABLE_STATUSES }, remainingAmount: { $gt: 0 }, dueDate: { $lt: today } };
  if (status === 'unpaid') return { status: { $in: BILL_PAYABLE_STATUSES }, remainingAmount: { $gt: 0 } };
  if (status === 'paid') return { status: BILL_STATUS.PAID, remainingAmount: { $lte: 0 } };
  return null;
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const summaryFor = async (site, precision, filter = {}) => {
  const match = PurchaseBill.find({ ...filter, site, type: BILL_TYPE.EXPENSE, deleted: false }).cast(PurchaseBill);
  const [summary, monthRows] = await Promise.all([
    PurchaseBill.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          pendingVerificationCount: {
            $sum: { $cond: [{ $eq: ['$expenseStage', EXPENSE_STAGE.PENDING_VERIFICATION] }, 1, 0] },
          },
          pendingVerificationAmount: {
            $sum: { $cond: [{ $eq: ['$expenseStage', EXPENSE_STAGE.PENDING_VERIFICATION] }, '$total', 0] },
          },
          pendingApprovalCount: { $sum: { $cond: [{ $eq: ['$expenseStage', EXPENSE_STAGE.PENDING_APPROVAL] }, 1, 0] } },
          pendingApprovalAmount: {
            $sum: { $cond: [{ $eq: ['$expenseStage', EXPENSE_STAGE.PENDING_APPROVAL] }, '$total', 0] },
          },
          unpaidCount: {
            $sum: {
              $cond: [{ $and: [{ $in: ['$status', BILL_PAYABLE_STATUSES] }, { $gt: ['$remainingAmount', 0] }] }, 1, 0],
            },
          },
          unpaidAmount: {
            $sum: {
              $cond: [
                { $and: [{ $in: ['$status', BILL_PAYABLE_STATUSES] }, { $gt: ['$remainingAmount', 0] }] },
                '$remainingAmount',
                0,
              ],
            },
          },
        },
      },
    ]),
    PurchaseBill.aggregate([
      {
        $match: {
          $and: [match, { expenseStage: EXPENSE_STAGE.POSTED, status: { $ne: BILL_STATUS.VOID } }],
        },
      },
      { $unwind: '$items' },
      { $group: { _id: null, amount: { $sum: '$items.amount' } } },
    ]),
  ]);
  const values = summary[0] || {};
  return {
    pendingVerification: {
      count: values.pendingVerificationCount || 0,
      amount: roundMoney(values.pendingVerificationAmount || 0, precision),
    },
    pendingApproval: {
      count: values.pendingApprovalCount || 0,
      amount: roundMoney(values.pendingApprovalAmount || 0, precision),
    },
    unpaid: {
      count: values.unpaidCount || 0,
      amount: roundMoney(values.unpaidAmount || 0, precision),
    },
    thisMonth: roundMoney(monthRows[0]?.amount || 0, precision),
  };
};

const getExpenses = async (site, query = {}, actor = null, options = {}) => {
  const today = moment.tz(APP_TIMEZONE).startOf('day').toDate();
  const filter = { site, type: BILL_TYPE.EXPENSE };
  const statuses = query.status ? [].concat(query.status) : [];
  const clauses = statuses.map((status) => statusFilter(status, today)).filter(Boolean);
  if (clauses.length === 1) Object.assign(filter, clauses[0]);
  else if (clauses.length > 1) filter.$or = clauses;
  if (query.department) filter.department = query.department;
  if (query.category) {
    // User-entered names are matched literally, including punctuation.
    // eslint-disable-next-line security/detect-non-literal-regexp
    filter['items.expenseCategory'] = new RegExp(escapeRegex(query.category.trim()), 'i');
  }
  if (query.tag) filter.tags = query.tag;
  Object.assign(filter, periodFilter(query));
  if (query.bookedThisMonth) {
    filter.expenseStage = EXPENSE_STAGE.POSTED;
    filter.status = { $ne: BILL_STATUS.VOID };
    filter.bookedAt = {
      $gte: moment.tz(APP_TIMEZONE).startOf('month').toDate(),
      $lt: moment.tz(APP_TIMEZONE).add(1, 'month').startOf('month').toDate(),
    };
  }
  if (query.search) {
    // The user input is escaped above before it is used to build a Mongo search pattern.
    // eslint-disable-next-line security/detect-non-literal-regexp
    const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
    const vendors = await Contact.find({ site, $or: [{ displayName: regex }, { companyName: regex }] })
      .setOptions({ autopopulate: false })
      .select('_id')
      .lean();
    const search = {
      $or: [
        { transactionNumber: regex },
        { vendorInvoiceNumber: regex },
        { 'items.description': regex },
        { 'items.expenseCategory': regex },
        ...(vendors.length ? [{ vendor: { $in: vendors.map((vendor) => vendor._id) } }] : []),
      ],
    };
    filter.$and = [...(filter.$and || []), search];
  }
  const sortField = ['transactionDate', 'createdAt', 'transactionNumber', 'total', 'dueDate'].includes(query.sortBy)
    ? query.sortBy
    : 'transactionDate';
  const precision = options.precision ?? (await settingService.getDecimalPrecision(site));
  const [result, summary] = await Promise.all([
    queryList(
      PurchaseBill,
      filter,
      {
        sortBy: `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'},_id:asc`,
        page: query.page || 1,
        limit: query.limit || 10,
        autopopulate: true,
      },
      options.all
    ),
    options.all ? null : summaryFor(site, precision, filter),
  ]);
  const items = await toExpenseViews(result.results, { site, actor });
  return {
    period: resolvePeriod(query),
    items: items.map((item) => {
      const { lines, ...amounts } = expenseAmounts(item);
      return { ...item, displayAmounts: roundAll(amounts, precision) };
    }),
    page: result.page,
    limit: result.limit,
    totalPages: result.totalPages,
    totalResults: result.totalResults,
    summary,
    precision,
    categories: EXPENSE_CATEGORIES,
  };
};

const expenseTagView = (tag) => ({ id: String(tag._id || tag.id), name: tag.name, color: tag.color });

const getExpenseTags = async (site, { search = '', limit = 100 } = {}) => {
  const filter = { site, deleted: false };
  if (search.trim()) {
    // User input is escaped before it is used for tag-name matching.
    // eslint-disable-next-line security/detect-non-literal-regexp
    filter.name = new RegExp(escapeRegex(search.trim()), 'i');
  }
  const tags = await Tag.find(filter)
    .setOptions({ autopopulate: false })
    .select('_id name color')
    .sort({ name: 1 })
    .limit(Math.min(limit, 100))
    .lean();
  return tags.map(expenseTagView);
};

const createExpenseTag = async (name, site) => {
  const normalizedName = String(name || '').trim();
  const existing = await Tag.findOne({
    site,
    deleted: false,
    // The escaped name is used for an exact, case-insensitive duplicate check.
    // eslint-disable-next-line security/detect-non-literal-regexp
    name: new RegExp(`^${escapeRegex(normalizedName)}$`, 'i'),
  })
    .setOptions({ autopopulate: false })
    .lean();
  if (existing) return expenseTagView(existing);
  const [created] = await Tag.create([{ site, name: normalizedName }]);
  return expenseTagView(created);
};

const getExpense = async (expenseId, site, actor = null, options = {}) => {
  const doc = await getExpenseById(expenseId, site);
  const [view] = await toExpenseViews([doc], { site, actor, detailed: true });
  const precision = options.precision ?? (await settingService.getDecimalPrecision(site));
  const { lines, ...amounts } = expenseAmounts(view);
  return { ...view, displayAmounts: roundAll(amounts, precision), precision };
};

module.exports = {
  prepareImportedExpense,
  saveImportedExpense,
  createExpenseDraft,
  updateExpenseDraft,
  addExpenseAttachments,
  submitExpense,
  previewExpenseDraft,
  previewExpenseVerification,
  verifyExpense,
  returnExpense,
  approveExpense,
  rejectExpense,
  voidExpense,
  getExpenses,
  getExpenseTags,
  createExpenseTag,
  getExpense,
};
