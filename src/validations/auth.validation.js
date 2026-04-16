const Joi = require('joi');
const { password, objectId } = require('./custom.validation');

const register = {
  body: Joi.object().keys({
    email: Joi.string().required().email(),
    password: Joi.string().required().custom(password),
    name: Joi.string().required(),
    site: Joi.required().custom(objectId),
    accessRole: Joi.string().required(),
  }),
};

const login = {
  body: Joi.object().keys({
    email: Joi.string().required(),
    password: Joi.string().required(),
  }),
};

const oauthExchange = {
  body: Joi.object().keys({
    code: Joi.string().required(),
    // external_site_id is the id_site value from the OAuth provider (e.g. Laravel).
    // It is NOT a MongoDB ObjectId – it is an external identifier used to look up
    // the corresponding local Site document by its external_site_id field.
    external_site_id: Joi.string().required(),
  }),
};

const logout = {
  body: Joi.object().keys({
    refreshToken: Joi.string().required(),
  }),
};

const refreshTokens = {
  body: Joi.object().keys({
    refreshToken: Joi.string().required(),
  }),
};

const forgotPassword = {
  body: Joi.object().keys({
    email: Joi.string().email().required(),
  }),
};

const resetPassword = {
  query: Joi.object().keys({
    token: Joi.string().required(),
  }),
  body: Joi.object().keys({
    password: Joi.string().required().custom(password),
  }),
};

const verifyEmail = {
  query: Joi.object().keys({
    token: Joi.string().required(),
  }),
};

module.exports = {
  register,
  login,
  oauthExchange,
  logout,
  refreshTokens,
  forgotPassword,
  resetPassword,
  verifyEmail,
};
