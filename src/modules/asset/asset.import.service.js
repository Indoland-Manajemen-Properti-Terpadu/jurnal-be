const mongoose = require('mongoose');
const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const config = require('../../config/config');
const logger = require('../../config/logger');
const { readFile, removeFile } = require('../../utils/multer');
const { Account } = require('../account/account.model');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { Contact } = require('../contact/contact.model');
const { Tag } = require('../tag/tag.model');
const { AccountingPeriod } = require('../accountingPeriod/accountingPeriod.model');
const { AccountMapping } = require('../setting/setting.model');
const settingService = require('../setting/setting.service');
const receipts = require('../dataImport/importBatch.service');
const importLock = require('../settingsImport/settingsImport.lock');
const { fingerprint, signPreview, verifyPreview } = require('../dataImport/import.preview');
const { readRows } = require('../productImport/productImport.file');
const assetService = require('./asset.service');
const { Asset } = require('./asset.model');
const { JOURNAL_SOURCE } = require('./asset.constant');
const { ASSET_IMPORT, MAX_IMPORT_ROWS } = require('./asset.import.columns');
const { inspectRows, accountId, todayJakarta } = require('./asset.import.rules');
const { createAssetTemplate } = require('./asset.import.template');
const { installmentsDue, previousMonth, isFullyDepreciated } = require('./asset.depreciation');
const { roundMoney } = require('../../utils/money');
const journalService = require('../journal/journal.service');
const journalAuditLogService = require('../journal/journalAuditLog.service');

const loadContext = async (site, session = null) => {
  const load = (query) => query.session(session).lean();
  const tasks = {
    accounts: () =>
      Account.find(
        {
          site,
          deleted: false,
          isArchived: { $ne: true },
          level: { $ne: 'header' },
          'subAccount.0': { $exists: false },
        },
        { accountNumber: 1, name: 1, category: 1, level: 1, subAccount: 1, isArchived: 1, debit: 1, credit: 1 },
        { autopopulate: false }
      )
        .populate({ path: 'category', select: 'categoryID name isDebit', options: { autopopulate: false } })
        .sort({ accountNumber: 1 }),
    vendors: () =>
      Contact.find({ site, contactType: 'Supplier', deleted: { $ne: true } })
        .setOptions({ autopopulate: false })
        .select('displayName phones emails addresses contactType')
        .sort({ displayName: 1 }),
    tags: () => Tag.find({ site, deleted: false }).select('name').sort({ name: 1 }),
    assets: () =>
      Asset.find({ site, deleted: false })
        .setOptions({ autopopulate: false })
        .select('code name categoryCode categoryName acquisitionDate acquisitionCost serialNumber location')
        .sort({ code: 1 }),
    periods: () => AccountingPeriod.find({ site, isActive: true, deleted: false }).select('startDate endDate'),
    openingMapping: () =>
      AccountMapping.findOne({ site, key: 'opening_balance_equity' }).setOptions({ autopopulate: false }).select('account'),
  };
  const context = {};
  if (session) {
    // MongoDB transactions do not support parallel operations on one session.
    // eslint-disable-next-line no-restricted-syntax
    for (const [key, task] of Object.entries(tasks)) {
      // eslint-disable-next-line no-await-in-loop
      context[key] = await load(task());
    }
  } else {
    await Promise.all(
      Object.entries(tasks).map(async ([key, task]) => {
        context[key] = await task();
      })
    );
  }
  const mappedId = context.openingMapping && String(context.openingMapping.account || '');
  context.openingEquityAccount =
    context.accounts.find((account) => accountId(account) === mappedId) ||
    context.accounts.find((account) => String(account.accountNumber) === '3-10000') ||
    null;
  return context;
};

const fileRows = (bytes, filename) => readRows(bytes, filename, ASSET_IMPORT);

const tokenContext = (site, actor, bytes, rows) => ({
  kind: 'ASSET',
  site: String(site),
  actor: String(actor),
  fingerprint: fingerprint(bytes),
  ...(rows ? { rowsDigest: fingerprint(rows.map(({ rowNumber, payload }) => ({ rowNumber, payload }))) } : {}),
});

