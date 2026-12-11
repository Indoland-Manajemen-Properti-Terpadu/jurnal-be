/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax */
/**
 * Send the current status of every active or disposed asset to proapps again. Use it after calls failed
 * (fetch failed, wrong token) and left proapps behind. An asset that never reached proapps is created there first.
 * Sending the same status twice changes nothing in proapps.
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
const assetService = require('../src/modules/asset/asset.service');
const proappsClient = require('../src/modules/asset/proapps.client');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const siteArg = args.find((arg) => arg.startsWith('--site='));

const proappsPayload = (asset) => ({
  code: asset.code,
  name: asset.name,
  categoryCode: asset.categoryCode,
  categoryName: asset.categoryName,
  acquisitionDate: moment(asset.acquisitionDate).format('YYYY-MM-DD'),
  acquisitionCost: asset.acquisitionCost,
  notes: asset.notes,
});

const payloadOf = (asset) =>
  asset.status === 'disposed' ? assetService.disposedPayload(asset.site, asset) : { status: asset.status };

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(async () => {
    // active/disposed ones, plus any asset proapps never received (its id is still the local ObjectId)
    const filter = {
      deleted: false,
      $or: [{ status: { $in: ['active', 'disposed'] } }, { source: 'jurnal', externalId: { $not: /^\d+$/ } }],
    };
    if (siteArg) filter.site = new mongoose.Types.ObjectId(siteArg.split('=')[1]);
    const assets = await Asset.find(filter);

    let sent = 0;
    let failed = 0;
    for (const asset of assets) {
      const body = await payloadOf(asset);
      const missing = !/^\d+$/.test(String(asset.externalId));
      const line = `${asset.site} ${asset.code} (proapps id ${asset.externalId}) -> ${body.status}`;
      if (!apply) {
        console.log(`would ${missing ? 'create in proapps, then ' : ''}send: ${line}`);
      } else {
        if (missing) {
          // proapps finds the asset by accountingAssetId, so repeating this never creates a duplicate
          const created = await proappsClient.createAsset(asset.site, {
            accountingAssetId: String(asset._id),
            ...proappsPayload(asset),
          });
          if (created.ok) {
            asset.externalId = String(created.data.data.externalId);
          } else {
            asset.proappsSyncError = created.error;
            await asset.save();
            console.log(`FAILED: ${line} | create: ${created.error}`);
            failed += 1;
            continue;
          }
        }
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
