/* eslint-disable security/detect-non-literal-fs-filename */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const storage = multer.diskStorage({
  destination: './uploads',
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '');
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
    cb(null, `${uniqueSuffix}${ext}`);
  },
});

// File filter untuk validasi tipe file
const fileFilter = (req, file, cb) => {
  // Allow semua tipe file, bisa dikustomisasi sesuai kebutuhan
  cb(null, true);
};

// Konfigurasi multer dengan limit 5MB per file
const uploadConfig = {
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
  },
  fileFilter,
};

module.exports = {
  storage,
  upload: multer(uploadConfig),
  readFile: (filePath) => {
    return fs.readFileSync(filePath);
  },
  removeFile: (filePath) => {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  },
};
