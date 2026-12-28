/* eslint-disable no-restricted-syntax, no-await-in-loop */
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const config = require('../../config/config');
const { readFile, removeFile } = require('../../utils/multer');
const { Product } = require('../product/product.model');
const { Unit } = require('../unit/unit.model');
const { Warehouse } = require('../warehouse/warehouse.model');
const { PurchaseRequest } = require('./purchaseRequest.model');
const { PurchaseSequence } = require('../purchase/purchaseNumber');
const requestService = require('./purchaseRequest.service');
const receipts = require('../dataImport/importBatch.service');
const { fingerprint, signPreview, verifyPreview } = require('../dataImport/import.preview');
const { readRows } = require('../productImport/productImport.file');
const { DEFINITION } = require('./purchaseRequest.import.columns');
const { inspectRows } = require('./purchaseRequest.import.rules');
const { createTemplateWorkbook } = require('./purchaseRequest.import.template');

const KIND = 'PURCHASE_REQUEST';

const readRowsOf = (file, bytes) => {
  if (!/\.(xlsx|csv)$/i.test(file.originalname)) throw new ApiError(400, 'Gunakan Excel (.xlsx) atau CSV UTF-8 (.csv).');
  return readRows(bytes, file.originalname, DEFINITION);
};

/** Load only references of the authenticated site; avoid parallel operations inside a Mongo transaction. */
const loadContext = async (site, session = null, includeExisting = true) => {
  const read = (Model, filter, fields) =>
    Model.find({ site, deleted: { $ne: true }, ...filter })
      .setOptions({ autopopulate: false })
      .select(fields)
      .session(session)
      .sort({ name: 1 })
      .lean();
  const products = await read(Product, {}, 'name sku productType unit buyingInfo.unit');
  const units = await read(Unit, {}, 'name');
  const warehouses = await read(Warehouse, { isActive: true }, 'code name isDefault');
  const existing = includeExisting
    ? await read(
        PurchaseRequest,
        { status: { $ne: 'CANCELLED' } },
        'purpose transactionDate requiredDate deliveryWarehouse memo iom items status'
      )
    : [];
  return { products, units, warehouses, existing };
};

const tokenContext = (site, actor, bytes, groups) => ({
  kind: KIND,
  site: String(site),
  actor: String(actor.id || actor._id),
  fingerprint: fingerprint(bytes),
  ...(groups ? { rowsDigest: fingerprint(groups) } : {}),
});

/** Download a fresh Indonesian template without creating any site data. */
const getTemplateBuffer = async (site) => createTemplateWorkbook(await loadContext(site, null, false)).xlsx.writeBuffer();

/** Inspect the upload without writes, preserving the row numbers and every validation error. */
const previewImport = async (file, site, actor) => {
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    await receipts.assertAvailable(KIND, site, fingerprint(bytes));
    const { rows, groups } = inspectRows(readRowsOf(file, bytes), await loadContext(site));
    const invalidRows = rows.filter((row) => row.errors.length).length;
    const canImport = invalidRows === 0;
    return {
      kind: KIND,
      totalRows: rows.length,
      validRows: rows.length - invalidRows,
      invalidRows,
      totalRequests: groups.length,
      canImport,
      columns: DEFINITION.columns.map(({ key, title }) => ({ key, title })),
      rows,
      previewToken: canImport ? signPreview(tokenContext(site, actor, bytes, groups), config.jwt.secret) : null,
    };
  } finally {
    if (file?.path) removeFile(file.path);
  }
};

/** Revalidate and create all drafts, numbers, activity and the import receipt in a single retryable transaction. */
const commitImport = async (file, site, actor, previewToken) => {
  let session;
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    verifyPreview(previewToken, tokenContext(site, actor, bytes), config.jwt.secret);
    const source = readRowsOf(file, bytes);
    await receipts.ensureIndexes();
    const lockId = `${site}:purchaseRequestImport`;
    try {
      // Initialize outside the transaction so concurrent first imports share an existing lock document.
      await PurchaseSequence.updateOne({ _id: lockId }, { $setOnInsert: { seq: 0 } }, { upsert: true });
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    session = await mongoose.startSession();
    let result;
    await session.withTransaction(async () => {
      // Serialize imports per site, including different files containing identical requests.
      await PurchaseSequence.findOneAndUpdate({ _id: lockId }, { $inc: { seq: 1 } }, { new: true, session });
      await receipts.assertAvailable(KIND, site, fingerprint(bytes), session);
      const { rows, groups } = inspectRows(source, await loadContext(site, session));
      const details = rows.flatMap((row) => row.errors.map((error) => ({ row: row.rowNumber, ...error })));
      if (details.length)
        throw new ApiError(400, 'Data berubah atau masih memiliki kesalahan. Jalankan pratinjau kembali.', { details });
      verifyPreview(previewToken, tokenContext(site, actor, bytes, groups), config.jwt.secret);
      await receipts.claim(
        {
          kind: KIND,
          site,
          fingerprint: fingerprint(bytes),
          performedBy: actor.id || actor._id,
          imported: groups.length,
          importedLines: rows.length,
        },
        session
      );
      const requests = [];
      for (const payload of groups) {
        const doc = await requestService.createPurchaseRequest(payload, site, actor, { session });
        requests.push({ id: doc.id, transactionNumber: doc.transactionNumber, status: doc.status });
      }
      result = { imported: requests.length, importedLines: rows.length, failed: 0, requests };
    });
    logger.info('Permintaan pembelian diimpor sebagai draf', {
      site,
      performedBy: actor.id || actor._id,
      imported: result.imported,
    });
    return result;
  } finally {
    if (session) await session.endSession();
    if (file?.path) removeFile(file.path);
  }
};

module.exports = { getTemplateBuffer, previewImport, commitImport };
