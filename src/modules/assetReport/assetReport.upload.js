const httpStatus = require('http-status');
const fs = require('fs');
const multer = require('multer');
const ApiError = require('../../utils/ApiError');
const { storage, removeFile } = require('../../utils/multer');
const { MAX_EVIDENCE } = require('./assetReport.constant');

/** Evidence of a berita acara: photos and documents (a police report, a sales receipt), 10 MB each. */
const EVIDENCE_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_BYTES = 10 * 1024 * 1024;
const DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
/** A signature is an image of a few hundred KB. */
const SIGNATURE_TYPES = ['image/jpeg', 'image/png'];
const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;

const typeFilter = (req, file, cb) => {
  let allowed = [];
  if (file.fieldname === 'attachments') allowed = EVIDENCE_TYPES;
  if (file.fieldname === 'signature') allowed = SIGNATURE_TYPES;
  if (file.fieldname === 'documentFile') allowed = DOCUMENT_TYPES;
  let message = `${file.originalname}: hanya JPG, PNG, atau PDF`;
  if (file.fieldname === 'signature') message = `${file.originalname}: tanda tangan harus berupa gambar JPG atau PNG`;
  if (file.fieldname === 'documentFile') {
    message = `${file.originalname}: dokumen berita acara harus berupa PDF, JPG, atau PNG`;
  }
  if (!allowed.includes(file.mimetype)) return cb(new ApiError(httpStatus.BAD_REQUEST, message));
  return cb(null, true);
};

const upload = multer({ storage, limits: { fileSize: MAX_BYTES, files: MAX_EVIDENCE + 2 }, fileFilter: typeFilter });

const filesOfRequest = (req) =>
  Object.values(req.files && !Array.isArray(req.files) ? req.files : {})
    .flat()
    .filter(Boolean);

const discardRequestFiles = (req) => filesOfRequest(req).forEach((file) => removeFile(file.path));

const documentHeaderIsValid = (file) => {
  try {
    const header = fs.readFileSync(file.path).subarray(0, 8); // eslint-disable-line security/detect-non-literal-fs-filename
    if (file.mimetype === 'application/pdf') return header.subarray(0, 5).toString('ascii') === '%PDF-';
    if (file.mimetype === 'image/jpeg') return header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    if (file.mimetype === 'image/png') {
      return header.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    }
    return false;
  } catch {
    return false;
  }
};

/** Answers 400 with a readable message instead of a raw multer error; a file that is too big for its field is removed. */
const handle = (run) => (req, res, next) => {
  run(req, res, (err) => {
    if (!err) {
      const signature = req.files && !Array.isArray(req.files) ? req.files.signature : null;
      if (signature && signature[0] && signature[0].size > MAX_SIGNATURE_BYTES) {
        discardRequestFiles(req);
        return next(new ApiError(httpStatus.BAD_REQUEST, 'Gambar tanda tangan terlalu besar. Maksimal 2 MB.'));
      }
      const document = req.files && !Array.isArray(req.files) ? req.files.documentFile : null;
      if (document && document[0] && document[0].size > MAX_DOCUMENT_BYTES) {
        discardRequestFiles(req);
        return next(new ApiError(httpStatus.BAD_REQUEST, 'Dokumen berita acara terlalu besar. Maksimal 5 MB.'));
      }
      if (document && document[0] && !documentHeaderIsValid(document[0])) {
        discardRequestFiles(req);
        return next(
          new ApiError(httpStatus.BAD_REQUEST, 'Dokumen berita acara bukan file PDF atau foto JPG/PNG yang valid.')
        );
      }
      return next();
    }
    discardRequestFiles(req);
    if (err instanceof ApiError) return next(err);
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(new ApiError(httpStatus.BAD_REQUEST, 'File terlalu besar. Maksimal 10 MB per file.'));
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return next(new ApiError(httpStatus.BAD_REQUEST, 'Terlalu banyak file untuk dokumen ini.'));
    }
    if (err.field) {
      return next(new ApiError(httpStatus.BAD_REQUEST, `Field "${err.field}" tidak dikenali.`));
    }
    return next(new ApiError(httpStatus.BAD_REQUEST, err.message));
  });
};

/**
 * Evidence, an optional maker signature, and (optionally) the official uploaded document. Run after auth and permission so an
 * unauthorized caller cannot write files to disk.
 */
const uploadAssetReport = handle(
  upload.fields([
    { name: 'attachments', maxCount: MAX_EVIDENCE },
    { name: 'signature', maxCount: 1 },
    { name: 'documentFile', maxCount: 1 },
  ])
);

const uploadEvidence = handle(upload.fields([{ name: 'attachments', maxCount: MAX_EVIDENCE }]));

/** The approver's signature (field `signature`, one image). */
const uploadSignature = handle(upload.fields([{ name: 'signature', maxCount: 1 }]));

/** The files of a request as one list (for the cleanup) and by field. */
const filesOf = (req) => {
  const by = req.files && !Array.isArray(req.files) ? req.files : {};
  return {
    attachments: by.attachments || [],
    signature: (by.signature || [])[0] || null,
    documentFile: (by.documentFile || [])[0] || null,
  };
};

/** Remove files written by multer if validation refuses the request before its controller runs. */
const cleanFilesOnError = (middleware) => (req, res, next) =>
  middleware(req, res, (error) => {
    if (error) discardRequestFiles(req);
    return next(error);
  });

module.exports = {
  uploadAssetReport,
  uploadEvidence,
  uploadSignature,
  cleanFilesOnError,
  filesOf,
  EVIDENCE_TYPES,
  DOCUMENT_TYPES,
  MAX_BYTES,
  MAX_DOCUMENT_BYTES,
  MAX_SIGNATURE_BYTES,
};
