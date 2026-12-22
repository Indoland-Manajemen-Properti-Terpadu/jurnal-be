const ApiError = require('../../utils/ApiError');
const { readFile, removeFile } = require('../../utils/multer');
const config = require('../../config/config');
const { Account } = require('./account.model');
const { AccountDraft } = require('./accountDraft.model');
const { assertPostableAccounts } = require('./account.hierarchy');
const settingService = require('../setting/setting.service');
const { fingerprint, signPreview, verifyPreview } = require('../dataImport/import.preview');
const { readRows } = require('../productImport/productImport.file');
const { OPENING_IMPORT, createOpeningTemplate } = require('./openingBalance.importTemplate');
const { inspectOpeningRows, validateTemplateBalances, eligibleAccounts, idOf } = require('./openingBalance.importRules');

const loadAccounts = (site) =>
  Account.find({ site, deleted: { $ne: true } })
    .setOptions({ autopopulate: false })
    .select('accountNumber name level subAccount isArchived debit credit')
    .sort({ accountNumber: 1 })
    .lean();

const contextOf = (site, actor, bytes, balances) => ({
  kind: 'OPENING_BALANCE_INPUT',
  site: String(site),
  actor: String(actor),
  fingerprint: fingerprint(bytes),
  ...(balances ? { rowsDigest: fingerprint(balances) } : {}),
});

/** Build a workbook from the unsaved editor when supplied, otherwise from the saved opening snapshot. No writes. */
const getTemplateBuffer = async (site, editorBalances) => {
  const [accounts, precision, draft] = await Promise.all([
    loadAccounts(site),
    settingService.getDecimalPrecision(site),
    editorBalances === undefined
      ? AccountDraft.findOne({ site, deleted: { $ne: true } })
          .setOptions({ autopopulate: false })
          .lean()
      : null,
  ]);
  let balances = editorBalances;
  if (balances === undefined) {
    balances = draft?.publishedDate
      ? accounts.map((account) => ({ account: idOf(account), debit: account.debit || 0, credit: account.credit || 0 }))
      : (draft?.accounts || []).map((row) => ({ ...row, account: String(row.account?._id || row.account) }));
    const allowed = new Set(eligibleAccounts(accounts).map(idOf));
    balances = balances.filter((balance) => allowed.has(String(balance.account)));
  }
  const validated = validateTemplateBalances(balances, accounts);
  return createOpeningTemplate(accounts, validated, precision).xlsx.writeBuffer();
};

const inspect = async (bytes, filename, site, precision) => {
  const rows = readRows(bytes, filename, OPENING_IMPORT);
  const accounts = await loadAccounts(site);
  const result = inspectOpeningRows(rows, accounts, precision);
  if (result.rows.every((row) => !row.errors.length)) {
    await assertPostableAccounts(
      result.balances.filter((row) => row.debit || row.credit).map((row) => row.account),
      { force: true }
    );
  }
  return result;
};

/** Preview opening inputs only. Reuploads are allowed because this feature never creates master data or journals. */
const previewImport = async (file, site, actor) => {
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    const precision = await settingService.getDecimalPrecision(site);
    const inspected = await inspect(bytes, file.originalname, site, precision);
    const invalidRows = inspected.rows.filter((row) => row.errors.length).length;
    const canApply = !invalidRows;
    return {
      kind: 'OPENING_BALANCE',
      precision,
      totalRows: inspected.rows.length,
      validRows: inspected.rows.length - invalidRows,
      invalidRows,
      canApply,
      canImport: canApply,
      columns: OPENING_IMPORT.columns.map(({ key, title, type }) => ({ key, title, type })),
      rows: inspected.rows,
      summary: inspected.summary,
      previewToken: canApply ? signPreview(contextOf(site, actor, bytes, inspected.balances), config.jwt.secret) : null,
    };
  } finally {
    if (file?.path) removeFile(file.path);
  }
};

/** Revalidate and return a complete replacement for the editor. Deliberately does not save a draft or publish a journal. */
const applyImport = async (file, site, actor, previewToken) => {
  try {
    if (!file?.path) throw new ApiError(400, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    verifyPreview(previewToken, contextOf(site, actor, bytes), config.jwt.secret);
    const precision = await settingService.getDecimalPrecision(site);
    const inspected = await inspect(bytes, file.originalname, site, precision);
    const details = inspected.rows.flatMap((row) => row.errors.map((error) => ({ row: row.rowNumber, ...error })));
    if (details.length)
      throw new ApiError(400, 'Data berubah atau masih memiliki kesalahan. Jalankan pratinjau kembali.', { details });
    verifyPreview(previewToken, contextOf(site, actor, bytes, inspected.balances), config.jwt.secret);
    // Balances are the validated input payload, kept raw for the editor; summary/preview use site display precision.
    return {
      replaceAll: true,
      applied: inspected.rows.length,
      balances: inspected.balances,
      precision,
      summary: inspected.summary,
    };
  } finally {
    if (file?.path) removeFile(file.path);
  }
};
module.exports = { getTemplateBuffer, previewImport, applyImport };
