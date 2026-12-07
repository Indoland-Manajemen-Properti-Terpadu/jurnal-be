const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const { readFile, removeFile } = require('../../utils/multer');
const { Account } = require('../account/account.model');
const { assertPostableAccounts, isHeadAccount } = require('../account/account.hierarchy');
const { AccountingPeriod } = require('../accountingPeriod/accountingPeriod.model');
const { JournalTransaction } = require('./journal.model');
const auditLogService = require('./journalAuditLog.service');
const logger = require('../../config/logger');
const { readImportRows, inspectImportRows, importError } = require('./journal.import');
const { buildPreview } = require('./journal.importPreview');
const { fingerprint, signPreview, verifyPreview } = require('../dataImport/import.preview');
const importBatchService = require('../dataImport/importBatch.service');
const config = require('../../config/config');
const { PettyCashFund } = require('../pettyCash/pettyCashFund.model');
const { createTemplateWorkbook } = require('./journal.importTemplate');

/** Build the site-specific template with active, postable account references. */
const getTemplateBuffer = async (site, precision) => {
  const accounts = await Account.find(
    { site, deleted: false, isArchived: { $ne: true }, level: { $ne: 'header' }, 'subAccount.0': { $exists: false } },
    { accountNumber: 1, name: 1 },
    { autopopulate: false }
  )
    .sort({ accountNumber: 1 })
    .lean();
  return createTemplateWorkbook(accounts, precision).xlsx.writeBuffer();
};

/** Read-only validation shared by preview and commit; current database rules are always checked again. */
const inspectBatch = async (rows, site, session = null) => {
  const { groups, details: rowErrors } = inspectImportRows(rows);
  const accountNumbers = [...new Set(rows.map((row) => String(row.accountNumber).trim()))];
  const numbers = groups
    .map((lines) => lines[0].transactionNumber)
    .filter((number) => Number.isSafeInteger(number) && number > 0);
  const accounts = await Account.find(
    { site, accountNumber: { $in: accountNumbers }, deleted: false },
    { accountNumber: 1, name: 1, level: 1, subAccount: 1, isArchived: 1 },
    { autopopulate: false }
  )
    .session(session)
    .lean();
  const byNumber = new Map(accounts.map((account) => [String(account.accountNumber), account]));
  const existing = await JournalTransaction.find(
    { site, transactionNumber: { $in: numbers }, deleted: false },
    { transactionNumber: 1 },
    { autopopulate: false }
  )
    .session(session)
    .lean();
  const taken = new Set(existing.map((journal) => journal.transactionNumber));
  const periods = await AccountingPeriod.find({ site, isActive: true, deleted: false }).session(session).lean();
  const details = [...rowErrors];
  const funds = await PettyCashFund.find(
    { site, account: { $in: accounts.map((account) => account._id) }, status: { $ne: 'CLOSED' }, deleted: false },
    { account: 1 }
  )
    .session(session)
    .lean();
  const pettyCashIds = new Set(funds.map((fund) => String(fund.account)));
  groups.forEach((lines) => {
    lines.forEach((line) => {
      const account = byNumber.get(line.accountNumber);
      const addError = (field, message) => details.push({ row: line.row, field, message });
      if (!account) addError('accountNumber', 'Nomor akun tidak ditemukan pada site ini.');
      else if (account.isArchived || isHeadAccount(account))
        addError('accountNumber', 'Gunakan akun aktif yang dapat diposting, bukan akun induk.');
      if (account && pettyCashIds.has(String(account._id)))
        addError('accountNumber', 'Akun kas kecil aktif hanya dapat dipakai melalui menu Kas Kecil.');
      if (taken.has(line.transactionNumber)) addError('transactionNumber', 'Nomor transaksi sudah digunakan.');
      const date = new Date(line.transactionDate);
      if (periods.some((period) => new Date(period.startDate) <= date && new Date(period.endDate) >= date)) {
        addError('transactionDate', 'Tanggal berada dalam periode yang dikunci atau ditutup buku.');
      }
    });
  });
  return { groups, accounts, byNumber, details };
};

