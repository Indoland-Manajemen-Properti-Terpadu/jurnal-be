const mongoose = require('mongoose');
const config = require('../../config/config');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { readFile, removeFile } = require('../../utils/multer');
const { Contact } = require('../contact/contact.model');
const { Account } = require('../account/account.model');
const { Tax } = require('../tax/tax.model');
const { Tag } = require('../tag/tag.model');
const { PurchaseBill } = require('./purchaseBill.model');
const { BILL_TYPE, BILL_STATUS, EXPENSE_STAGE } = require('./purchaseBill.constant');
const settingService = require('../setting/setting.service');
const expenseService = require('./purchaseBill.expense.service');
const { createExpenseDraft } = require('./purchaseBill.validations');
const receipts = require('../dataImport/importBatch.service');
const lock = require('../settingsImport/settingsImport.lock');
const { fingerprint, signPreview, verifyPreview } = require('../dataImport/import.preview');
const { readRows } = require('../productImport/productImport.file');
const { createTemplateWorkbook } = require('../productImport/productImport.template');
const { definitionOf, inspectRows } = require('./purchaseBill.expenseImport.rules');

const KIND = 'EXPENSE';
/** Read site-owned references once; transaction queries run sequentially. */
const loadContext = async (site, session = null, includeExisting = true) => {
  const read = (Model, fields, extra = {}) =>
    Model.find({ site, deleted: { $ne: true }, ...extra })
      .setOptions({ autopopulate: false })
      .select(fields)
      .session(session)
      .lean();
  const tasks = {
    contacts: () => read(Contact, 'displayName contactNumber'),
    accounts: () => read(Account, 'accountNumber name isArchived level subAccount isBankAndCash'),
    taxes: () => read(Tax, 'name rate taxType dppNumerator dppDenominator isActive'),
    tags: () => read(Tag, 'name'),
    existing: () =>
      includeExisting
        ? read(PurchaseBill, 'vendor vendorInvoiceNumber transactionDate items transactionNumber', {
            type: BILL_TYPE.EXPENSE,
            status: { $ne: BILL_STATUS.VOID },
            expenseStage: { $nin: [EXPENSE_STAGE.REJECTED, EXPENSE_STAGE.CANCELLED] },
          })
        : [],
  };
  const context = {};
  // eslint-disable-next-line no-restricted-syntax
  for (const [key, task] of Object.entries(tasks)) {
    // eslint-disable-next-line no-await-in-loop
    context[key] = await task();
  }
  return context;
};
const tokenContext = (site, actor, bytes, result) => ({
  kind: KIND,
  site: String(site),
  actor: String(actor.id),
  fingerprint: fingerprint(bytes),
  ...(result ? { digest: fingerprint(result.documents.map(({ payload, totals }) => ({ payload, totals }))) } : {}),
});

const inspect = async (bytes, filename, site, actor, precision, session = null) => {
  const rows = readRows(bytes, filename, definitionOf());
  const result = inspectRows(rows, await loadContext(site, session), precision);
  // Resolve accounting mappings using the exact guards and prices used by the form. Nothing is saved here.
  // eslint-disable-next-line no-restricted-syntax
  for (const document of result.documents) {
    try {
      const checked = createExpenseDraft.body.validate(document.payload, { abortEarly: false });
      if (checked.error) throw new ApiError(400, checked.error.message);
      // eslint-disable-next-line no-await-in-loop
      document.doc = await expenseService.prepareImportedExpense(checked.value, site, actor, session, precision);
      if (document.doc.finalAmount < 0) throw new ApiError(400, 'Potongan pajak melebihi tagihan.');
    } catch (error) {
      if (!error.statusCode || error.statusCode >= 500) throw error;
      const affected = new Set(document.rowNumbers);
      result.rows
        .filter((row) => affected.has(row.rowNumber))
        .forEach((row) => row.errors.push({ field: 'bill', message: error.message }));
    }
  }
  return result;
};

