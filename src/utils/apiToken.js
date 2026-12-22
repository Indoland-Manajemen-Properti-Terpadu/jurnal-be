const net = require('net');
const crypto = require('crypto');
const httpStatus = require('http-status');
const ApiError = require('./ApiError');
const config = require('../config/config');
const logger = require('../config/logger');

const API_TOKEN_HEADER = 'x-api-token';
const API_SITE_HEADER = 'x-site-id';

// Routes (prefixes) that external apps (proapps) may reach with the API token.
// Everything else (users, access roles, backups, pending changes, ...) is JWT only.
const API_TOKEN_ROUTES =
  /^\/v[12]\/(contacts|products|product-categories|accounts|settings|sales|sale-payments|journal|tags|payment-methods|assets)(\/|$)/;

const normalizeIp = (ip = '') => (ip.startsWith('::ffff:') ? ip.slice(7) : ip);

const buildBlockList = (entries) => {
  const blockList = new net.BlockList();
  entries.forEach((entry) => {
    const [address, prefix] = entry.split('/');
    const type = net.isIPv6(address) ? 'ipv6' : 'ipv4';
    if (!net.isIP(address)) {
      logger.warn(`Ignoring invalid API_TOKEN_ALLOWED_IPS entry: ${entry}`);
      return;
    }
    if (prefix !== undefined) blockList.addSubnet(address, Number(prefix), type);
    else blockList.addAddress(address, type);
  });
  return blockList;
};

const allowedIps = buildBlockList(config.apiTokenAllowedIps);

const isIpAllowed = (ip) => {
  const normalized = normalizeIp(ip);
  if (config.apiTokenAllowedIps.length === 0) {
    // fail closed in production, open only for local development / tests
    return config.env !== 'production';
  }
  if (!net.isIP(normalized)) return false;
  return allowedIps.check(normalized, net.isIPv6(normalized) ? 'ipv6' : 'ipv4');
};

const isTokenValid = (token) => {
  if (!config.apiToken || typeof token !== 'string') return false;
  const a = Buffer.from(token);
  const b = Buffer.from(config.apiToken);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/**
 * Principal representing the external application. It is not a `superadmin`;
 * `menuAccess` only lets it through on the routes allowed by API_TOKEN_ROUTES.
 */
const buildApiPrincipal = (req) => ({
  id: 'api:proapps',
  role: 'api',
  isApiToken: true,
  mergedPermissions: [],
  siteId: req.headers[API_SITE_HEADER] || req.query.siteId,
});

/**
 * Verify the API token request (token + source IP). Returns an ApiError or null.
 */
const verifyApiTokenRequest = (req) => {
  if (!isIpAllowed(req.ip)) {
    logger.warn(`API token request rejected from IP ${req.ip}`);
    return new ApiError(httpStatus.FORBIDDEN, 'Forbidden');
  }
  if (!isTokenValid(req.headers[API_TOKEN_HEADER])) {
    return new ApiError(httpStatus.UNAUTHORIZED, 'Invalid API Token');
  }
  return null;
};

const isApiTokenRoute = (req) => {
  const path = (req.originalUrl || '').split('?')[0];
  return API_TOKEN_ROUTES.test(path) || (req.method === 'GET' && path === '/v1/users/proapps-access');
};

module.exports = {
  API_TOKEN_HEADER,
  API_SITE_HEADER,
  buildApiPrincipal,
  verifyApiTokenRequest,
  isApiTokenRoute,
};
