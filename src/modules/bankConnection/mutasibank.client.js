const httpStatus = require('http-status');
const config = require('../../config/config');
const ApiError = require('../../utils/ApiError');

const TIMEOUT_MS = 20000;

/**
 * Calls the Mutasibank API. The token goes raw in `Authorization` (no `Bearer`, unlike what the docs say).
 * Mutasibank errors come back as `{ error: true, message }`; they surface as 502 so the user is not told to relogin.
 */
const request = async (method, path, body) => {
  if (!config.mutasibank.apiKey) {
    throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, 'Mutasibank API key is not configured');
  }
  let res;
  try {
    res = await fetch(`${config.mutasibank.apiUrl}${path}`, {
      method,
      headers: { Authorization: config.mutasibank.apiKey, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new ApiError(httpStatus.BAD_GATEWAY, 'Mutasibank is unreachable');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    throw new ApiError(httpStatus.BAD_GATEWAY, json.message || `Mutasibank error (${res.status})`);
  }
  return json.data;
};

module.exports = {
  listBanks: () => request('GET', '/list_bank'),
  listAccounts: () => request('GET', '/accounts'),
  getAccount: (id) => request('GET', `/account/${encodeURIComponent(id)}`),
  createAccount: (payload) => request('POST', '/account/create', payload),
  deleteAccount: (id) => request('DELETE', `/account/${encodeURIComponent(id)}`),
  getLog: (id) => request('GET', `/log_bot/${encodeURIComponent(id)}`),
  rerun: (id) => request('GET', `/rerun/${encodeURIComponent(id)}`),
  inputToken: (id, payload) => request('POST', `/input_token/${encodeURIComponent(id)}`, payload),
  getStatements: (id, dateFrom, dateTo) =>
    request('POST', `/statements/${encodeURIComponent(id)}`, { date_from: dateFrom, date_to: dateTo }),
};
