const config = require('../../config/config');
const logger = require('../../config/logger');

/**
 * Call proapps. Best effort: it never throws, so a proapps outage cannot roll back an accounting change that
 * already committed. `status` is 0 when the request never got an answer.
 * @param {string} siteId - this app's site id, which proapps maps to its tenant
 * @param {string} method
 * @param {string} path - below /accounting
 * @param {Object} body
 * @returns {Promise<{ok: boolean, status: number, data: Object|null, error: string|null}>}
 */
const call = async (siteId, method, path, body) => {
  const { apiUrl, apiToken } = config.proapps;
  if (!apiUrl || !apiToken) {
    return { ok: false, status: 0, data: null, error: 'PROAPPS_API_URL / PROAPPS_API_TOKEN not configured' };
  }

  try {
    const response = await fetch(`${apiUrl.replace(/\/$/, '')}/accounting${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-api-token': apiToken,
        'x-site-id': String(siteId),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = data && data.meta && data.meta.message ? `: ${data.meta.message}` : '';
      return { ok: false, status: response.status, data, error: `proapps responded ${response.status}${detail}` };
    }
    return { ok: true, status: response.status, data, error: null };
  } catch (error) {
    logger.warn(`proapps call ${method} ${path} failed: ${error.message}`);
    return { ok: false, status: 0, data: null, error: error.message };
  }
};

// proapps ids are numbers; an asset that never reached proapps still carries a local id and must not be sent
const notInProapps = { ok: false, status: 0, data: null, error: 'Aset belum dibuat di Proapps' };
const inProapps = (externalId) => /^\d+$/.test(String(externalId));

const notifyStatus = (siteId, externalId, body) =>
  inProapps(externalId) ? call(siteId, 'POST', `/assets/${externalId}/status`, body) : Promise.resolve(notInProapps);

const createAsset = (siteId, body) => call(siteId, 'POST', '/assets', body);

const updateAsset = (siteId, externalId, body) =>
  inProapps(externalId) ? call(siteId, 'PUT', `/assets/${externalId}`, body) : Promise.resolve(notInProapps);

// before an asset is deleted here, proapps says whether it has no activity there (inspections, tickets)
const checkDeletable = (siteId, externalId) =>
  inProapps(externalId) ? call(siteId, 'GET', `/assets/${externalId}/deletable`) : Promise.resolve(notInProapps);

// proapps archives its side of a deleted asset
const removeAsset = (siteId, externalId, body) =>
  inProapps(externalId) ? call(siteId, 'DELETE', `/assets/${externalId}`, body) : Promise.resolve(notInProapps);

module.exports = { notifyStatus, createAsset, updateAsset, checkDeletable, removeAsset, inProapps };
