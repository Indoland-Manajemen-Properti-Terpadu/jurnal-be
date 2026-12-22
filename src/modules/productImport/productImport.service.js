const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { readFile, removeFile } = require('../../utils/multer');
const logger = require('../../config/logger');
const config = require('../../config/config');
const { DEFAULT_PRECISION } = require('../../utils/money');
const { Product } = require('../product/product.model');
const { ProductCategory } = require('../productCategory/productCategory.model');
const { Unit } = require('../unit/unit.model');
const { Tax } = require('../tax/tax.model');
const { Account } = require('../account/account.model');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const productService = require('../product/product.service');
const categoryService = require('../productCategory/productCategory.service');
const unitService = require('../unit/unit.service');
const settingService = require('../setting/setting.service');
const receipts = require('../dataImport/importBatch.service');
const { fingerprint, signPreview, verifyPreview } = require('../dataImport/import.preview');
const { DEFINITIONS } = require('./productImport.columns');
const { readRows } = require('./productImport.file');
const { inspectRows } = require('./productImport.rules');
const { createTemplateWorkbook } = require('./productImport.template');

const MODELS = { PRODUCT: Product, PRODUCT_CATEGORY: ProductCategory, UNIT: Unit };
const definitionOf = (kind) => {
  if (!DEFINITIONS[kind]) throw new ApiError(400, 'Jenis import tidak valid.');
  return DEFINITIONS[kind];
};

/** Load references once per request; transaction reads run sequentially on the same session. */
const loadContext = async (kind, site, session = null) => {
  const read = (Model, fields) =>
    Model.find({ site, deleted: { $ne: true } })
      .setOptions({ autopopulate: false })
      .select(fields)
      .session(session)
      .sort({ name: 1 })
      .lean();
  const tasks = [() => read(MODELS[kind], 'name sku')];
  if (kind === 'PRODUCT') {
    tasks.push(
      () => read(ProductCategory, 'name isActive'),
      () => read(Unit, 'name'),
      () => read(Tax, 'name isActive'),
      () =>
        Account.find({ site, deleted: { $ne: true } })
          .setOptions({ autopopulate: false })
          .select('accountNumber name category isArchived level subAccount')
          .populate({ path: 'category', select: 'categoryID name', options: { autopopulate: false } })
          .session(session)
          .sort({ accountNumber: 1 })
          .lean()
    );
  }
  const results = [];
  if (session) {
    // eslint-disable-next-line no-restricted-syntax
    for (const task of tasks) {
      // eslint-disable-next-line no-await-in-loop
      results.push(await task());
    }
  } else results.push(...(await Promise.all(tasks.map((task) => task()))));
  const [existing, categories = [], units = [], taxes = [], accounts = []] = results;
  return { existing, categories, units, taxes, accounts };
};

const inspect = async (kind, rows, site, precision, session = null) => {
  const context = await loadContext(kind, site, session);
  const inspected = inspectRows(kind, DEFINITIONS[kind], rows, context, precision);
  if (kind === 'PRODUCT' && inspected.every((row) => !row.errors.length)) {
    const ids = inspected
      .flatMap(({ payload }) => [
        payload.buyingInfo.purchaseAccount,
        payload.buyingInfo.accountPayable,
        payload.sellingInfo.salesAccount,
        payload.sellingInfo.accountReceivable,
        payload.inventoryInfo.inventoryAccount,
      ])
      .filter(Boolean);
    await assertPostableAccounts(ids, { session, force: true });
  }
  return inspected;
};

const tokenContext = (kind, site, actor, bytes, records) => ({
  kind,
  site: String(site),
  actor: String(actor),
  fingerprint: fingerprint(bytes),
  ...(records ? { rowsDigest: fingerprint(records.map(({ rowNumber, payload }) => ({ rowNumber, payload }))) } : {}),
});

/** Download the styled template with reference choices and site-specific money display precision. */
const getTemplateBuffer = async (kind, site) => {
  const definition = definitionOf(kind);
  const [context, precision] = await Promise.all([loadContext(kind, site), settingService.getDecimalPrecision(site)]);
  return createTemplateWorkbook(definition, context, precision).xlsx.writeBuffer();
};

/** Preview all rows without saving; approval is scoped to the original file, actor, site and resolved data. */
const previewImport = async (kind, file, site, actor) => {
  const definition = definitionOf(kind);
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    await receipts.assertAvailable(kind, site, fingerprint(bytes));
    const rows = readRows(bytes, file.originalname, definition);
    const precision = await settingService.getDecimalPrecision(site);
    const inspected = await inspect(kind, rows, site, precision);
    const invalidRows = inspected.filter((row) => row.errors.length).length;
    const canImport = !invalidRows;
    return {
      kind,
      precision,
      totalRows: inspected.length,
      validRows: inspected.length - invalidRows,
      invalidRows,
      canImport,
      columns: definition.columns.map(({ key, title, type }) => ({ key, title, type })),
      rows: inspected.map(({ payload, ...row }) => row),
      previewToken: canImport ? signPreview(tokenContext(kind, site, actor, bytes, inspected), config.jwt.secret) : null,
    };
  } finally {
    if (file?.path) removeFile(file.path);
  }
};

/** Revalidate the original upload and save the entire batch through normal create services in one transaction. */
const commitImport = async (kind, file, site, actor, previewToken) => {
  const definition = definitionOf(kind);
  let session;
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    verifyPreview(previewToken, tokenContext(kind, site, actor, bytes), config.jwt.secret);
    const rows = readRows(bytes, file.originalname, definition);
    await receipts.ensureIndexes();
    session = await mongoose.startSession();
    session.startTransaction();
    await receipts.assertAvailable(kind, site, fingerprint(bytes), session);
    const inspected = await inspect(kind, rows, site, DEFAULT_PRECISION, session);
    const details = inspected.flatMap((row) => row.errors.map((error) => ({ row: row.rowNumber, ...error })));
    if (details.length)
      throw new ApiError(400, 'Data berubah atau masih memiliki kesalahan. Jalankan pratinjau kembali.', { details });
    verifyPreview(previewToken, tokenContext(kind, site, actor, bytes, inspected), config.jwt.secret);
    await receipts.claim(
      {
        kind,
        site,
        fingerprint: fingerprint(bytes),
        performedBy: actor,
        imported: inspected.length,
        importedLines: inspected.length,
      },
      session
    );
    const create = {
      PRODUCT: productService.createProduct,
      PRODUCT_CATEGORY: categoryService.createProductCategory,
      UNIT: unitService.createUnit,
    }[kind];
    // eslint-disable-next-line no-restricted-syntax
    for (const row of inspected) {
      // eslint-disable-next-line no-await-in-loop
      await create({ ...row.payload, site }, session);
    }
    await session.commitTransaction();
    logger.info('Product master data imported', { kind, site, performedBy: actor, total: inspected.length });
    return { imported: inspected.length, importedLines: inspected.length, failed: 0 };
  } catch (error) {
    if (session) await session.abortTransaction();
    throw error;
  } finally {
    if (session) await session.endSession();
    if (file?.path) removeFile(file.path);
  }
};

module.exports = { getTemplateBuffer, previewImport, commitImport };
