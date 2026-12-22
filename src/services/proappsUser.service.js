const httpStatus = require('http-status');
const config = require('../config/config');
const { Site } = require('../models');
const ApiError = require('../utils/ApiError');

/**
 * Read identities exclusively through the current company's mapped ProApps connection.
 * @param {string} siteId
 * @param {Object} query
 * @returns {Promise<Object>}
 */
const listUsers = async (siteId, query = {}) => {
  const site = await Site.findById(siteId);
  if (!site || !site.external_site_id) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Site belum terhubung dengan ProApps');
  }
  if (!config.proapps.apiUrl || !config.proapps.apiToken) {
    throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, 'Koneksi ProApps belum dikonfigurasi');
  }

  const url = new URL(`${config.proapps.apiUrl.replace(/\/$/, '')}/accounting/users`);
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  });

  let response;
  let body;
  try {
    response = await fetch(url, {
      headers: { accept: 'application/json', 'x-api-token': config.proapps.apiToken, 'x-site-id': String(siteId) },
      signal: AbortSignal.timeout(10000),
    });
    body = await response.json();
  } catch (error) {
    throw new ApiError(httpStatus.BAD_GATEWAY, 'Daftar pengguna ProApps tidak dapat dimuat. Silakan coba lagi.');
  }

  const page = body && body.data;
  if (!response.ok || !page || !Array.isArray(page.data)) {
    throw new ApiError(httpStatus.BAD_GATEWAY, 'Daftar pengguna ProApps tidak dapat dimuat. Silakan coba lagi.');
  }

  if (page.data.some((user) => String(user.id_site) !== String(site.external_site_id))) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Pengguna ProApps harus berasal dari perusahaan yang sama');
  }

  return {
    results: page.data.map((user) => ({ id: String(user.id), name: user.name, email: user.email })),
    page: page.current_page,
    limit: page.per_page,
    totalPages: page.last_page,
    totalResults: page.total,
    externalSiteId: String(site.external_site_id),
  };
};

/**
 * Resolve a selected identity on the server, ignoring client-supplied profile data.
 * @param {string} siteId
 * @param {string} userId
 * @returns {Promise<Object>}
 */
const getIdentity = async (siteId, userId) => {
  const page = await listUsers(siteId, { user_id: userId, limit: 1 });
  const user = page.results.find((item) => item.id === String(userId));
  if (!user || !user.name || !user.email) {
    throw new ApiError(httpStatus.UNPROCESSABLE_ENTITY, 'Pengguna ProApps tidak ditemukan di perusahaan ini');
  }

  return { ...user, externalSiteId: page.externalSiteId };
};

module.exports = { listUsers, getIdentity };
