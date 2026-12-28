const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { readFile, removeFile } = require('../../utils/multer');
const config = require('../../config/config');
const logger = require('../../config/logger');
const receipts = require('../dataImport/importBatch.service');
const { fingerprint, signPreview, verifyPreview } = require('../dataImport/import.preview');
const { readRows } = require('../productImport/productImport.file');
const { Contact } = require('../contact/contact.model');
const { Product } = require('../product/product.model');
const { Tax } = require('../tax/tax.model');
const { PaymentTerm } = require('../paymentTerm/paymentTerm.model');
const { AccountingPeriod } = require('../accountingPeriod/accountingPeriod.model');
const { AccountDraft } = require('../account/accountDraft.model');
const { Account } = require('../account/account.model');
const { AccountMapping } = require('../setting/setting.model');
const { Sale } = require('./sale.model');
const { JournalTransaction } = require('../journal/journal.model');
const auditLogService = require('../journal/journalAuditLog.service');
const settingService = require('../setting/setting.service');
const saleService = require('./sale.service');
const { createTemplate } = require('./saleImport.template');
const { definition } = require('./saleImport.columns');
const { inspectRows } = require('./saleImport.rules');
const { legacyBalanceWarnings } = require('./saleImport.legacy');

const KIND = 'SALE_INVOICE';
const read = (Model, site, fields, extra = {}) =>
  Model.find({ site, deleted: { $ne: true }, ...extra })
    .setOptions({ autopopulate: false })
    .select(fields)
    .lean();
const loadContext = async (site) => {
  const [customers, products, taxes, terms, existing, legacySales, accounts, arMapping, locked, opening, precision] =
    await Promise.all([
      read(Contact, site, 'displayName addresses mappingAccount', { contactType: { $in: ['Pelanggan', 'Unit'] } }),
      read(Product, site, 'name description sellingInfo', { 'sellingInfo.isSold': true }),
      read(Tax, site, 'name rate taxType dppNumerator dppDenominator isActive', { isActive: { $ne: false } }),
      read(PaymentTerm, site, 'name days isActive', { isActive: true }),
      read(Sale, site, 'transactionNumber'),
      read(Sale, site, 'items finalAmount initialPaidAmount', { isLegacy: true, status: { $ne: 'VOID' } }),
      read(Account, site, 'accountNumber name'),
      AccountMapping.findOne({ site, key: 'accounts_receivable' })
        .setOptions({ autopopulate: false })
        .select('account')
        .lean(),
      read(AccountingPeriod, site, 'startDate endDate type', { isActive: true }),
      AccountDraft.findOne({ site, publishedDate: { $ne: null }, deleted: false })
        .setOptions({ autopopulate: false })
        .select('period accounts')
        .sort({ publishedDate: -1 })
        .lean(),
      settingService.getDecimalPrecision(site),
    ]);
  return {
    customers,
    products,
    taxes,
    terms,
    existing,
    legacySales,
    accounts,
    defaultAr: String(arMapping?.account?._id || arMapping?.account || ''),
    locked,
    opening,
    precision,
  };
};
const tokenContext = (site, actor, bytes, invoices) => ({
  kind: KIND,
  site: String(site),
  actor: String(actor),
  fingerprint: fingerprint(bytes),
  ...(invoices
    ? { rowsDigest: fingerprint(invoices.map(({ number, payload, total }) => ({ number, payload, total }))) }
    : {}),
});
const inspect = async (bytes, filename, site) => {
  const rows = readRows(bytes, filename, definition);
  const context = await loadContext(site);
  const inspected = inspectRows(rows, context);
  // The normal sale service remains the authority for taxes and account mappings.
  await inspected.invoices.reduce(async (previous, invoice) => {
    await previous;
    if (invoice.rows.some((row) => row.errors.length)) return;
    try {
      const calculated = await saleService.calculateSaleTotals(invoice.payload, site);
      if (invoice.payload.status !== 'DRAFT' && !invoice.payload.isLegacy) {
        await saleService.resolveDiscountWithholdingAccounts(calculated, site);
        await saleService.resolveSaleTaxAccounts(
          calculated.items.filter((item) => !(item.taxBreakdown || []).length),
          site
        );
        await saleService.resolveSaleLineTaxAccounts(calculated.items, site);
      }
      // eslint-disable-next-line no-param-reassign
      invoice.total = calculated.finalAmount;
      // eslint-disable-next-line no-param-reassign
      invoice.calculated = calculated;
    } catch (error) {
      invoice.rows[0].errors.push({ field: 'transactionNumber', message: error.message || 'Faktur tidak dapat dibuat.' });
    }
  }, Promise.resolve());
  const newLegacy = inspected.invoices.filter(
    (invoice) => invoice.payload.isLegacy && !invoice.rows.some((row) => row.errors.length)
  );
  const warnings = newLegacy.length ? legacyBalanceWarnings([...context.legacySales, ...newLegacy], context) : [];
  return { ...inspected, precision: context.precision, warnings };
};

