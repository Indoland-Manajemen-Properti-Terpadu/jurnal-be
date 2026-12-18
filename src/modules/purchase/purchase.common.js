const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { upload } = require('../../utils/multer');
const MediasModule = require('../medias');
const { Contact } = require('../contact/contact.model');
const { Product } = require('../product/product.model');
const { Unit } = require('../unit/unit.model');
const { Tax } = require('../tax/tax.model');
const settingService = require('../setting/setting.service');
const { Account } = require('../account/account.model');
const accountingPeriodService = require('../accountingPeriod/accountingPeriod.service');
const { calculatePurchaseTotals } = require('./purchase.calc');
const { uniqueIds, applyTaxRates } = require('./purchase.references');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { approvalView } = require('../approval/approval.engine');

/** Throw 400 unless the document is in one of `allowed` statuses. */
const assertStatus = (doc, allowed, message) => {
  if (!allowed.includes(doc.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, message || `Dokumen berstatus ${doc.status} dan tidak bisa diproses`);
  }
};

/**
 * Refuse a step while the form misses required fields (`purchase.required.js`): 400 with every message, and `data`
 * holding the `[{ field, message }]` list so the screen can mark each field.
 */
const assertComplete = (errors, prefix = 'Lengkapi data terlebih dahulu') => {
  if (errors.length > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, `${prefix}: ${errors.map((e) => e.message).join('; ')}`, errors);
  }
};

/** The vendor must be a contact of the site with the `Supplier` type. */
const getSupplier = async (vendorId, site) => {
  const vendor = await Contact.findOne({ _id: vendorId, site });
  if (!vendor) throw new ApiError(httpStatus.NOT_FOUND, 'Vendor tidak ditemukan');
  if (!(vendor.contactType || []).includes('Supplier')) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Kontak yang dipilih bukan bertipe Supplier');
  }
  return vendor;
};

/** Every product and unit used by the items must exist in the site. */
const assertItemReferences = async (items, site) => {
  const productIds = uniqueIds(items.map((i) => i.product));
  if (productIds.length > 0) {
    const found = await Product.countDocuments({ _id: { $in: productIds }, site });
    if (found !== productIds.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Ada produk yang tidak ditemukan');
  }
  const unitIds = uniqueIds(items.map((i) => i.unit));
  if (unitIds.length > 0) {
    const found = await Unit.countDocuments({ _id: { $in: unitIds }, site });
    if (found !== unitIds.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Ada satuan yang tidak ditemukan');
  }
};

/**
 * Multer wrapper for routes that upload attachments (field `attachments`, max 5 files of 5MB).
 * Answers 400 with a readable message instead of a raw multer error.
 */
const uploadAttachments = (req, res, next) => {
  upload.array('attachments', 5)(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(new ApiError(httpStatus.BAD_REQUEST, 'File terlalu besar. Maksimal 5MB per file.'));
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return next(new ApiError(httpStatus.BAD_REQUEST, 'Terlalu banyak file. Maksimal 5 file.'));
    }
    if (err.field) {
      return next(new ApiError(httpStatus.BAD_REQUEST, `Field "${err.field}" tidak dikenali. Gunakan "attachments".`));
    }
    return next(new ApiError(httpStatus.BAD_REQUEST, err.message));
  });
};

/**
 * Save uploaded files as medias of the site and add them to `doc.attachments`.
 * @returns {Promise<Document>} the saved document
 */
