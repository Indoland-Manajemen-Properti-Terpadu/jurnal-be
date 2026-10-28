const https = require('https');
const crypto = require('crypto');
const httpStatus = require('http-status');
const config = require('../config/config');
const tokenService = require('./token.service');
const userService = require('./user.service');
const siteService = require('./site.service');
const { Token } = require('../models');
const ApiError = require('../utils/ApiError');
const { tokenTypes } = require('../config/tokens');
const logger = require('../config/logger');

const OAUTH_PASSWORD_STRENGTH_SUFFIX = 'A1';

const requestJson = ({ url, method = 'GET', headers = {}, body }) => {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:') {
      reject(new ApiError(httpStatus.BAD_REQUEST, 'OAuth provider URL must use HTTPS'));
      return;
    }

    const options = {
      protocol: parsedUrl.protocol,
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method,
      headers,
    };

    const req = https.request(options, (res) => {
      const chunks = [];

      res.on('data', (chunk) => {
        chunks.push(chunk);
      });

      res.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let parsedBody = null;

        if (rawBody) {
          try {
            parsedBody = JSON.parse(rawBody);
          } catch (error) {
            parsedBody = null;
          }
        }

        resolve({
          statusCode: res.statusCode,
          body: parsedBody,
        });
      });
    });

    req.on('error', reject);

    if (body) {
      req.write(body);
    }

    req.end();
  });
};

/**
 * Login with username and password
 * @param {string} email
 * @param {string} password
 * @returns {Promise<User>}
 */
const loginUserWithEmailAndPassword = async (email, password) => {
  const user = await userService.getUserByEmail(email);
  if (!user || !(await user.isPasswordMatch(password))) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Incorrect email or password');
  }
  if (user.isActive === false) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Account is disabled');
  }
  return user;
};

/**
 * Logout
 * @param {string} refreshToken
 * @returns {Promise}
 */
const logout = async (refreshToken) => {
  const refreshTokenDoc = await Token.findOne({ token: refreshToken, type: tokenTypes.REFRESH, blacklisted: false });
  if (!refreshTokenDoc) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Not found');
  }
  await refreshTokenDoc.remove();
};

/**
 * Refresh auth tokens
 * @param {string} refreshToken
 * @returns {Promise<Object>}
 */
const refreshAuth = async (refreshToken) => {
  try {
    const refreshTokenDoc = await tokenService.verifyToken(refreshToken, tokenTypes.REFRESH);
    const user = await userService.getUserById(refreshTokenDoc.user);
    if (!user || user.isActive === false) {
      throw new Error();
    }
    const tokens = await tokenService.generateAuthTokens(user);
    // rotate: the used refresh token cannot be replayed
    await Token.deleteOne({ _id: refreshTokenDoc._id });
    return tokens;
  } catch (error) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Please authenticate');
  }
};

const oauthLoginWithCode = async ({ code }) => {
  if (!config.oauth.clientId || !config.oauth.clientSecret || !config.oauth.redirectUri) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'OAuth configuration is missing');
  }

  const tokenUrl = `${config.oauth.providerUrl}/oauth/token`;
  const tokenPayload = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.oauth.clientId,
    client_secret: config.oauth.clientSecret,
    redirect_uri: config.oauth.redirectUri,
    code,
  }).toString();

  let tokenResponse;
  try {
    tokenResponse = await requestJson({
      url: tokenUrl,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(tokenPayload),
      },
      body: tokenPayload,
    });
  } catch (error) {
    logger.error(`OAuth token request error: ${error.message}`);
    throw new ApiError(httpStatus.BAD_GATEWAY, 'OAuth provider is unreachable');
  }

  if (tokenResponse.statusCode >= 400 || !tokenResponse.body || !tokenResponse.body.access_token) {
    logger.error(`
      OAuth token exchange failed (${tokenResponse.statusCode || 'unknown'}). Response: ${JSON.stringify(
      tokenResponse.body
    )}`);

    throw new ApiError(
      httpStatus.UNAUTHORIZED,
      `OAuth authorization code exchange failed (${tokenResponse.statusCode || 'unknown'})`
    );
  }

  logger.info(`OAuth token exchange successful, token: ${tokenResponse.body.access_token}`);

  let oauthUserResponse;
  try {
    oauthUserResponse = await requestJson({
      url: `${config.oauth.providerUrl}/api/user`,
      method: 'GET',
      headers: {
        Authorization: `Bearer ${tokenResponse.body.access_token}`,
        Accept: 'application/json',
      },
    });
  } catch (error) {
    logger.error(`OAuth user request error: ${error.message}`);
    throw new ApiError(httpStatus.BAD_GATEWAY, 'OAuth provider is unreachable');
  }

  const oauthUser = oauthUserResponse.body;
  if (oauthUserResponse.statusCode >= 400 || !oauthUser || !oauthUser.id) {
    logger.error(`Unable to fetch OAuth user (${oauthUserResponse.statusCode || 'unknown'})`);
    throw new ApiError(httpStatus.UNAUTHORIZED, `Unable to fetch OAuth user (${oauthUserResponse.statusCode || 'unknown'})`);
  }

  // Resolve the local Site document via the external_site_id stored on the
  // Site model, so that the local MongoDB ObjectId is used for user linkage.
  const localSite = await siteService.getSiteByExternalSiteId(oauthUser.id_site || null);
  if (!localSite) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Site not registered');
  }

  const generatedPassword = `${crypto.randomBytes(16).toString('hex')}${OAUTH_PASSWORD_STRENGTH_SUFFIX}`;

  const user = await userService.upsertOAuthUser({
    externalUserId: String(oauthUser.id),
    externalSiteId: String(oauthUser.id_site),
    site: localSite.id,
    name: oauthUser.name,
    email: oauthUser.email,
    password: generatedPassword,
  });
  if (user.isActive === false) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Account is disabled');
  }
  return user;
};

/**
 * Reset password
 * @param {string} resetPasswordToken
 * @param {string} newPassword
 * @returns {Promise}
 */
const resetPassword = async (resetPasswordToken, newPassword) => {
  try {
    const resetPasswordTokenDoc = await tokenService.verifyToken(resetPasswordToken, tokenTypes.RESET_PASSWORD);
    const user = await userService.getUserById(resetPasswordTokenDoc.user);
    if (!user) {
      throw new Error();
    }
    await userService.updateUserById(user.id, { password: newPassword });
    await Token.deleteMany({ user: user.id, type: tokenTypes.RESET_PASSWORD });
  } catch (error) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Password reset failed');
  }
};

/**
 * Verify email
 * @param {string} verifyEmailToken
 * @returns {Promise}
 */
const verifyEmail = async (verifyEmailToken) => {
  try {
    const verifyEmailTokenDoc = await tokenService.verifyToken(verifyEmailToken, tokenTypes.VERIFY_EMAIL);
    const user = await userService.getUserById(verifyEmailTokenDoc.user);
    if (!user) {
      throw new Error();
    }
    await Token.deleteMany({ user: user.id, type: tokenTypes.VERIFY_EMAIL });
    await userService.updateUserById(user.id, { isEmailVerified: true });
  } catch (error) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Email verification failed');
  }
};

module.exports = {
  loginUserWithEmailAndPassword,
  logout,
  refreshAuth,
  oauthLoginWithCode,
  resetPassword,
  verifyEmail,
};