/** Build a styled workbook using current recipient, leaf-account, bank and tax choices. */
const getTemplateBuffer = async (site) => {
  const context = await loadContext(site, null, false);
  const precision = await settingService.getDecimalPrecision(site);
  const workbook = createTemplateWorkbook(definitionOf(context), {}, precision);
  // Excel still offers the labelled dropdown, while accepting a typed account code after confirmation.
  const accountValidation = workbook.getWorksheet('Template Biaya').dataValidations.model['J6:J5005'];
  accountValidation.errorStyle = 'warning';
  accountValidation.error = 'Nomor akun saja juga diterima. Nomor dan kelayakan akun diperiksa ulang saat impor.';
  return workbook.xlsx.writeBuffer();
};

/** Preview every source row and issue a file/site/user-scoped token only when all rows are valid. */
const previewImport = async (file, site, actor) => {
  try {
    const bytes = readFile(file.path);
    await receipts.assertAvailable(KIND, site, fingerprint(bytes));
    const precision = await settingService.getDecimalPrecision(site);
    const result = await inspect(bytes, file.originalname, site, actor, precision);
    const invalidRows = result.rows.filter((row) => row.errors.length).length;
    return {
      kind: KIND,
      precision,
      totalRows: result.rows.length,
      validRows: result.rows.length - invalidRows,
      invalidRows,
      totalDocuments: result.documents.length,
      canImport: invalidRows === 0,
      columns: [
        ...definitionOf().columns.map(({ key, title, type }) => ({ key, title, type })),
        { key: 'total', title: 'Jumlah Tagihan', type: 'money' },
        { key: 'net', title: 'Dibayar ke Penerima', type: 'money' },
      ],
      rows: result.rows,
      previewToken: invalidRows ? null : signPreview(tokenContext(site, actor, bytes, result), config.jwt.secret),
    };
  } finally {
    if (file?.path) removeFile(file.path);
  }
};

/** Revalidate and save all drafts and the duplicate-file receipt atomically, without journals or approval. */
const commitImport = async (file, site, actor, previewToken) => {
  let session;
  try {
    const bytes = readFile(file.path);
    verifyPreview(previewToken, tokenContext(site, actor, bytes), config.jwt.secret);
    await receipts.ensureIndexes();
    const precision = await settingService.getDecimalPrecision(site);
    session = await mongoose.startSession();
    session.startTransaction();
    await lock.acquire(KIND, site, session);
    await receipts.assertAvailable(KIND, site, fingerprint(bytes), session);
    const result = await inspect(bytes, file.originalname, site, actor, precision, session);
    const details = result.rows.flatMap((row) => row.errors.map((error) => ({ row: row.rowNumber, ...error })));
    if (details.length)
      throw new ApiError(400, 'Data berubah atau masih memiliki kesalahan. Jalankan pratinjau kembali.', { details });
    verifyPreview(previewToken, tokenContext(site, actor, bytes, result), config.jwt.secret);
    await receipts.claim(
      {
        kind: KIND,
        site,
        fingerprint: fingerprint(bytes),
        performedBy: actor.id,
        imported: result.documents.length,
        importedLines: result.rows.length,
      },
      session
    );
    const ids = [];
    // eslint-disable-next-line no-restricted-syntax
    for (const document of result.documents) {
      // eslint-disable-next-line no-await-in-loop
      const doc = await expenseService.saveImportedExpense(document.doc, site, session);
      ids.push(String(doc._id));
    }
    await session.commitTransaction();
    logger.info('Impor draf biaya berhasil', {
      site,
      by: actor.id,
      imported: ids.length,
      importedLines: result.rows.length,
    });
    return {
      imported: ids.length,
      importedLines: result.rows.length,
      failed: 0,
      expenseIds: ids,
      expenseStage: EXPENSE_STAGE.DRAFT,
    };
  } catch (error) {
    if (session) await session.abortTransaction();
    throw error;
  } finally {
    if (session) await session.endSession();
    if (file?.path) removeFile(file.path);
  }
};

module.exports = { getTemplateBuffer, previewImport, commitImport };
