const httpStatus = require('http-status');
const multer = require('multer');
const ApiError = require('../../utils/ApiError');
const { storage } = require('../../utils/multer');
const { MAX_PHOTOS } = require('./asset.info');

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

const upload = multer({
  storage,
  limits: { fileSize: MAX_BYTES, files: MAX_PHOTOS },
  fileFilter: (req, file, cb) =>
    PHOTO_TYPES.includes(file.mimetype)
      ? cb(null, true)
      : cb(new ApiError(httpStatus.BAD_REQUEST, `${file.originalname}: hanya JPG, PNG, atau WebP`)),
});

/** Asset photos (field `photos`, up to 5 images, 5 MB each). Put it after auth and permission. */
const uploadPhotos = (req, res, next) =>
  upload.array('photos', MAX_PHOTOS)(req, res, (err) => {
    if (!err) return next();
    if (err instanceof ApiError) return next(err);
    if (err.code === 'LIMIT_FILE_SIZE')
      return next(new ApiError(httpStatus.BAD_REQUEST, 'Foto terlalu besar. Maksimal 5 MB.'));
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return next(new ApiError(httpStatus.BAD_REQUEST, `Terlalu banyak foto. Maksimal ${MAX_PHOTOS}.`));
    }
    return next(new ApiError(httpStatus.BAD_REQUEST, err.message));
  });

module.exports = { uploadPhotos };
