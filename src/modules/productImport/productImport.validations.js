const Joi = require('joi');
const validate = require('../../middlewares/validate');
const { removeFile } = require('../../utils/multer');

const file = Joi.object()
  .keys({
    path: Joi.string().required(),
    originalname: Joi.string()
      .pattern(/\.(xlsx|csv)$/i)
      .required()
      .messages({ 'string.pattern.base': 'Gunakan file .xlsx atau .csv UTF-8.' }),
  })
  .unknown(true)
  .required();
const preview = { file, body: Joi.object().keys({}) };
const commit = { file, body: Joi.object().keys({ previewToken: Joi.string().max(4096).required() }) };

/** Clean up an uploaded file when request validation fails before reaching the controller. */
const validateUpload = (schema) => (req, res, next) =>
  validate(schema)(req, res, (error) => {
    if (error && req.file?.path) removeFile(req.file.path);
    return next(error);
  });

module.exports = { preview, commit, validateUpload };
