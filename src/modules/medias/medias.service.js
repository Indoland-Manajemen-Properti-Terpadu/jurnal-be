const fs = require('fs');
const { Medias } = require('./medias.model');

const uploadFiles = async (files, site, session) => {
  try {
    const fileData = files.map((file) => ({
      filePath: file.path,
      fileName: file.originalname,
      mimeType: file.mimetype,
      site,
    }));
    const file = await Medias.insertMany(fileData, session ? { session } : {});
    return file;
  } catch (error) {
    // remove files on ./uploads
    files.forEach((file) => {
      const filePath = file.path;
      if (filePath) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        fs.unlinkSync(filePath);
      }
    });
    throw error;
  }
};

module.exports = {
  uploadFiles,
};