const previewResult = (rows, precision) => {
  const invalidRows = rows.filter((row) => row.preview.errors.length).length;
  const canImport = rows.length > 0 && invalidRows === 0;
  const sum = (key) =>
    roundMoney(
      rows.reduce((total, row) => total + (Number(row.preview[key]) || 0), 0),
      precision
    );
  return {
    precision,
    totalRows: rows.length,
    validRows: rows.length - invalidRows,
    invalidRows,
    canImport,
    canSave: canImport,
    columns: ASSET_IMPORT.columns.map(({ key, title, type }) => ({ key, title, type: type || 'text' })),
    rows: rows.map(({ preview }) => preview),
    summary: {
      acquisitionCost: sum('acquisitionCost'),
      accumulatedDepreciation: sum('accumulatedDepreciation'),
      bookValue: sum('bookValue'),
      catchUpDepreciation: sum('catchUp'),
    },
    warningRows: rows.filter((row) => row.preview.warnings.length).length,
  };
};

const inspect = async (rows, site, precision, session = null) => {
  const context = await loadContext(site, session);
  const inspected = inspectRows(rows, context, precision);
  if (inspected.every((row) => row.preview.errors.length === 0)) {
    const ids = inspected.flatMap(({ payload }) => {
      if (!payload.activate) return [];
      return [
        payload.assetAccountId,
        payload.creditAccountId,
        payload.accumDeprAccountId,
        payload.deprExpenseAccountId,
        ...(payload.recordType === 'opening' && context.openingEquityAccount
          ? [accountId(context.openingEquityAccount)]
          : []),
      ].filter(Boolean);
    });
    if (ids.length) await assertPostableAccounts(ids, { session, force: true });
  }
  return { context, rows: inspected };
};

/** Build a site-specific XLSX template with the current asset, vendor, tag, and account references. */
const getTemplateBuffer = async (site) => {
  const [context, precision] = await Promise.all([loadContext(site), settingService.getDecimalPrecision(site)]);
  return createAssetTemplate(context, precision).xlsx.writeBuffer();
};

/** Parse and validate the uploaded workbook without changing assets, account balances, or journals. */
const previewImport = async (file, site, actor) => {
  try {
    if (!file?.path) throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    const fileFingerprint = fingerprint(bytes);
    await receipts.assertAvailable('ASSET', site, fileFingerprint);
    const rows = fileRows(bytes, file.originalname);
    if (rows.length > MAX_IMPORT_ROWS)
      throw new ApiError(httpStatus.BAD_REQUEST, `Maksimal ${MAX_IMPORT_ROWS} baris aset per import.`);
    const precision = await settingService.getDecimalPrecision(site);
    const inspected = await inspect(rows, site, precision);
    const result = previewResult(inspected.rows, precision);
    return {
      ...result,
      previewToken: result.canImport
        ? signPreview(tokenContext(site, actor, bytes, inspected.rows), config.jwt.secret)
        : null,
    };
  } finally {
    if (file?.path) removeFile(file.path);
  }
};

const createCatchUpJournal = async (asset, site, actor, session, through, precision) => {
  const due = installmentsDue(asset, through);
  if (!due.length) return { amount: 0, journal: null };
  const updatedAsset = asset;
  const amount = roundMoney(
    due.reduce((total, row) => total + row.amount, 0),
    2
  );
  if (amount <= 0) return { amount: 0, journal: null };
  const today = new Date(`${todayJakarta()}T00:00:00.000Z`);
  const description = `Penyusutan catch-up Aset ${asset.code} - ${asset.name}`;
  const journal = await journalService.createJournalTransaction(
    {
      site,
      transactionDate: today,
      notes: description,
      transactionDetail: [
        { account: asset.deprExpenseAccount, description, debit: amount, credit: 0 },
        { account: asset.accumDeprAccount, description, debit: 0, credit: amount },
      ],
      tags: asset.tags.map((tag) => String(tag._id || tag)),
      sourceType: JOURNAL_SOURCE.DEPRECIATION,
      sourceId: asset._id,
      externalId: `asset-${asset._id}-depr-import-${due[due.length - 1].month}`,
    },
    session,
    actor,
    { skipAuditLog: true }
  );
  updatedAsset.accumulatedDepreciation = roundMoney(updatedAsset.accumulatedDepreciation + amount, 2);
  updatedAsset.netBookValue = roundMoney(updatedAsset.acquisitionCost - updatedAsset.accumulatedDepreciation, 2);
  updatedAsset.depreciatedThrough = due[due.length - 1].month;
  if (isFullyDepreciated(updatedAsset)) updatedAsset.status = 'fully_depreciated';
  await updatedAsset.save({ session });
  return { amount: roundMoney(amount, precision), journal };
};

