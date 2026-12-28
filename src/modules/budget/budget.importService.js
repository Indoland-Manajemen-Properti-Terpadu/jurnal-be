const ApiError = require('../../utils/ApiError');
const config = require('../../config/config');
const { readFile, removeFile } = require('../../utils/multer');
const { isUnrestricted } = require('../../utils/permissionRights');
const { Account } = require('../account/account.model');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const settingService = require('../setting/setting.service');
const { fingerprint, signPreview, verifyPreview } = require('../dataImport/import.preview');
const { readRows } = require('../productImport/productImport.file');
const { Budget } = require('./budget.model');
const { normalizeBudget } = require('./budget.view');
const { fromUnits } = require('./budget.calc');
const { validateLines } = require('./budget.service');
const { inspectBudgetRows } = require('./budget.importRules');
const { BUDGET_IMPORT, createBudgetTemplate } = require('./budget.importTemplate');

const loadAccounts = (site) =>
  Account.find({ site, deleted: false })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID isDebit', options: { autopopulate: false } })
    .select('accountNumber name category level subAccount isArchived isContra')
    .lean();

const editorContext = async (site, actor, year, revision) => {
  const stored = await Budget.findOne({ site, year, deleted: false }).setOptions({ autopopulate: false }).lean();
  if (!stored) {
    if (revision) throw new ApiError(409, 'Anggaran berubah. Muat ulang halaman.');
    return null;
  }
  const doc = normalizeBudget(stored);
  if (revision !== undefined && doc.revision !== revision)
    throw new ApiError(409, 'Anggaran sudah direvisi. Muat ulang halaman.');
  if (doc.status === 'PENDING_APPROVAL') throw new ApiError(400, 'Anggaran sedang menunggu persetujuan.');
  if (!isUnrestricted(actor) && String(doc.createdBy) !== String(actor.id || actor._id))
    throw new ApiError(403, 'Hanya pengaju yang dapat mengubah anggaran.');
  return doc;
};
const tokenContext = (site, actor, year, revision, bytes, lines) => ({
  kind: 'BUDGET_INPUT',
  site: String(site),
  actor: String(actor.id || actor._id),
  year: Number(year),
  revision,
  fingerprint: fingerprint(bytes),
  ...(lines ? { rowsDigest: fingerprint(lines) } : {}),
});

/** Download an editor snapshot or the stored draft; neither path writes any budget data. */
const getTemplateBuffer = async (site, actor, year, input) => {
  const doc = await editorContext(site, actor, year, input?.revision);
  const precision = await settingService.getDecimalPrecision(site);
  const lines =
    input?.lines ||
    (doc?.lines || []).map((line) => ({
      account: String(line.account),
      month: line.month,
      amount: fromUnits(line.amountUnits),
    }));
  await validateLines(site, lines, precision);
  const accounts = await loadAccounts(site);
  return createBudgetTemplate(accounts, lines, year, precision).xlsx.writeBuffer();
};

const inspect = async (bytes, filename, site, precision) => {
  const accounts = await loadAccounts(site);
  const result = inspectBudgetRows(readRows(bytes, filename, BUDGET_IMPORT), accounts, precision);
  if (result.lines.length)
    await assertPostableAccounts([...new Set(result.lines.map((line) => line.account))], { force: true });
  return result;
};

/** Validate all file rows and sign their exact account mapping, scoped to the user, site, year and revision. */
const previewImport = async (file, site, actor, year, revision) => {
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    await editorContext(site, actor, year, revision);
    const bytes = readFile(file.path);
    const precision = await settingService.getDecimalPrecision(site);
    const result = await inspect(bytes, file.originalname, site, precision);
    const invalidRows = result.rows.filter((row) => row.errors.length).length;
    const canApply = invalidRows === 0;
    return {
      kind: 'BUDGET',
      precision,
      year: Number(year),
      revision,
      totalRows: result.rows.length,
      validRows: result.rows.length - invalidRows,
      invalidRows,
      canApply,
      canImport: canApply,
      columns: BUDGET_IMPORT.columns.map(({ key, title, type }) => ({ key, title, type })),
      rows: result.rows,
      previewToken: canApply
        ? signPreview(tokenContext(site, actor, year, revision, bytes, result.lines), config.jwt.secret)
        : null,
    };
  } finally {
    if (file?.path) removeFile(file.path);
  }
};

/** Recheck approval state and the whole file; return only touched account/month inputs, without saving. */
const applyImport = async (file, site, actor, year, revision, previewToken) => {
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    await editorContext(site, actor, year, revision);
    const bytes = readFile(file.path);
    verifyPreview(previewToken, tokenContext(site, actor, year, revision, bytes), config.jwt.secret);
    const precision = await settingService.getDecimalPrecision(site);
    const result = await inspect(bytes, file.originalname, site, precision);
    if (result.rows.some((row) => row.errors.length))
      throw new ApiError(400, 'Data berubah atau masih salah. Jalankan pratinjau kembali.');
    verifyPreview(previewToken, tokenContext(site, actor, year, revision, bytes, result.lines), config.jwt.secret);
    return { replaceAll: false, applied: result.rows.length, lines: result.lines, precision };
  } finally {
    if (file?.path) removeFile(file.path);
  }
};

module.exports = { getTemplateBuffer, previewImport, applyImport };