/** Current template choices are read on every download. */
const getTemplateBuffer = async (site) => createTemplate(await loadContext(site));

/** Preview every line and sign the exact file and resolved invoice payloads. */
const previewImport = async (file, site, actor) => {
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    await receipts.assertAvailable(KIND, site, fingerprint(bytes));
    const { rows, invoices, precision, warnings } = await inspect(bytes, file.originalname, site);
    const invalidRows = rows.filter((row) => row.errors.length).length;
    const totals = new Map(invoices.map((invoice) => [invoice.number.toLocaleLowerCase('id'), invoice.total]));
    return {
      kind: KIND,
      precision,
      totalRows: rows.length,
      validRows: rows.length - invalidRows,
      invalidRows,
      totalInvoices: invoices.length,
      canImport: invalidRows === 0,
      columns: [
        ...definition.columns.map(({ key, title }) => ({ key, title })),
        { key: 'invoiceTotal', title: 'Total Faktur' },
      ],
      rows: rows.map(({ rowNumber, values, errors }) => ({
        rowNumber,
        values: {
          ...values,
          invoiceTotal: totals.get(String(values.transactionNumber).trim().toLocaleLowerCase('id')) ?? '',
        },
        errors,
      })),
      invoices: invoices.map(({ number, total, rows: lines }) => ({
        transactionNumber: number,
        total,
        lineCount: lines.length,
      })),
      warnings,
      previewToken: invalidRows ? null : signPreview(tokenContext(site, actor, bytes, invoices), config.jwt.secret),
    };
  } finally {
    if (file?.path) removeFile(file.path);
  }
};

/** Revalidate references, then save all invoices and journals in one MongoDB transaction. */
const commitImport = async (file, site, actor, previewToken) => {
  let session;
  const created = [];
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    verifyPreview(previewToken, tokenContext(site, actor, bytes), config.jwt.secret);
    await receipts.ensureIndexes();
    await Sale.collection.createIndex(
      { site: 1, importKey: 1 },
      { unique: true, partialFilterExpression: { deleted: false, importKey: { $type: 'string' } } }
    );
    await receipts.assertAvailable(KIND, site, fingerprint(bytes));
    const { rows, invoices } = await inspect(bytes, file.originalname, site);
    const errors = rows.flatMap((row) => row.errors.map((error) => ({ row: row.rowNumber, ...error })));
    if (errors.length)
      throw new ApiError(400, 'Data berubah atau masih salah. Jalankan pratinjau lagi.', { details: errors });
    verifyPreview(previewToken, tokenContext(site, actor, bytes, invoices), config.jwt.secret);
    session = await mongoose.startSession();
    session.startTransaction();
    await receipts.assertAvailable(KIND, site, fingerprint(bytes), session);
    await receipts.claim(
      {
        kind: KIND,
        site,
        fingerprint: fingerprint(bytes),
        performedBy: actor,
        imported: invoices.length,
        importedLines: rows.length,
      },
      session
    );
    await invoices.reduce(async (previous, invoice) => {
      await previous;
      created.push(await saleService.createSale({ ...invoice.payload, site }, actor, session));
    }, Promise.resolve());
    await session.commitTransaction();
    try {
      const journalIds = created.flatMap((sale) => sale.items.map((item) => item.journalTransaction).filter(Boolean));
      const journals = await JournalTransaction.find({ _id: { $in: journalIds }, site })
        .setOptions({ autopopulate: false })
        .select('transactionNumber transactionDate')
        .lean();
      await Promise.all(
        journals.map((journal) =>
          auditLogService.writeAuditLog({
            action: 'IMPORT',
            journal: journal._id,
            site,
            performedBy: actor,
            snapshot: { transactionNumber: journal.transactionNumber, transactionDate: journal.transactionDate },
          })
        )
      );
    } catch (auditError) {
      logger.error('Failed to publish imported invoice journal audit logs', { site, error: auditError.message });
    }
    logger.info('Sales invoices imported', { site, performedBy: actor, count: invoices.length });
    return { imported: invoices.length, importedLines: rows.length, failed: 0 };
  } catch (error) {
    if (session?.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    if (session) await session.endSession();
    if (file?.path) removeFile(file.path);
  }
};

module.exports = { getTemplateBuffer, previewImport, commitImport };
