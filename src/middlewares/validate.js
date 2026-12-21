const Joi = require('joi');
const httpStatus = require('http-status');
const pick = require('../utils/pick');
const ApiError = require('../utils/ApiError');

const validate = (schema) => async (req, res, next) => {
  const validSchema = pick(schema, ['params', 'query', 'body', 'files', 'file']);
  const object = pick(req, Object.keys(validSchema));

  try {
    const value = await Joi.compile(validSchema)
      .prefs({ errors: { label: 'key' }, abortEarly: false })
      .validateAsync(object, { context: { isApiToken: req.user?.isApiToken === true } });

    Object.assign(req, value);
    return next();
  } catch (error) {
    const errorMessage = error.details.map((details) => details.message).join(', ');
    const errorData = error.details.map((details) => ({
      field: details.context.key,
      message: details.message,
    }));
    return next(new ApiError(httpStatus.BAD_REQUEST, errorMessage, errorData));
  }
};

module.exports = validate;
