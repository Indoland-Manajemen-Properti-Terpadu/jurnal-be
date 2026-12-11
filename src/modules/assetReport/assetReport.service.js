const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { AssetReport, AssetReportCounter } = require('./assetReport.model');
const { REPORT_STATUS, REPORT_DOCUMENT_SOURCE, APPROVAL_STEP, MAX_EVIDENCE } = require('./assetReport.constant');
const {
  formatReportNumber,
  reportBlocker,
  incidentDateProblem,
  typeProblem,
  evidenceProblem,
  approvalDocumentProblem,
  decisionOptions,
} = require('./assetReport.rules');
const { Asset } = require('../asset/asset.model');
const { Account } = require('../account/account.model');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const assetService = require('../asset/asset.service');
const { disposalFigures } = require('../asset/asset.calculator');
const engine = require('../approval/approval.engine');
const approvalService = require('../approval/approval.service');
const common = require('../purchase/purchase.common');
const accountingPeriodService = require('../accountingPeriod/accountingPeriod.service');
const { resolveJournalDate } = require('./assetReport.journalDate');
const MediasModule = require('../medias');
const { Medias } = require('../medias/medias.model');
const { removeFile } = require('../../utils/multer');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// only what the document shows: a user's name and email, not the roles and site the User model would expand
const NO_AUTOPOPULATE = { autopopulate: false };
const POPULATE = [
  { path: 'createdBy', select: 'name email', options: NO_AUTOPOPULATE },
  { path: 'rejectedBy', select: 'name email', options: NO_AUTOPOPULATE },
  { path: 'approvals.by', select: 'name email', options: NO_AUTOPOPULATE },
  { path: 'attachments', select: 'fileName filePath mimeType', options: NO_AUTOPOPULATE },
  { path: 'sourceDocument', select: 'fileName filePath mimeType', options: NO_AUTOPOPULATE },
  { path: 'makerSignature', select: 'fileName filePath mimeType', options: NO_AUTOPOPULATE },
  { path: 'approvalSignatures.media', select: 'fileName filePath mimeType', options: NO_AUTOPOPULATE },
  { path: 'proceedsAccount', select: 'accountNumber name', options: NO_AUTOPOPULATE },
  { path: 'gainLossAccount', select: 'accountNumber name', options: NO_AUTOPOPULATE },
];

/** Dates are compared as YYYY-MM-DD in the app's calendar (Jakarta), like the other asset dates. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const dayOf = (value) => new Date(value).toISOString().slice(0, 10);

/** Next running number of the month: BA/ASET/2026/11/0001. Atomic, so two reports never share a number. */
const nextNumber = async (site, date, session) => {
  const [year, month] = date.split('-');
  const options = { new: true, upsert: true, setDefaultsOnInsert: true };
  if (session) options.session = session;
  const counter = await AssetReportCounter.findOneAndUpdate(
    { _id: `${site}:${year}${month}` },
    { $inc: { seq: 1 } },
    options
  );
  return formatReportNumber(year, month, counter.seq);
};

// Reports created before document modes existed use the generated PDF and have no uploaded source file.
const withDocumentDefaults = (doc) => {
  if (!doc.documentSource) doc.set('documentSource', REPORT_DOCUMENT_SOURCE.GENERATED);
  if (!doc.sourceDocument) doc.set('sourceDocument', null);
  return doc;
};

const getAssetReportById = async (reportId, site) => {
  const doc = await AssetReport.findOne({ _id: reportId, site }).populate(POPULATE);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Berita acara tidak ditemukan');
  return withDocumentDefaults(doc);
};

// files that were uploaded for a request that failed are not kept on disk
const discard = (files) => (files || []).forEach((file) => removeFile(file.path));

/**
 * Make a berita acara for releasing an asset (sold, scrapped, fully depreciated, damaged beyond repair or lost) and
 * send it to approval. The asset stays active until the report is approved.
 * @param {Object} data - assetId, type, incidentDate, description, proceedsAmount, proceedsAccount, gainLossAccount
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<AssetReport>}
 */
