/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const mongoose = require('mongoose');
const { Site } = require('../site.model');
const { siteService } = require('../../services');
const config = require('../../config/config');
const logger = require('../../config/logger');

const migrate = async () => {
  try {
    console.log('Start migration Payment Methods...');
    const sites = await Site.find();

    for (const site of sites) {
      await siteService.createDefaultPaymentMethods(site._id);
      console.log(`  Default payment methods seeded for site: ${site.name} (${site._id})`);
    }

    console.log('End migration Payment Methods');
  } catch (e) {
    console.error('Error migrating payment methods:', e);
  }
};

if (require.main === module) {
  mongoose
    .connect(config.mongoose.url, config.mongoose.options)
    .then(async () => {
      logger.info('Connected to MongoDB for Payment Method Migration');
      await migrate();
      process.exit(0);
    })
    .catch((err) => {
      logger.error('Could not connect to MongoDB:', err);
      process.exit(1);
    });
} else {
  module.exports = { migrate };
}
