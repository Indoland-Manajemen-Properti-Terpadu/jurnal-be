/* eslint-disable security/detect-non-literal-fs-filename */
const multer = require('multer');
const fs = require('fs');

module.exports = {
  upload: multer({ dest: './uploads' }),
  readFile: (filePath) => {
    return fs.readFileSync(filePath);
  },
  removeFile: (filePath) => {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  },
};
