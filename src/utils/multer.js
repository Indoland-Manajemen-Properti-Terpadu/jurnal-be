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

module.exports = {
  storage,
  upload: multer({ storage }),
  readFile: (filePath) => {
    return fs.readFileSync(filePath);
  },
  removeFile: (filePath) => {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  },
};
