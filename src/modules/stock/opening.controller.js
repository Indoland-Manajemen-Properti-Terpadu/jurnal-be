/* eslint-disable no-await-in-loop, no-restricted-syntax */
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const ApiError = require('../../utils/ApiError');
const config = require('../../config/config');
const { readFile, removeFile } = require('../../utils/multer');
const { fingerprint, signPreview, verifyPreview } = require('../dataImport/import.preview');
const { runInTransaction } = require('./stock.service');
const service = require('./opening.service');
const file = require('./opening.file');

const handle = (fn) =>
  catchAsync(async (req, res) => {
    try {
      const result = await fn(req, req.site.id, req.user.id);
      return ApiResponse.success(res, 200, 'Stok awal', result);
    } catch (error) {
      if (error.code === 11000) throw new ApiError(409, 'Stok awal sudah diajukan. Periksa nomor dan produk di gudang.');
      throw error;
    } finally {
      if (req.file?.path) removeFile(req.file.path);
    }
  });
module.exports.list = handle((req, site) => service.list(site));
module.exports.submit = handle((req, site, user) => service.submit(req.body, site, user));
module.exports.action = (action) =>
  handle((req, site, user) =>
    service.decide(action, req.params.id, typeof req.body?.reason === 'string' ? req.body.reason.trim() : '', site, user)
  );
module.exports.options = handle(async (req, site) => {
  const { warehouses, products } = await service.catalog(site);
  return {
    warehouses: warehouses.map((w) => ({ value: String(w._id), label: `${w.code} · ${w.name}` })),
    products: products.map((p) => ({
      value: String(p._id),
      label: [p.name, p.sku, p.unit?.name].filter(Boolean).join(' · '),
      warning: p.warning,
    })),
  };
});
module.exports.template = catchAsync(async (req, res) => {
  const buffer = await file.template(await service.catalog(req.site.id));
  res.attachment('template-impor-stok-awal.xlsx').send(Buffer.from(buffer));
});
const context = (site, user, bytes, groups) => ({
  kind: 'openingStock',
  site: String(site),
  actor: String(user),
  fingerprint: fingerprint(bytes),
  rowsDigest: fingerprint(groups.map(({ warehouse, date, lines }) => ({ warehouse, date, lines }))),
});
const bytesOf = (req) => {
  if (!req.file?.path) throw new ApiError(400, 'Pilih file stok awal.');
  return readFile(req.file.path);
};
module.exports.preview = handle(async (req, site, user) => {
  const bytes = bytesOf(req);
  const refs = await service.catalog(site);
  const { rows, groups } = file.parse(bytes, req.file.originalname, refs);
  const warnings = new Set();
  for (const group of groups.filter((g) => g.rows.every((r) => !r.errors.length))) {
    try {
      await service.validate(group, site, refs);
      group.lines.forEach((line) => {
        const p = refs.byProduct.get(line.product);
        if (p.warning) warnings.add(p.account.accountNumber);
      });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      group.rows.forEach((row) => row.errors.push({ field: 'product', message: error.message }));
    }
  }
  const invalidRows = rows.filter((r) => r.errors.length).length;
  const canImport = invalidRows === 0 && groups.length > 0;
  return {
    kind: 'openingStock',
    precision: refs.precision,
    totalRows: rows.length,
    validRows: rows.length - invalidRows,
    invalidRows,
    canImport,
    columns: file.columns,
    rows,
    warnings: [...warnings].map((account) => ({ account, message: 'Akun persediaan sudah diisi di Saldo Awal.' })),
    previewToken: canImport ? signPreview(context(site, user, bytes, groups), config.jwt.secret) : null,
  };
});
module.exports.commit = handle(async (req, site, user) => {
  const bytes = bytesOf(req);
  return runInTransaction(async (session) => {
    const refs = await service.catalog(site, session);
    const { rows, groups } = file.parse(bytes, req.file.originalname, refs);
    if (!groups.length || rows.some((row) => row.errors.length)) throw new ApiError(400, 'Periksa kembali semua baris.');
    verifyPreview(req.body.previewToken, context(site, user, bytes, groups), config.jwt.secret);
    return service.create(groups, site, user, session, refs);
  });
});
