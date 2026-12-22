const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { readFile, removeFile } = require('../../utils/multer');
const logger = require('../../config/logger');
const config = require('../../config/config');
const { PaymentTerm } = require('../paymentTerm/paymentTerm.model');
const { PaymentMethod } = require('../paymentMethod/paymentMethod.model');
const { Tax } = require('../tax/tax.model');
const { NumberFormat } = require('../setting/setting.model');
const { Account } = require('../account/account.model');
const termService = require('../paymentTerm/paymentTerm.service');
const methodService = require('../paymentMethod/paymentMethod.service');
const taxService = require('../tax/tax.service');
const settingService = require('../setting/setting.service');
const receipts = require('../dataImport/importBatch.service');
const { fingerprint, signPreview, verifyPreview } = require('../dataImport/import.preview');
const { readRows } = require('../productImport/productImport.file');
const { specOf, definitionOf, inspectRows } = require('./settingsImport.rules');
const { createWorkbook } = require('./settingsImport.template');
const importLock = require('./settingsImport.lock');

const MODELS = { PAYMENT_TERM: PaymentTerm, PAYMENT_METHOD: PaymentMethod, TAX: Tax, NUMBER_FORMAT: NumberFormat };
const creators = {
  PAYMENT_TERM: (payload, actor, session) => termService.createPaymentTerm(payload, actor, session),
  PAYMENT_METHOD: (payload, actor, session) => methodService.createPaymentMethod(payload, session),
  TAX: (payload, actor, session) => taxService.createTax(payload, session),
  NUMBER_FORMAT: (payload, actor, session) => settingService.createNumberFormat(payload, session),
};

/** Fetch live references once; sequential reads when sharing a MongoDB transaction. */
const loadContext = async (kind, site, session = null) => {
  if (!MODELS[kind]) throw new ApiError(400, 'Jenis impor tidak dikenal.');
  const existing = await MODELS[kind]
    .find({ site, deleted: { $ne: true } })
    .setOptions({ autopopulate: false })
    .select('name type prefix suffix')
    .session(session)
    .lean();
  let accounts = [];
  if (['PAYMENT_METHOD', 'TAX'].includes(kind))
    accounts = await Account.find({ site, deleted: { $ne: true } })
      .setOptions({ autopopulate: false })
      .select('accountNumber name category isArchived level subAccount')
      .populate({ path: 'category', select: 'categoryID', options: { autopopulate: false } })
      .session(session)
      .sort({ accountNumber: 1 })
      .lean();
  return { existing, accounts };
};
const approval = (kind, site, actor, bytes, rows) => ({
  kind,
  site: String(site),
  actor: String(actor),
  fingerprint: fingerprint(bytes),
  ...(rows ? { rowsDigest: fingerprint(rows.map(({ rowNumber, payload }) => ({ rowNumber, payload }))) } : {}),
});
const parse = (bytes, filename, spec) => readRows(bytes, filename, definitionOf(spec));

/** Download the prototype template populated with the active site's current eligible accounts. */
const getTemplate = async (kind, site) => {
  const context = await loadContext(kind, site);
  const spec = specOf(kind, context);
  const precision = await settingService.getDecimalPrecision(site);
  return { filename: spec.file, buffer: await createWorkbook(spec.template(), precision).xlsx.writeBuffer() };
};

/** Validate all rows without changing application data. */
const previewImport = async (kind, file, site, actor) => {
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    await receipts.assertAvailable(kind, site, fingerprint(bytes));
    const context = await loadContext(kind, site);
    const spec = specOf(kind, context);
    const rows = inspectRows(kind, parse(bytes, file.originalname, spec), context);
    const invalidRows = rows.filter((row) => row.errors.length).length;
    return {
      kind,
      precision: await settingService.getDecimalPrecision(site),
      totalRows: rows.length,
      validRows: rows.length - invalidRows,
      invalidRows,
      canImport: !invalidRows,
      columns: spec.fields.map((field) => ({
        key: field.key,
        title: `${field.label}${field.hint ? ` (${field.hint})` : ''}`,
        type: field.money ? 'money' : 'text',
      })),
      rows: rows.map(({ payload, ...row }) => row),
      previewToken: invalidRows ? null : signPreview(approval(kind, site, actor, bytes, rows), config.jwt.secret),
    };
  } finally {
    if (file?.path) removeFile(file.path);
  }
};

/** Revalidate and create the approved rows in one transaction through the normal form services. */
const commitImport = async (kind, file, site, actor, token) => {
  let session;
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    verifyPreview(token, approval(kind, site, actor, bytes), config.jwt.secret);
    await receipts.ensureIndexes();
    session = await mongoose.startSession();
    session.startTransaction();
    await importLock.acquire(kind, site, session);
    await receipts.assertAvailable(kind, site, fingerprint(bytes), session);
    const context = await loadContext(kind, site, session);
    const rows = inspectRows(kind, parse(bytes, file.originalname, specOf(kind, context)), context);
    const details = rows.flatMap((row) => row.errors.map((error) => ({ row: row.rowNumber, ...error })));
    if (details.length)
      throw new ApiError(400, 'Data berubah atau memiliki kesalahan. Jalankan pratinjau kembali.', { details });
    verifyPreview(token, approval(kind, site, actor, bytes, rows), config.jwt.secret);
    await receipts.claim(
      { kind, site, fingerprint: fingerprint(bytes), performedBy: actor, imported: rows.length, importedLines: rows.length },
      session
    );
    // eslint-disable-next-line no-restricted-syntax
    for (const row of rows) {
      // eslint-disable-next-line no-await-in-loop
      await creators[kind]({ ...row.payload, site }, actor, session);
    }
    await session.commitTransaction();
    logger.info('Settings imported', { kind, site, performedBy: actor, total: rows.length });
    return { imported: rows.length, importedLines: rows.length, failed: 0 };
  } catch (error) {
    if (session) await session.abortTransaction();
    if ([11000, 112].includes(error.code))
      throw new ApiError(409, 'Data sedang berubah atau sudah dipakai. Jalankan pratinjau kembali.');
    throw error;
  } finally {
    if (session) await session.endSession();
    if (file?.path) removeFile(file.path);
  }
};

module.exports = { getTemplate, previewImport, commitImport };
