const moment = require('moment-timezone');
const logger = require('../../config/logger');
const { Asset } = require('./asset.model');
const assetService = require('./asset.service');

const APP_TIMEZONE = 'Asia/Jakarta';
const RUN_AT = '01:30';
let schedulerInterval = null;
let lastRunDay = null;

/**
 * Once a day (after RUN_AT, Jakarta time) book the depreciation of last month for every site. It is safe to run
 * more than once: a booked month is never booked twice. An asset that is behind by many months (acquired long ago,
 * depreciation started in the past) is caught up in full, one journal per month dated on that month's last day.
 */
const runDepreciationTick = async () => {
  try {
    // not tied to the daily run: an asset that did not reach proapps is retried at every tick
    const synced = await assetService.retryProappsSync();
    if (synced > 0) logger.info(`Sinkron proapps: ${synced} aset terkirim ulang`);
  } catch (error) {
    logger.error(`Error retrying proapps sync: ${error.message}`);
  }
  try {
    const now = moment().tz(APP_TIMEZONE);
    const today = now.format('YYYY-MM-DD');
    if (now.format('HH:mm') < RUN_AT || lastRunDay === today) return;
    lastRunDay = today;

    const sites = await Asset.distinct('site', { status: 'active', deleted: false });
    // site after site: each run opens its own transactions
    await sites.reduce(
      (previous, site) =>
        previous.then(async () => {
          const result = await assetService.postDepreciation(site, {}, null);
          if (result.months > 0 || result.failed.length > 0) {
            logger.info(
              `Penyusutan aset site ${site}: ${result.months} bulan dibukukan (${result.assets} aset), ${result.failed.length} gagal`
            );
          }
          result.failed.forEach((f) => logger.warn(`Penyusutan ${f.code} gagal: ${f.message}`));
        }),
      Promise.resolve()
    );
  } catch (error) {
    logger.error(`Error in asset depreciation scheduler tick: ${error.message}`);
  }
};

const startAssetDepreciationScheduler = () => {
  if (process.env.NODE_ENV === 'test' || process.env.ASSET_DEPRECIATION_AUTO === 'false') return;
  if (schedulerInterval) return;
  logger.info('Starting asset depreciation scheduler');
  // checked every 10 minutes: the run is once per day, so a restart or a slow tick does not skip a day
  schedulerInterval = setInterval(runDepreciationTick, 10 * 60 * 1000);
  runDepreciationTick();
};

const stopAssetDepreciationScheduler = () => {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
  }
};

module.exports = { startAssetDepreciationScheduler, stopAssetDepreciationScheduler, runDepreciationTick };
