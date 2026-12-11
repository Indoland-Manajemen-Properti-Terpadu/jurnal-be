const moment = require('moment-timezone');
const logger = require('../../config/logger');
const pendingChangeService = require('./pendingChange.service');

const APP_TIMEZONE = 'Asia/Jakarta';
let schedulerInterval = null;
let lastProcessedMinute = null;

/**
 * Single tick of the scheduler checking if any pending changes are scheduled for the current minute
 */
const runSchedulerTick = async () => {
  try {
    const now = moment().tz(APP_TIMEZONE);
    const currentMinute = now.format('YYYY-MM-DD HH:mm');
    if (lastProcessedMinute === currentMinute) {
      return;
    }
    lastProcessedMinute = currentMinute;

    const currentTimeStr = now.format('HH:mm');
    await pendingChangeService.processScheduledAutoApproveForTime(currentTimeStr);
  } catch (error) {
    logger.error(`Error in pending change scheduler tick: ${error.message}`);
  }
};

/**
 * Start the background scheduler
 */
const startPendingChangeScheduler = () => {
  if (process.env.NODE_ENV === 'test') {
    return;
  }

  if (schedulerInterval) {
    return;
  }

  logger.info('Starting Pending Change auto-approve scheduler');
  // Check every 30 seconds to ensure we do not miss a minute boundary
  schedulerInterval = setInterval(runSchedulerTick, 30000);
};

/**
 * Stop the background scheduler
 */
const stopPendingChangeScheduler = () => {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
    logger.info('Stopped Pending Change auto-approve scheduler');
  }
};

module.exports = {
  startPendingChangeScheduler,
  stopPendingChangeScheduler,
  runSchedulerTick,
};
