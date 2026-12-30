/**
 * Moving values between the main thread and a worker thread (structured clone) without losing what clone drops.
 *
 * Structured clone keeps Date, Map, Set, Buffer and plain objects, but turns a BSON ObjectId into an empty object
 * and an ApiError into a plain Error without its statusCode. `pack` marks ObjectIds before the clone and `unpack`
 * revives them after it, so code on the other side sees the same values as when it ran inline. Pure: no mongoose
 * here, the ObjectId constructor is passed in (Jest 26 cannot load mongoose on Node 26).
 */

const OBJECT_ID_KEY = '$__objectId';

const isObjectId = (value) =>
  Boolean(value) &&
  typeof value === 'object' &&
  (value._bsontype === 'ObjectId' || value._bsontype === 'ObjectID') &&
  typeof value.toHexString === 'function';

// by tag, not instanceof: values made by the deserializer can come from another realm (e.g. a Jest context)
const tagOf = (value) => Object.prototype.toString.call(value);
const keepsAsIs = (value) => ['[object Date]', '[object RegExp]'].includes(tagOf(value)) || ArrayBuffer.isView(value);

const walk = (value, visit, memo) => {
  if (value === null || typeof value !== 'object' || keepsAsIs(value)) return value;
  const replaced = visit(value);
  if (replaced !== undefined) return replaced;
  // shared references stay shared and cycles end, as with structured clone
  if (memo.has(value)) return memo.get(value);
  let out;
  if (Array.isArray(value)) {
    out = [];
    memo.set(value, out);
    value.forEach((item) => out.push(walk(item, visit, memo)));
  } else if (tagOf(value) === '[object Map]') {
    out = new Map();
    memo.set(value, out);
    value.forEach((item, key) => out.set(walk(key, visit, memo), walk(item, visit, memo)));
  } else if (tagOf(value) === '[object Set]') {
    out = new Set();
    memo.set(value, out);
    value.forEach((item) => out.add(walk(item, visit, memo)));
  } else {
    out = {};
    memo.set(value, out);
    Object.keys(value).forEach((key) => {
      out[key] = walk(value[key], visit, memo);
    });
  }
  return out;
};

/**
 * Prepare a value to be posted to another thread.
 * @param {*} value
 * @returns {*} copy with every ObjectId replaced by a marker
 */
const pack = (value) =>
  walk(value, (node) => (isObjectId(node) ? { [OBJECT_ID_KEY]: node.toHexString() } : undefined), new Map());

const isMarker = (node) => {
  const keys = Object.keys(node);
  return keys.length === 1 && keys[0] === OBJECT_ID_KEY && typeof node[OBJECT_ID_KEY] === 'string';
};

/**
 * Revive a value received from another thread.
 * @param {*} value
 * @param {(hex: string) => *} makeObjectId builds an ObjectId from its hex string
 * @returns {*}
 */
const unpack = (value, makeObjectId) =>
  walk(value, (node) => (isMarker(node) ? makeObjectId(node[OBJECT_ID_KEY]) : undefined), new Map());

/**
 * Plain object of an error, keeping the ApiError fields the error middleware reads.
 * @param {Error} error
 * @returns {Object}
 */
const serializeError = (error) => ({
  name: error && error.name,
  message: error && error.message,
  stack: error && error.stack,
  code: error && error.code,
  statusCode: error && error.statusCode,
  isOperational: error && error.isOperational,
  data: error && error.data,
});

/**
 * Rebuild an error serialized by `serializeError`: an ApiError when it carried a statusCode, otherwise an Error.
 * @param {Object} payload
 * @param {Function} ApiErrorClass the ApiError class (passed in to keep this file pure)
 * @returns {Error}
 */
const deserializeError = (payload, ApiErrorClass) => {
  const info = payload || {};
  if (info.statusCode) {
    const third = info.data !== undefined ? info.data : info.isOperational !== false;
    return new ApiErrorClass(info.statusCode, info.message, third, info.stack);
  }
  const error = new Error(info.message);
  if (info.name) error.name = info.name;
  if (info.stack) error.stack = info.stack;
  if (info.code !== undefined) error.code = info.code;
  return error;
};

module.exports = { OBJECT_ID_KEY, isObjectId, pack, unpack, serializeError, deserializeError };
