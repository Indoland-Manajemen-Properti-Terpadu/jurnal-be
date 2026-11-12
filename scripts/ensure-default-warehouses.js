/* eslint-disable no-console */
/**
 * Create the default warehouse (`Gudang Utama`) for every site that has no warehouse yet. Documents that move stock
 * also create it on first use, so this is only needed to see the warehouse in the list before that.
 *
 *   npm run stock:default-warehouses                      dry run: lists the sites, changes nothing
 *   npm run stock:default-warehouses -- --apply           creates the warehouses
 *   npm run stock:default-warehouses -- --site=<siteId>   only one site
 *
 * Safe to run again: a site that already has a warehouse is left alone.
 */
process.env.SKIP_MIGRATION_ON_IMPORT = '1';
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { Site } = require('../src/models');
const { Warehouse } = require('../src/modules/warehouse/warehouse.model');
const warehouseService = require('../src/modules/warehouse/warehouse.service');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const siteArg = args.find((arg) => arg.startsWith('--site='));

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(async () => {
    console.log('database:', mongoose.connection.db.databaseName);
    const filter = siteArg ? { _id: siteArg.split('=')[1] } : {};
    const sites = await Site.find(filter);
    let missing = 0;
    // eslint-disable-next-line no-restricted-syntax
    for (const site of sites) {
      // eslint-disable-next-line no-await-in-loop
      const has = await Warehouse.findOne({ site: site._id });
      if (!has) {
        missing += 1;
        console.log(`${apply ? 'create' : 'would create'}: ${site.name} (${site.id})`);
        // eslint-disable-next-line no-await-in-loop
        if (apply) await warehouseService.ensureDefaultWarehouse(site._id);
      }
    }
    console.log(
      apply
        ? `Done: ${missing} warehouse(s) created, ${sites.length - missing} site(s) already had one.`
        : `Dry run: ${missing} site(s) have no warehouse. Use --apply.`
    );
    await mongoose.disconnect();
  })
  .catch((err) => {
    console.error('Failed:', err.message);
    process.exit(1);
  });