/** Preview every journal row without posting or retaining the uploaded file. */
const previewJournalImport = async (file, site, performedBy, precision) => {
  try {
    if (!file || !file.path) throw new ApiError(400, 'Pilih file Excel atau CSV untuk diimport.');
    const bytes = readFile(file.path);
    const fileFingerprint = fingerprint(bytes);
    await importBatchService.assertAvailable('JOURNAL', site, fileFingerprint);
    const { groups, details } = await inspectBatch(readImportRows(bytes, file.originalname), site);
    const preview = buildPreview(groups, details, precision);
    return {
      ...preview,
      previewToken: preview.canImport
        ? signPreview(
            { kind: 'JOURNAL', site: String(site), actor: String(performedBy), fingerprint: fileFingerprint },
            config.jwt.secret
          )
        : null,
    };
  } finally {
    if (file && file.path) removeFile(file.path);
  }
};

/**
 * Post a complete batch atomically through the shared journal service.
 * @param {Object} file multer upload
 * @param {String} site
 * @param {String} performedBy
 * @param {Function} createJournal
 * @param {Object} options authenticated actor name and optional preview token
 * @returns {Promise<{imported: number, importedLines: number}>}
 */
const importJournalTransaction = async (file, site, performedBy, createJournal, options = {}) => {
  let session;
  try {
    if (!file || !file.path) throw new ApiError(400, 'Pilih file Excel atau CSV untuk diimport.');
    const bytes = readFile(file.path);
    const fileFingerprint = fingerprint(bytes);
    if (options.previewToken)
      verifyPreview(
        options.previewToken,
        { kind: 'JOURNAL', site: String(site), actor: String(performedBy), fingerprint: fileFingerprint },
        config.jwt.secret
      );
    const rows = readImportRows(bytes, file.originalname);
    // Catch malformed rows without opening a database transaction.
    const initial = inspectImportRows(rows);
    if (initial.details.length) throw importError(initial.details);
    await importBatchService.ensureIndexes();
    session = await mongoose.startSession();
    session.startTransaction();
    await importBatchService.assertAvailable('JOURNAL', site, fileFingerprint, session);
    const { groups, accounts, byNumber, details } = await inspectBatch(rows, site, session);
    if (details.length) throw importError(details);
    await assertPostableAccounts(
      accounts.map((account) => account._id),
      { session, force: true }
    );
    await importBatchService.claim(
      {
        kind: 'JOURNAL',
        site,
        fingerprint: fileFingerprint,
        performedBy,
        imported: groups.length,
        importedLines: rows.length,
      },
      session
    );
    const importInfo = {
      performedBy,
      performedByName: options.performedByName || String(performedBy),
      importedAt: new Date(),
    };
    const created = [];
    // Sequential writes are required: parallel operations are unsupported inside a MongoDB transaction.
    // eslint-disable-next-line no-restricted-syntax
    for (const lines of groups) {
      const first = lines[0];
      try {
        // eslint-disable-next-line no-await-in-loop
        const journal = await createJournal(
          {
            transactionNumber: first.transactionNumber,
            transactionDate: first.transactionDate,
            transactionDetail: lines.map((line) => ({
              account: byNumber.get(line.accountNumber)._id,
              accountNumber: line.accountNumber,
              description: line.description,
              debit: line.debit,
              credit: line.credit,
            })),
            notes: (lines.find((line) => line.notes) || first).notes,
            site,
            importInfo,
          },
          session,
          performedBy,
          { skipAuditLog: true }
        );
        created.push(journal);
      } catch (error) {
        if (error instanceof ApiError)
          throw importError(lines.map((line) => ({ row: line.row, field: 'journal', message: error.message })));
        throw error;
      }
    }
    await session.commitTransaction();
    // Publish audit records only after commit, so a rolled back batch leaves no phantom journal logs.
    created.forEach((journal) => {
      auditLogService.writeAuditLog({
        action: 'IMPORT',
        journal: journal._id,
        site,
        performedBy,
        snapshot: { transactionNumber: journal.transactionNumber, transactionDate: journal.transactionDate },
      });
    });
    logger.info('Journal batch imported', { site, performedBy, imported: created.length, importedLines: rows.length });
    return { imported: created.length, importedLines: rows.length };
  } catch (error) {
    if (session && session.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    if (session) await session.endSession();
    if (file && file.path) removeFile(file.path);
  }
};

module.exports = { importJournalTransaction, previewJournalImport, getTemplateBuffer };
