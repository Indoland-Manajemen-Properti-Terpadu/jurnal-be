const httpStatus = require('http-status');
const { JournalAuditLog } = require('./journalAuditLog.model');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { API_ACTOR } = require('../../constant/actor');

/**
 * Write an audit log entry for a journal action (fire-and-forget safe)
 * @param {Object} params
 * @param {string} params.action - 'CREATE' | 'DELETE' | 'IMPORT'
 * @param {string} [params.journal] - journalTransaction._id
 * @param {string} params.site
 * @param {string} [params.performedBy] - user._id
 * @param {Object} [params.snapshot] - data snapshot at action time
 * @param {Object} [params.meta] - extra metadata (ip, user-agent, etc.)
 * @returns {Promise<void>}
 */
module.exports.writeAuditLog = async ({
  action,
  journal = null,
  site,
  performedBy = null,
  snapshot = null,
  meta = null,
}) => {
  try {
    await JournalAuditLog.create({
      action,
      journal,
      site,
      performedBy,
      performedByModel: performedBy === API_ACTOR ? null : 'User',
      snapshot,
      meta,
    });
  } catch (err) {
    // Fire-and-forget: Log failure does NOT propagate to parent transaction
    logger.error('Failed to write journal audit log', { err: err.message, action, journal, site });
  }
};

/**
 * Get paginated audit logs for a site
 * @param {Object} filter
 * @param {Object} options
 * @returns {Promise<QueryResult>}
 */
module.exports.getAuditLogs = async (filter, options) => {
  const data = await JournalAuditLog.paginate(filter, {
    ...options,
    populate: [
      { path: 'journal', select: 'transactionNumber transactionDate', options: { autopopulate: false } },
      { path: 'performedBy', select: 'name email accessRole', options: { autopopulate: false } },
    ],
    lean: true,
  });

  return data;
};

/**
 * Get a single audit log by ID
 * @param {string} id
 * @param {string} site
 * @returns {Promise<JournalAuditLog>}
 */
module.exports.getAuditLogDetail = async (id, site) => {
  const log = await JournalAuditLog.findOne({ _id: id, site })
    .populate({ path: 'journal', select: 'transactionNumber transactionDate', options: { autopopulate: false } })
    .populate({ path: 'performedBy', select: 'name email accessRole', options: { autopopulate: false } });

  if (!log) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Audit log tidak ditemukan');
  }
  return log;
};