/** Revalidate and create every asset and accounting journal in one transaction. */
const commitImport = async (file, site, actor, previewToken) => {
  let session;
  try {
    if (!file?.path) throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih file Excel atau CSV.');
    const bytes = readFile(file.path);
    const fileFingerprint = fingerprint(bytes);
    verifyPreview(previewToken, tokenContext(site, actor, bytes), config.jwt.secret);
    const parsed = fileRows(bytes, file.originalname);
    await receipts.ensureIndexes();
    session = await mongoose.startSession();
    session.startTransaction();
    await importLock.acquire('ASSET', site, session);
    await receipts.assertAvailable('ASSET', site, fileFingerprint, session);
    const precision = await settingService.getDecimalPrecision(site);
    const inspected = await inspect(parsed, site, precision, session);
    const details = inspected.rows.flatMap(({ rowNumber, preview }) =>
      preview.errors.map((error) => ({ row: rowNumber, ...error }))
    );
    if (details.length)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Ada data yang berubah atau tidak valid. Jalankan preview file kembali.', {
        details,
      });
    verifyPreview(previewToken, tokenContext(site, actor, bytes, inspected.rows), config.jwt.secret);
    const result = previewResult(inspected.rows, precision);
    await receipts.claim(
      {
        kind: 'ASSET',
        site,
        fingerprint: fileFingerprint,
        performedBy: actor,
        imported: inspected.rows.length,
        importedLines: inspected.rows.length,
      },
      session
    );

    const created = [];
    const journals = [];
    const lastClosedMonth = previousMonth(`${todayJakarta()}T00:00:00.000Z`);
    // Sequential writes keep MongoDB transaction operations ordered and asset codes deterministic.
    // eslint-disable-next-line no-restricted-syntax
    for (const row of inspected.rows) {
      const { payload } = row;
      const activation = payload.activate
        ? {
            assetAccount: payload.assetAccountId,
            creditAccount:
              payload.recordType === 'opening' ? accountId(inspected.context.openingEquityAccount) : payload.creditAccountId,
            accumDeprAccount: payload.accumDeprAccountId,
            deprExpenseAccount: payload.deprExpenseAccountId,
            depreciationMethod: payload.depreciationMethod,
            usefulLifeYears: payload.usefulLifeYears,
            residualValue: payload.residualValue,
            accumulatedDepreciation: payload.accumulatedDepreciation,
            depreciationStartDate: payload.depreciationStartDate,
          }
        : null;
      // eslint-disable-next-line no-await-in-loop
      const imported = await assetService.createImportedAsset(
        site,
        {
          ...payload,
          code: payload.code,
          activation,
          openingEquityAccount: inspected.context.openingEquityAccount && accountId(inspected.context.openingEquityAccount),
        },
        actor,
        session
      );
      const { asset } = imported;
      journals.push(...imported.journals);
      let catchUp = { amount: 0, journal: null };
      if (activation) {
        // eslint-disable-next-line no-await-in-loop
        catchUp = await createCatchUpJournal(asset, site, actor, session, lastClosedMonth, precision);
      }
      if (catchUp.journal) journals.push(catchUp.journal);
      const catchUpAmount = catchUp.amount;
      created.push({ id: String(asset._id), code: asset.code, catchUp: catchUpAmount });
    }

    await session.commitTransaction();
    await Promise.all(
      journals.map((journal) =>
        journalAuditLogService.writeAuditLog({
          action: 'IMPORT',
          journal: journal._id,
          site,
          performedBy: actor,
          snapshot: { transactionNumber: journal.transactionNumber, transactionDate: journal.transactionDate },
        })
      )
    );
    logger.info('Fixed asset import committed', { site, performedBy: actor, imported: created.length });
    return {
      imported: created.length,
      importedLines: created.length,
      failed: 0,
      assets: created,
      summary: result.summary,
    };
  } catch (error) {
    if (session && session.inTransaction()) await session.abortTransaction();
    if ([11000, 112].includes(error.code))
      throw new ApiError(
        httpStatus.CONFLICT,
        'Data aset sedang berubah atau file ini sudah pernah diimport. Jalankan preview kembali.'
      );
    throw error;
  } finally {
    if (session) await session.endSession();
    if (file?.path) removeFile(file.path);
  }
};

module.exports = { getTemplateBuffer, previewImport, commitImport };