const createReport = async (data, site, userId, files, signature, documentFile, documentSource) => {
  const asset = await Asset.findOne({ _id: data.assetId, site, deleted: false }).lean();
  const hasOpenReport =
    !!asset && !!(await AssetReport.exists({ site, asset: asset._id, status: REPORT_STATUS.PENDING_APPROVAL }));
  const blocker =
    reportBlocker(asset, { hasOpenReport }) ||
    incidentDateProblem(dayOf(data.incidentDate), dayOf(asset && asset.acquisitionDate), today());
  if (blocker) throw new ApiError(httpStatus.BAD_REQUEST, blocker);

  // what the asset is worth on the day of the incident, with the depreciation still to book
  const figures = disposalFigures(asset, data.incidentDate, data.proceedsAmount);
  const problem = typeProblem(data.type, {
    proceedsAmount: data.proceedsAmount,
    proceedsAccount: data.proceedsAccount,
    bookValue: figures.bookValue,
    residualValue: asset.residualValue,
  });
  if (problem) throw new ApiError(httpStatus.BAD_REQUEST, problem);
  const missing = evidenceProblem(data.type, files.length);
  if (missing) throw new ApiError(httpStatus.BAD_REQUEST, missing);

  const accounts = [data.proceedsAccount, data.gainLossAccount].filter(Boolean);
  if (
    accounts.length > 0 &&
    (await Account.countDocuments({ _id: { $in: accounts }, site, deleted: false })) !== new Set(accounts.map(String)).size
  ) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Satu atau lebih akun tidak ditemukan atau tidak aktif');
  }
  await assertPostableAccounts(accounts);

  const doc = new AssetReport({
    site,
    asset: asset._id,
    type: data.type,
    documentSource,
    companyDocumentNumber: documentSource === REPORT_DOCUMENT_SOURCE.UPLOADED ? data.companyDocumentNumber || null : null,
    uploadedDocumentConfirmed: documentSource === REPORT_DOCUMENT_SOURCE.UPLOADED && data.uploadedDocumentConfirmed === true,
    incidentDate: data.incidentDate,
    description: data.description,
    proceedsAmount: data.proceedsAmount,
    proceedsAccount: data.proceedsAccount || null,
    gainLossAccount: data.gainLossAccount || null,
    snapshot: {
      code: asset.code,
      name: asset.name,
      categoryName: asset.categoryName,
      location: asset.location,
      brand: asset.brand,
      modelType: asset.modelType,
      serialNumber: asset.serialNumber,
      acquisitionDate: asset.acquisitionDate,
      acquisitionCost: asset.acquisitionCost,
      accumulatedDepreciation: figures.accumulated,
      bookValue: figures.bookValue,
      estimatedGainLoss: figures.gainLoss,
    },
    createdBy: userId,
    updatedBy: userId,
  });
  engine.submitForApproval(doc, await approvalService.getPlanFor(site, APPROVAL_STEP, figures.bookValue));

  // The number, media references and report must commit together. Uploaded files are discarded if this fails.
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    doc.number = await nextNumber(site, dayOf(data.incidentDate), session);
    if (files.length > 0) {
      doc.attachments = (await MediasModule.service.uploadFiles(files, site, session)).map((m) => m._id);
    }
    if (signature) doc.makerSignature = (await MediasModule.service.uploadFiles([signature], site, session))[0]._id;
    if (documentFile) {
      doc.sourceDocument = (await MediasModule.service.uploadFiles([documentFile], site, session))[0]._id;
    }
    await doc.save({ session });
    await doc.populate(POPULATE.map((item) => ({ ...item, options: { ...item.options, session } })));
    await session.commitTransaction();
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
  logger.info('Berita acara aset diajukan', { id: doc.id, number: doc.number, asset: asset.code });
  return doc;
};

