/* eslint-disable security/detect-non-literal-fs-filename */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const httpStatus = require('http-status');
const multer = require('multer');
const config = require('../../config/config');
const ApiError = require('../../utils/ApiError');
const { PettyCashAttachment } = require('./pettyCashSupport.model');
const { fail } = require('./pettyCash.common');
const {
  ATTACHMENT_DIR,
  ATTACHMENT_MIME_TYPES,
  ATTACHMENT_URL_TTL_SECONDS,
  ERROR_CODE,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
} = require('./pettyCash.constant');

fs.mkdirSync(ATTACHMENT_DIR, { recursive: true });

/** Multer for receipts: jpg/png/pdf, max 10 MB, kept outside the public `/uploads` folder. */
const upload = multer({
  storage: multer.diskStorage({
    destination: ATTACHMENT_DIR,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: MAX_ATTACHMENTS },
  fileFilter: (req, file, cb) => {
    if (!ATTACHMENT_MIME_TYPES.includes(file.mimetype)) {
      cb(new ApiError(httpStatus.BAD_REQUEST, 'Lampiran harus berupa JPG, PNG, atau PDF'));
      return;
    }
    cb(null, true);
  },
});

const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: `Ukuran lampiran maksimal ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`,
  LIMIT_FILE_COUNT: `Maksimal ${MAX_ATTACHMENTS} lampiran per dokumen`,
  LIMIT_UNEXPECTED_FILE: 'Lampiran harus dikirim di field "attachments"',
};

/** Express middleware: receive receipts in the `attachments` field, upload errors become 400. */
const uploadReceipts = (req, res, next) =>
  upload.array('attachments', MAX_ATTACHMENTS)(req, res, (err) => {
    if (!err) return next();
    if (err instanceof ApiError) return next(err);
    return next(new ApiError(httpStatus.BAD_REQUEST, MULTER_MESSAGES[err.code] || err.message));
  });

const removeFiles = (files = []) =>
  files.forEach((file) => {
    if (file && file.path && fs.existsSync(file.path)) fs.unlinkSync(file.path);
  });

/**
 * Express middleware: drop uploaded files when the request fails, so rejected receipts do not pile up.
 */
const cleanupOnError = (err, req, res, next) => {
  removeFiles(req.files);
  next(err);
};

const listAttachments = (ownerType, ownerId, site) =>
  PettyCashAttachment.find({ site, ownerType, ownerId }).sort({ createdAt: 1 });

/**
 * Save uploaded receipts for a voucher or a cash advance.
 * @param {Array<Object>} files - multer files
 * @param {Object} owner - { ownerType, ownerId }
 * @param {Object} ctx - { site, actor, session }
 */
const saveAttachments = async (files, { ownerType, ownerId }, { site, actor, session }) => {
  if (!files || files.length === 0) return [];
  const existing = await PettyCashAttachment.countDocuments({ site, ownerType, ownerId, deleted: false }).session(
    session || null
  );
  if (existing + files.length > MAX_ATTACHMENTS) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Maksimal ${MAX_ATTACHMENTS} lampiran per dokumen`);
  }
  return PettyCashAttachment.insertMany(
    files.map((file) => ({
      site,
      ownerType,
      ownerId,
      fileName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      storageKey: path.basename(file.path),
      uploadedBy: actor ? actor.id : null,
    })),
    session ? { session } : {}
  );
};

const countAttachments = (ownerType, ownerId, site, session) =>
  PettyCashAttachment.countDocuments({ site, ownerType, ownerId, deleted: false }).session(session || null);

const removeAttachment = async (attachmentId, { ownerType, ownerId }, site) => {
  const attachment = await PettyCashAttachment.findOne({ _id: attachmentId, site, ownerType, ownerId });
  if (!attachment) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Lampiran tidak ditemukan');
  await attachment.delete();
  return attachment;
};

const signatureOf = (attachmentId, expires) =>
  crypto.createHmac('sha256', config.jwt.secret).update(`petty-cash-attachment:${attachmentId}:${expires}`).digest('hex');

/**
 * Short-lived URL to open a receipt without the bearer token (e.g. in an <img> or a new tab).
 * @returns {Promise<{ url: string, expiresAt: Date }>}
 */
const signedUrl = async (attachmentId, site) => {
  const attachment = await PettyCashAttachment.findOne({ _id: attachmentId, site });
  if (!attachment) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Lampiran tidak ditemukan');
  const expires = Math.floor(Date.now() / 1000) + ATTACHMENT_URL_TTL_SECONDS;
  const signature = signatureOf(attachment.id, expires);
  return {
    url: `/v1/petty-cash/attachments/${attachment.id}/file?expires=${expires}&signature=${signature}`,
    expiresAt: new Date(expires * 1000),
  };
};

/**
 * File behind a signed URL.
 * @returns {Promise<{ filePath: string, fileName: string, mimeType: string }>}
 */
const resolveSignedFile = async (attachmentId, expires, signature) => {
  const expected = Buffer.from(signatureOf(attachmentId, expires));
  const given = Buffer.from(String(signature || ''));
  if (Number(expires) < Date.now() / 1000 || expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Link lampiran tidak valid atau sudah kedaluwarsa');
  }
  const attachment = await PettyCashAttachment.findOne({ _id: attachmentId });
  if (!attachment) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Lampiran tidak ditemukan');
  return {
    filePath: path.resolve(ATTACHMENT_DIR, path.basename(attachment.storageKey)),
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
  };
};

module.exports = {
  uploadReceipts,
  removeFiles,
  cleanupOnError,
  listAttachments,
  saveAttachments,
  countAttachments,
  removeAttachment,
  signedUrl,
  resolveSignedFile,
};
