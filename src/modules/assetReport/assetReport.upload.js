const httpStatus = require('http-status');
const multer = require('multer');
const ApiError = require('../../utils/ApiError');
const { storage } = require('../../utils/multer');
const { MAX_EVIDENCE } = require('./assetReport.constant');

/** Evidence of a berita acara: photos and documents (a police report, a sales receipt), 10 MB each. */
const EVIDENCE_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_BYTES = 10 * 1024 * 1024;
/** A signature is an image of a few hundred KB. */
const SIGNATURE_TYPES = ['image/jpeg', 'image/png'];
const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;

const typeFilter = (req, file, cb) => {
  const allowed = file.fieldname === 'signature' ? SIGNATURE_TYPES : EVIDENCE_TYPES;
  return allowed.includes(file.mimetype)
    ? cb(null, true)
    : cb(
        new ApiError(
          httpStatus.BAD_REQUEST,
          file.fieldname === 'signature'
            ? `${file.originalname}: tanda tangan harus berupa gambar JPG atau PNG`
            : `${file.originalname}: hanya JPG, PNG, atau PDF`
        )
      );
};

const upload = multer({ storage, limits: { fileSize: MAX_BYTES, files: MAX_EVIDENCE + 2 }, fileFilter: typeFilter });

/** Answers 400 with a readable message instead of a raw multer error; a file that is too big for its field is removed. */
const handle = (run) => (req, res, next) => {
  run(req, res, (err) => {
    if (!err) {
      const signature = req.files && !Array.isArray(req.files) ? req.files.signature : null;
      if (signature && signature[0] && signature[0].size > MAX_SIGNATURE_BYTES) {
        // the file is already on disk; the service removes the files of a refused request
        return next(new ApiError(httpStatus.BAD_REQUEST, 'Gambar tanda tangan terlalu besar. Maksimal 2 MB.'));
      }
      return next();
    }
    if (err instanceof ApiError) return next(err);
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(new ApiError(httpStatus.BAD_REQUEST, 'File terlalu besar. Maksimal 10 MB per file.'));
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return next(new ApiError(httpStatus.BAD_REQUEST, `Terlalu banyak file. Maksimal ${MAX_EVIDENCE} bukti.`));
    }
    if (err.field) {
      return next(new ApiError(httpStatus.BAD_REQUEST, `Field "${err.field}" tidak dikenali.`));
    }
    return next(new ApiError(httpStatus.BAD_REQUEST, err.message));
  });
};

/**
 * The BAPP (field `bapp`, one PDF or image: made and signed outside this app), evidence (field `attachments`, up to 5 files) and the maker's signature (field `signature`, one image).
 * Put it after auth and permission, so nobody without access writes files to disk.
 */
const uploadEvidence = handle(
  upload.fields([
    { name: 'bapp', maxCount: 1 },
    { name: 'attachments', maxCount: MAX_EVIDENCE },
    { name: 'signature', maxCount: 1 },
  ])
);

/** The approver's signature (field `signature`, one image). */
const uploadSignature = handle(upload.fields([{ name: 'signature', maxCount: 1 }]));

/** The files of a request as one list (for the cleanup) and by field. */
const filesOf = (req) => {
  const by = req.files && !Array.isArray(req.files) ? req.files : {};
  return { attachments: by.attachments || [], signature: (by.signature || [])[0] || null, bapp: (by.bapp || [])[0] || null };
};

module.exports = { uploadEvidence, uploadSignature, filesOf, EVIDENCE_TYPES, MAX_BYTES, MAX_SIGNATURE_BYTES };
