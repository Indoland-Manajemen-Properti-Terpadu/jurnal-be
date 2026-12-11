const crypto = require('crypto');
const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const logger = require('../config/logger');
const { IdempotencyKey } = require('../models/idempotencyKey.model');

const HEADER = 'Idempotency-Key';
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

const hashRequest = (req) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify({ method: req.method, path: req.originalUrl.split('?')[0], body: req.body || {} }))
    .digest('hex');

const parseBody = (body) => {
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body);
  } catch (e) {
    return body;
  }
};

/**
 * Make a request safe to retry: the first response sent with an `Idempotency-Key` header is stored and
 * returned again for the same key (per user) within 24 hours, without running the handler twice.
 * Place it after `auth()` and after the body is parsed/validated.
 *
 * @param {Object} [options]
 * @param {boolean} [options.required=true] - reject requests without the header
 */
const idempotency =
  ({ required = true } = {}) =>
  async (req, res, next) => {
    const key = req.get(HEADER);
    if (!key) {
      return required ? next(new ApiError(httpStatus.BAD_REQUEST, `Header ${HEADER} wajib diisi`)) : next();
    }
    if (!KEY_PATTERN.test(key)) {
      return next(new ApiError(httpStatus.BAD_REQUEST, `Header ${HEADER} tidak valid (8-100 karakter, huruf/angka/-/_)`));
    }

    const identity = { site: (req.site && req.site.id) || null, user: (req.user && req.user.id) || null, key };
    const requestHash = hashRequest(req);

    try {
      await IdempotencyKey.create({ ...identity, requestHash });
    } catch (error) {
      if (error.code !== 11000) return next(error);
      const existing = await IdempotencyKey.findOne(identity);
      if (!existing) return next(new ApiError(httpStatus.CONFLICT, 'Permintaan dengan key yang sama sedang diproses'));
      if (existing.requestHash !== requestHash) {
        return next(
          new ApiError(httpStatus.UNPROCESSABLE_ENTITY, `${HEADER} sudah dipakai untuk permintaan yang berbeda`, {
            errorCode: 'IDEMPOTENCY_KEY_REUSED',
          })
        );
      }
      if (existing.status !== 'COMPLETED') {
        return next(new ApiError(httpStatus.CONFLICT, 'Permintaan dengan key yang sama sedang diproses'));
      }
      res.set('Idempotent-Replayed', 'true');
      return res.status(existing.statusCode).send(existing.responseBody);
    }

    let responseBody;
    const send = res.send.bind(res);
    res.send = (body) => {
      // `res.json` calls `send` again with the serialised string; keep the first (object) payload
      if (responseBody === undefined) responseBody = parseBody(body);
      return send(body);
    };

    res.on('finish', () => {
      // server errors may be retried with the same key; everything else is replayed
      const done =
        res.statusCode >= 500
          ? IdempotencyKey.deleteOne(identity)
          : IdempotencyKey.updateOne(identity, { status: 'COMPLETED', statusCode: res.statusCode, responseBody });
      done.catch((error) => logger.error(`Failed to store idempotent response: ${error.message}`));
    });
    res.on('close', () => {
      // connection dropped before a response: release the key so the client can retry
      if (!res.writableFinished) {
        IdempotencyKey.deleteOne({ ...identity, status: 'IN_PROGRESS' }).catch((error) =>
          logger.error(`Failed to release idempotency key: ${error.message}`)
        );
      }
    });

    return next();
  };

module.exports = idempotency;