const addAttachments = async (doc, files, site) => {
  if (!files || files.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada file yang diunggah');
  const medias = await MediasModule.service.uploadFiles(files, site);
  // eslint-disable-next-line no-param-reassign
  doc.attachments = [...doc.attachments.map((a) => a._id || a), ...medias.map((m) => m._id)];
  return doc.save();
};

/** Search by document number (case insensitive, regex characters escaped). */
const numberSearch = (search, field = 'transactionNumber') => {
  const escaped = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { [field]: { $regex: escaped, $options: 'i' } };
};

/**
 * Refuse a posting date that falls in a locked or closed accounting period. The journal service does not
 * check periods itself (routes use `checkPeriodLock`), so services that post journals call this explicitly.
 * @throws {ApiError} 403
 */
const assertPeriodOpen = async (date, site) => {
  const period = await accountingPeriodService.findActivePeriodForDate(date, site);
  if (period) {
    const label = period.type === 'CLOSE' ? 'Tutup Buku' : 'Lock Period';
    throw new ApiError(httpStatus.FORBIDDEN, `Tanggal transaksi berada dalam periode ${label} (${period.name})`);
  }
};

/** Whether separation of duties is switched on (Settings > General); off by default. */
const getSegregationOfDuties = async (site, options) => {
  const setting = await settingService.getGeneralSetting(site, options);
  return !!(setting && setting.purchaseSegregationOfDuties);
};

/**
 * A submitted document as the frontend needs it: the document plus who still has to approve (`pendingApprovers`)
 * and whether the user can approve or reject it now (`canDecide`).
 */
const withApprovalView = async (doc, actor, site) => ({
  ...doc.toJSON(),
  ...approvalView(doc, actor, { segregation: await getSegregationOfDuties(site) }),
});

/** Decimal places of amounts (Settings > General), 2 when not set. */
const getPrecision = async (site) => {
  const setting = await settingService.getGeneralSetting(site);
  return (setting && setting.decimalPrecision) ?? 2;
};

/**
 * Give each item the `taxRate` (percent) of its tax, ready for `calculatePurchaseTotals`.
 * @throws {ApiError} 400 when a tax is not found in the site
 */
const withTaxRates = async (items, site) => {
  const taxIds = uniqueIds(items.flatMap((i) => (i.taxRules && i.taxRules.length ? [] : [i.tax, ...(i.taxes || [])])));
  const taxes = taxIds.length > 0 ? await Tax.find({ _id: { $in: taxIds }, site }) : [];
  if (taxes.length !== taxIds.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Ada pajak yang tidak ditemukan');
  return applyTaxRates(items, taxes);
};

/**
 * Price the items of a PO or bill: returns the items with `amount` and `taxAmount` and the document totals.
 * @param {Object} data - `{ items, isPriceIncludeTax, discountType, discountValue, withholdingType, withholdingValue }`
 *   where each item has `quantity`, `unitPrice` and `tax` (id)
 */
const priceDocument = async (data, site) => {
  const items = await withTaxRates(data.items, site);
  await assertPostableAccounts(items.flatMap((item) => (item.taxRules || []).map((rule) => rule.account)));
  const precision = await getPrecision(site);
  const { items: priced, ...totals } = calculatePurchaseTotals({ ...data, items }, precision);
  return {
    // `taxRate` was only needed for the calculation
    items: priced.map(({ taxRate, taxRules, ...item }) => item),
    ...totals,
  };
};

/**
 * Account of an account mapping (Settings > Account mapping) of the site.
 * @throws {ApiError} 400 when the mapping has no account yet
 */
const getMappedAccount = async (site, key) => {
  const mapping = await settingService.getAccountMappingByKey(site, key);
  const account = mapping.account && mapping.account._id ? mapping.account._id : mapping.account;
  if (!account) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Pemetaan akun "${mapping.label}" belum diatur (Pengaturan > Pemetaan Akun)`);
  }
  return account;
};

/** The account must belong to the site. @throws {ApiError} 400 */
const assertAccountInSite = async (accountId, site) => {
  if (accountId && !(await Account.exists({ _id: accountId, site }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun tidak ditemukan');
  }
};

module.exports = {
  getSegregationOfDuties,
  withApprovalView,
  assertAccountInSite,
  getMappedAccount,
  priceDocument,
  assertStatus,
  assertComplete,
  getSupplier,
  assertItemReferences,
  uploadAttachments,
  addAttachments,
  numberSearch,
  assertPeriodOpen,
  getPrecision,
  withTaxRates,
};