/**
 * @param {Object} data - assetId, type, documentSource, incidentDate, description, proceedsAmount, proceedsAccount, gainLossAccount
 * @param {string} site
 * @param {string} userId
 * @param {Array} [files] - uploaded evidence (multer files); removed from disk when the report is refused
 * @param {Object} [signature] - the maker's signature image (multer file); required for generated documents
 * @param {Object} documentFile - the official BA PDF or photo when documentSource is UPLOADED
 * @returns {Promise<AssetReport>}
 */
const createAssetReport = async (data, site, userId, files = [], signature = null, documentFile = null) => {
  try {
    const documentSource = data.documentSource || REPORT_DOCUMENT_SOURCE.GENERATED;
    if (!Object.values(REPORT_DOCUMENT_SOURCE).includes(documentSource)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Sumber dokumen berita acara tidak valid');
    }
    if (documentSource === REPORT_DOCUMENT_SOURCE.UPLOADED && !documentFile) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Unggah dokumen berita acara dalam format PDF atau foto JPG/PNG');
    }
    if (documentSource === REPORT_DOCUMENT_SOURCE.UPLOADED && data.uploadedDocumentConfirmed !== true) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Konfirmasi bahwa dokumen BA sudah ditandatangani semua pihak');
    }
    if (
      documentSource === REPORT_DOCUMENT_SOURCE.GENERATED &&
      (documentFile || data.companyDocumentNumber || data.uploadedDocumentConfirmed)
    ) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Data dokumen sendiri hanya boleh dikirim jika sumbernya UPLOADED');
    }
    // The uploaded BA already contains the maker's signature; generated ProApps documents still need it separately.
    if (documentSource === REPORT_DOCUMENT_SOURCE.GENERATED && !signature) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Unggah tanda tangan pengaju untuk mengajukan berita acara');
    }
    return await createReport(data, site, userId, files, signature, documentFile, documentSource);
  } catch (error) {
    discard([...files, signature, documentFile].filter(Boolean));
    throw error;
  }
};

