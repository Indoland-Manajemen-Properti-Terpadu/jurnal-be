const Joi = require('joi');
const httpStatus = require('http-status');
const pick = require('../utils/pick');
const ApiError = require('../utils/ApiError');

const validateCsv = async (csvData, schema) => {
  const validSchema = pick(schema, ['datas']);
  const object = pick(csvData, Object.keys(validSchema));

  try {
    const value = await Joi.compile(validSchema)
      .prefs({ errors: { label: 'key' }, abortEarly: false })
      .validateAsync(object);

    return value;
  } catch (error) {
    const errorMessage = error.details.map((details) => details.message);
    throw new ApiError(httpStatus.BAD_REQUEST, errorMessage);
  }
};

module.exports = validateCsv;
