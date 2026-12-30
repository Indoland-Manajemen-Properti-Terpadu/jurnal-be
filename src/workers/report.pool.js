/**
 * Pool of report worker threads (Piscina). `run` sends a task to the pool, or runs it inline when the pool is
 * disabled (REPORT_WORKER_THREADS=0, the test environment) or when called from a worker thread itself.
 */
const path = require('path');
const { isMainThread } = require('worker_threads');
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Piscina } = require('piscina');
const config = require('../config/config');
const logger = require('../config/logger');
const ApiError = require('../utils/ApiError');
const { pack, unpack, deserializeError } = require('./transfer');

let pool = null;

const settings = () => config.reportWorker || { threads: 0 };
const isEnabled = () => isMainThread && settings().threads > 0;

const getPool = () => {
  if (!pool) {
    const { threads, concurrency, maxQueue, idleTimeoutMs, maxOldGenerationSizeMb } = settings();
    pool = new Piscina({
      filename: path.join(__dirname, 'report.worker.js'),
      minThreads: 0,
      maxThreads: threads,
      concurrentTasksPerWorker: concurrency,
      maxQueue,
      idleTimeout: idleTimeoutMs,
      ...(maxOldGenerationSizeMb ? { resourceLimits: { maxOldGenerationSizeMb } } : {}),
    });
    pool.on('error', (error) => logger.error(`Report worker error: ${error.message}`));
    logger.info(`Report worker pool ready: ${threads} thread(s), ${concurrency} task(s) per thread`);
  }
  return pool;
};

const busyError = () =>
  new ApiError(
    httpStatus.SERVICE_UNAVAILABLE,
    'Server sedang memproses banyak laporan. Silakan coba lagi beberapa saat lagi.'
  );

const makeObjectId = (hex) => new mongoose.Types.ObjectId(hex);

/**
 * Run a report task in the worker pool.
 * @param {string} task task name known by report.worker.js
 * @param {Object} args task arguments (plain data: strings, numbers, dates, ObjectIds, arrays, objects)
 * @param {Function} inline runs the same task on this thread; used when the pool is disabled
 * @returns {Promise<*>} the task result, as inline would return it
 */
const run = async (task, args, inline) => {
  if (!isEnabled()) return inline();
  const workers = getPool();
  const { maxQueue, timeoutMs } = settings();
  if (workers.queueSize >= maxQueue) throw busyError();

  const startedAt = Date.now();
  const signal = AbortSignal.timeout(timeoutMs);
  let result;
  try {
    result = await workers.run({ task, args: pack(args) }, { signal });
  } catch (error) {
    if (signal.aborted || (error && error.name === 'AbortError')) {
      logger.warn(`Report worker task ${task} stopped after ${timeoutMs} ms`);
      throw new ApiError(
        httpStatus.SERVICE_UNAVAILABLE,
        'Laporan terlalu lama diproses. Persempit filter (periode atau akun) lalu coba lagi.'
      );
    }
    if (error && /queue is at limit/i.test(error.message || '')) throw busyError();
    logger.error(`Report worker task ${task} failed: ${error && error.message}`);
    throw error;
  }
  const elapsed = Date.now() - startedAt;
  if (elapsed > 10000) logger.warn(`Report worker task ${task} took ${elapsed} ms`);
  if (!result.ok) throw deserializeError(result.error, ApiError);
  return unpack(result.value, makeObjectId);
};

/**
 * Stop the worker threads (graceful shutdown).
 * @returns {Promise<void>}
 */
const destroy = async () => {
  if (!pool) return;
  const closing = pool;
  pool = null;
  await closing.destroy();
};

module.exports = { run, destroy, isEnabled };