/** Add evidence to a report that still waits for approval (at most 5 files in all). */
const addAssetReportAttachments = async (reportId, site, files = []) => {
  try {
    if (files.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada file yang diunggah');
    const doc = await getAssetReportById(reportId, site);
    common.assertStatus(
      doc,
      [REPORT_STATUS.PENDING_APPROVAL],
      'Lampiran hanya bisa ditambah selama berita acara menunggu persetujuan'
    );
    if (doc.attachments.length + files.length > MAX_EVIDENCE) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Lampiran maksimal ${MAX_EVIDENCE} file per berita acara`);
    }
    const medias = await MediasModule.service.uploadFiles(files, site);
    doc.attachments = [...doc.attachments.map((a) => a._id), ...medias.map((m) => m._id)];
    await doc.save();
    return await getAssetReportById(reportId, site);
  } catch (error) {
    discard(files);
    throw error;
  }
};

const getAssetReports = async (site, { page = 1, limit = 10, status, type, search, assetId } = {}) => {
  const filter = { site: new mongoose.Types.ObjectId(site) };
  if (status) filter.status = status;
  if (type) filter.type = type;
  if (assetId) filter.asset = new mongoose.Types.ObjectId(assetId);
  if (search) {
    const regex = { $regex: escapeRegex(String(search)), $options: 'i' };
    filter.$or = [{ number: regex }, { 'snapshot.code': regex }, { 'snapshot.name': regex }];
  }
  const [data, total] = await Promise.all([
    AssetReport.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(POPULATE),
    AssetReport.countDocuments(filter),
  ]);
  return {
    data: data.map(withDocumentDefaults),
    pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
  };
};

/**
 * Approve the waiting level. After the last level the asset is written off: the journal is booked and the report
 * is marked approved in the same transaction, so a report is never approved without its journal.
 * @param {string} reportId
 * @param {string} site
 * @param {Object} actor - the user (with `accessRole`)
 * @param {string} [note]
 * @param {Object} signature - the approver's signature image for generated BA
 * @param {boolean} verifiedDocument - approver checked all signatures and matching data on an uploaded BA
 * @returns {Promise<AssetReport>}
 */
const approveAssetReport = async (reportId, site, actor, note, signature = null, verifiedDocument = false) => {
  let media = null;
  try {
    const doc = await getAssetReportById(reportId, site);
    common.assertStatus(doc, [REPORT_STATUS.PENDING_APPROVAL], 'Berita acara tidak sedang menunggu persetujuan');
    const documentProblem = approvalDocumentProblem(doc.documentSource, {
      hasSignature: !!signature,
      verifiedDocument: verifiedDocument === true,
    });
    if (documentProblem) throw new ApiError(httpStatus.BAD_REQUEST, documentProblem);
    const isLast = engine.recordApproval(doc, actor, note, decisionOptions(actor));
    // Generated BA stores a signature at each level. Uploaded BA retains its original signed document.
    if (signature) {
      [media] = await MediasModule.service.uploadFiles([signature], site);
      doc.approvalSignatures.push({ level: doc.approvals[doc.approvals.length - 1].level, by: actor.id, media: media._id });
    }
    doc.updatedBy = actor.id;

    if (!isLast) {
      await doc.save();
      return await getAssetReportById(reportId, site);
    }

    const journalDate = await resolveJournalDate(accountingPeriodService.findActivePeriodForDate, site, doc.incidentDate);
    await assetService.disposeAsset(
      site,
      doc.asset,
      {
        disposalDate: journalDate,
        disposalPrice: doc.proceedsAmount,
        proceedsAccount: doc.proceedsAccount && doc.proceedsAccount.id,
        gainLossAccount: doc.gainLossAccount && doc.gainLossAccount.id,
      },
      actor.id,
      {
        type: doc.type,
        report: doc,
        beforeCommit: async (session, figures) => {
          doc.status = REPORT_STATUS.APPROVED;
          doc.approvedAt = new Date();
          doc.result = {
            journalDate,
            accumulatedDepreciation: figures.accumulated,
            bookValue: figures.bookValue,
            gainLoss: figures.gainLoss,
          };
          await doc.save({ session });
        },
      }
    );
    logger.info('Berita acara aset disetujui', { id: doc.id, number: doc.number, by: actor.id });
    return await getAssetReportById(reportId, site);
  } catch (error) {
    // a refused approval keeps no signature: not the record, not the file
    if (media) await Medias.deleteOne({ _id: media._id });
    discard(signature ? [signature] : []);
    throw error;
  }
};

/** Reject the report with a reason. The asset stays active and a new report can be made. */
const rejectAssetReport = async (reportId, site, actor, reason) => {
  const doc = await getAssetReportById(reportId, site);
  common.assertStatus(doc, [REPORT_STATUS.PENDING_APPROVAL], 'Berita acara tidak sedang menunggu persetujuan');
  engine.recordRejection(doc, actor, reason, decisionOptions(actor));
  doc.status = REPORT_STATUS.REJECTED;
  doc.updatedBy = actor.id;
  await doc.save();
  logger.info('Berita acara aset ditolak', { id: doc.id, number: doc.number, by: actor.id });
  return getAssetReportById(reportId, site);
};

/** The maker can withdraw a waiting BA; the asset and its journals stay unchanged. */
const cancelAssetReport = async (reportId, site, actor) => {
  const doc = await getAssetReportById(reportId, site);
  common.assertStatus(doc, [REPORT_STATUS.PENDING_APPROVAL], 'Hanya berita acara yang menunggu bisa dibatalkan');
  if (!engine.sameUser(doc.createdBy, actor)) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Hanya pengaju yang bisa membatalkan berita acara');
  }
  doc.status = REPORT_STATUS.CANCELLED;
  doc.approvalStage = null;
  doc.updatedBy = actor.id;
  await doc.save();
  logger.info('Berita acara aset dibatalkan', { id: doc.id, number: doc.number, by: actor.id });
  return getAssetReportById(reportId, site);
};

module.exports = {
  createAssetReport,
  addAssetReportAttachments,
  getAssetReports,
  getAssetReportById,
  approveAssetReport,
  rejectAssetReport,
  cancelAssetReport,
};
