/**
 * Worker thread (Piscina) for heavy read-only reports, so their JavaScript work does not block the API event loop.
 *
 * Each worker has its own mongoose connection, made on the first task and reused by the next ones. A task never
 * throws across the thread boundary: errors come back serialized so the pool can rebuild the ApiError.
 */
const mongoose = require('mongoose');
const config = require('../config/config');
const { buildPosition, buildReport, buildSnapshot } = require('../modules/agingReport/agingReport.service');
const { buildGeneralLedger } = require('../modules/generalLedger/generalLedger.service');
const { pack, unpack, serializeError } = require('./transfer');

const TASKS = {
  agingSnapshot: ({ site, kind, options }) => buildSnapshot(site, kind, options),
  agingReport: ({ site, kind, options }) => buildReport(site, kind, options),
  agingPosition: ({ site, kind, options }) => buildPosition(site, kind, options),
  agingXlsx: ({ report, company }) => {
    // loaded on use: the Excel library would slow the start of the thread for every report
    // eslint-disable-next-line global-require
    const { toXlsx } = require('../modules/agingReport/agingReport.export');
    return toXlsx(report, company);
  },
  generalLedger: ({ filter }) => buildGeneralLedger(filter),
};

let connecting = null;
const connect = () => {
  if (!connecting) {
    mongoose.set('debug', config.mongoose.debug);
    connecting = mongoose
      .connect(config.mongoose.url, {
        ...config.mongoose.options,
        maxPoolSize: config.reportWorker.dbPoolSize,
        // the API process creates the indexes; doing it again for every model held the first report for seconds
        autoIndex: false,
        autoCreate: false,
      })
      .catch((error) => {
        connecting = null;
        throw error;
      });
  }
  return connecting;
};

const makeObjectId = (hex) => new mongoose.Types.ObjectId(hex);

/**
 * @param {{ task: string, args: Object }} message
 * @returns {Promise<{ ok: true, value: * } | { ok: false, error: Object }>}
 */
module.exports = async ({ task, args }) => {
  try {
    const run = TASKS[task];
    if (!run) throw new Error(`Unknown report worker task: ${task}`);
    await connect();
    const value = await run(unpack(args, makeObjectId));
    return { ok: true, value: pack(value) };
  } catch (error) {
    return { ok: false, error: serializeError(error) };
  }
};
