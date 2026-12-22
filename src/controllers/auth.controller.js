const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const {
  authService,
  userService,
  tokenService,
  // emailService
} = require('../services');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const { oauth } = require('../config/config');

const register = catchAsync(async (req, res) => {
  const user = await userService.createUser(req.body);
  const tokens = await tokenService.generateAuthTokens(user);
  res.status(httpStatus.CREATED).send({ user, tokens });
});

const login = catchAsync(async (req, res) => {
  const { email, password } = req.body;
  const user = await authService.loginUserWithEmailAndPassword(email, password);
  const tokens = await tokenService.generateAuthTokens(user);
  res.send({ user, tokens });
});

const oauthExchange = catchAsync(async (req, res) => {
  const { code } = req.body;
  const user = await authService.oauthLoginWithCode({ code });
  const tokens = await tokenService.generateAuthTokens(user);
  res.send({ user, tokens });
});

const logout = catchAsync(async (req, res) => {
  await authService.logout(req.body.refreshToken);
  res.status(httpStatus.NO_CONTENT).send();
});

const refreshTokens = catchAsync(async (req, res) => {
  const tokens = await authService.refreshAuth(req.body.refreshToken);
  return ApiResponse.success(res, httpStatus.OK, 'Tokens refreshed successfully', tokens);
});

const forgotPassword = catchAsync(async (req, res) => {
  // const resetPasswordToken = await tokenService.generateResetPasswordToken(req.body.email);
  // await emailService.sendResetPasswordEmail(req.body.email, resetPasswordToken);
  res.status(httpStatus.NO_CONTENT).send();
});

const resetPassword = catchAsync(async (req, res) => {
  await authService.resetPassword(req.query.token, req.body.password);
  res.status(httpStatus.NO_CONTENT).send();
});

const sendVerificationEmail = catchAsync(async (req, res) => {
  // const verifyEmailToken = await tokenService.generateVerifyEmailToken(req.user);
  // await emailService.sendVerificationEmail(req.user.email, verifyEmailToken);
  res.status(httpStatus.NO_CONTENT).send();
});

const verifyEmail = catchAsync(async (req, res) => {
  await authService.verifyEmail(req.query.token);
  res.status(httpStatus.NO_CONTENT).send();
});

module.exports = {
  oauthConfig: catchAsync(async (req, res) => {
    if (!oauth.clientId || !oauth.clientSecret || !oauth.redirectUri) {
      throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, 'OAuth configuration is missing');
    }
    return ApiResponse.success(res, httpStatus.OK, 'OAuth configuration', {
      providerUrl: oauth.providerUrl,
      clientId: oauth.clientId,
      redirectUri: oauth.redirectUri,
    });
  }),
  register,
  login,
  oauthExchange,
  logout,
  refreshTokens,
  forgotPassword,
  resetPassword,
  sendVerificationEmail,
  verifyEmail,
};
