/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax */
/**
 * Send the current status of every active or disposed asset to proapps again. Use it after status calls failed
 * (fetch failed, wrong token) and left proapps behind. Sending the same status twice changes nothing in proapps.
 *
 *   node scripts/resync-proapps-status.js                      dry run: lists the assets, sends nothing
 *   node scripts/resync-proapps-status.js --apply              sends the status and records the result
 *   node scripts/resync-proapps-status.js --site=<siteId>      only one site
 */
const mongoose = require('mongoose');
const moment = require('moment');
const config = require('../src/config/config');
require('../src/modules/tag/tag.model'); // Asset autopopulates tags, so the Tag model must be registered
const { Asset } = require('../src/modules/asset/asset.model');
const proappsClient = require('../src/modules/asset/proapps.client');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const siteArg = args.find((arg) => arg.startsWith('--site='));

const payloadOf = (asset) =>
  asset.status === 'disposed'
    ? { status: 'disposed', disposalDate: moment(asset.disposalDate).format('YYYY-MM-DD') }
    : { status: 'active' };

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(async () => {
    const filter = { deleted: false, status: { $in: ['active', 'disposed'] } };
    if (siteArg) filter.site = new mongoose.Types.ObjectId(siteArg.split('=')[1]);
    const assets = await Asset.find(filter);

    let sent = 0;
    let failed = 0;
    for (const asset of assets) {
      const body = payloadOf(asset);
      const line = `${asset.site} ${asset.code} (proapps id ${asset.externalId}) -> ${body.status}`;
      if (!apply) {
        console.log(`would send: ${line}`);
      } else {
        const result = await proappsClient.notifyStatus(asset.site, asset.externalId, body);
        asset.proappsSyncedAt = result.ok ? new Date() : asset.proappsSyncedAt;
        asset.proappsSyncError = result.error;
        await asset.save();
        console.log(`${result.ok ? 'ok    ' : 'FAILED'}: ${line}${result.error ? ` | ${result.error}` : ''}`);
        if (result.ok) sent += 1;
        else failed += 1;
      }
    }
    console.log(
      apply
        ? `Done: ${sent} sent, ${failed} failed.`
        : `Dry run: ${assets.length} asset(s) would be sent. Use --apply.`
    );
    process.exit(failed ? 1 : 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
