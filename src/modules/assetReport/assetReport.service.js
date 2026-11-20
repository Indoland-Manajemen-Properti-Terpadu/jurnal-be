const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { AssetReport, AssetReportCounter } = require('./assetReport.model');
const { REPORT_STATUS, APPROVAL_STEP, MAX_EVIDENCE } = require('./assetReport.constant');
const {
  formatReportNumber,
  reportBlocker,
  incidentDateProblem,
  typeProblem,
  evidenceProblem,
} = require('./assetReport.rules');
const { Asset } = require('../asset/asset.model');
const { Account } = require('../account/account.model');
const assetService = require('../asset/asset.service');
const { disposalFigures } = require('../asset/asset.calculator');
const engine = require('../approval/approval.engine');
const approvalService = require('../approval/approval.service');
const common = require('../purchase/purchase.common');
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
  { path: 'bapp', select: 'fileName filePath mimeType', options: NO_AUTOPOPULATE },
  { path: 'attachments', select: 'fileName filePath mimeType', options: NO_AUTOPOPULATE },
  { path: 'makerSignature', select: 'fileName filePath mimeType', options: NO_AUTOPOPULATE },
  { path: 'approvalSignatures.media', select: 'fileName filePath mimeType', options: NO_AUTOPOPULATE },
  { path: 'proceedsAccount', select: 'accountNumber name', options: NO_AUTOPOPULATE },
  { path: 'gainLossAccount', select: 'accountNumber name', options: NO_AUTOPOPULATE },
];

/** Dates are compared as YYYY-MM-DD in the app's calendar (Jakarta), like the other asset dates. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const dayOf = (value) => new Date(value).toISOString().slice(0, 10);

/** Next running number of the month: BA/ASET/2026/11/0001. Atomic, so two reports never share a number. */
const nextNumber = async (site, date) => {
  const [year, month] = date.split('-');
  const counter = await AssetReportCounter.findOneAndUpdate(
    { _id: `${site}:${year}${month}` },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  return formatReportNumber(year, month, counter.seq);
};

const getAssetReportById = async (reportId, site) => {
  const doc = await AssetReport.findOne({ _id: reportId, site }).populate(POPULATE);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Berita acara tidak ditemukan');
  return doc;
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
const createReport = async (data, site, userId, files, signature, bapp) => {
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

  const doc = new AssetReport({
    site,
    number: await nextNumber(site, dayOf(data.incidentDate)),
    asset: asset._id,
    type: data.type,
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
  // the files are stored last, after everything that can refuse the report
  if (files.length > 0) doc.attachments = (await MediasModule.service.uploadFiles(files, site)).map((m) => m._id);
  doc.bapp = (await MediasModule.service.uploadFiles([bapp], site))[0]._id;
  if (signature) doc.makerSignature = (await MediasModule.service.uploadFiles([signature], site))[0]._id;
  await doc.save();
  logger.info('Berita acara aset diajukan', { id: doc.id, number: doc.number, asset: asset.code });
  return getAssetReportById(doc.id, site);
};

/**
 * @param {Object} data - assetId, type, incidentDate, description, proceedsAmount, proceedsAccount, gainLossAccount
 * @param {string} site
 * @param {string} userId
 * @param {Array} [files] - uploaded evidence (multer files); removed from disk when the report is refused
 * @param {Object} signature - the maker's signature image (multer file); required
 * @param {Object} bapp - the signed BAPP document (multer file, PDF or image); required
 * @returns {Promise<AssetReport>}
 */
const createAssetReport = async (data, site, userId, files = [], signature = null, bapp = null) => {
  try {
    // the maker signs the report, like the approver does
    if (!signature) throw new ApiError(httpStatus.BAD_REQUEST, 'Unggah tanda tangan pengaju untuk mengajukan berita acara');
    if (!bapp)
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Unggah dokumen BAPP yang sudah ditandatangani untuk mengajukan berita acara'
      );
    return await createReport(data, site, userId, files, signature, bapp);
  } catch (error) {
    discard([...files, signature, bapp].filter(Boolean));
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
  return { data, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
};

/**
 * Approve the waiting level. After the last level the asset is written off: the journal is booked and the report
 * is marked approved in the same transaction, so a report is never approved without its journal.
 * @param {string} reportId
 * @param {string} site
 * @param {Object} actor - the user (with `accessRole`)
 * @param {string} [note]
 * @param {Object} signature - the approver's signature image (multer file); required
 * @returns {Promise<AssetReport>}
 */
const approveAssetReport = async (reportId, site, actor, note, signature = null) => {
  let media = null;
  try {
    if (!signature) throw new ApiError(httpStatus.BAD_REQUEST, 'Unggah tanda tangan untuk menyetujui berita acara');
    const doc = await getAssetReportById(reportId, site);
    common.assertStatus(doc, [REPORT_STATUS.PENDING_APPROVAL], 'Berita acara tidak sedang menunggu persetujuan');
    // the purchase setting does not apply: a berita acara written off by its own maker is never allowed
    const isLast = engine.recordApproval(doc, actor, note, { segregation: true });
    // the signature is stored only after the approver is known to be allowed to decide
    [media] = await MediasModule.service.uploadFiles([signature], site);
    doc.approvalSignatures.push({ level: doc.approvals[doc.approvals.length - 1].level, by: actor.id, media: media._id });
    doc.updatedBy = actor.id;

    if (!isLast) {
      await doc.save();
      return await getAssetReportById(reportId, site);
    }

    await assetService.disposeAsset(
      site,
      doc.asset,
      {
        disposalDate: doc.incidentDate,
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
  engine.recordRejection(doc, actor, reason, { segregation: await common.getSegregationOfDuties(site) });
  doc.status = REPORT_STATUS.REJECTED;
  doc.updatedBy = actor.id;
  await doc.save();
  logger.info('Berita acara aset ditolak', { id: doc.id, number: doc.number, by: actor.id });
  return getAssetReportById(reportId, site);
};

module.exports = {
  createAssetReport,
  addAssetReportAttachments,
  getAssetReports,
  getAssetReportById,
  approveAssetReport,
  rejectAssetReport,
};
