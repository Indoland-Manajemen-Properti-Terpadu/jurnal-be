/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
// const config = require('../../config/config');
const { Site } = require('../site.model');
const { Config } = require('../../modules/config').model;

const { TAX_RATE } = require('../../constant/config');

const migrate = async () => {
  const sites = await Site.find();

  const fConfigSites = await Promise.all(sites.map(async (s) => ({ configs: await Config.find({ site: s.id }), site: s })));

  fConfigSites.forEach(async ({ configs, site }) => {
    const TAX_RATE_CONF = configs.find((cfg) => cfg.name === TAX_RATE.name);
    if (TAX_RATE_CONF) {
      // eslint-disable-next-line eqeqeq
      if (TAX_RATE_CONF.value !== TAX_RATE.value.toString()) {
        console.log('Updating config', `${TAX_RATE.name}=${TAX_RATE.value}`, 'to', site.name);
        TAX_RATE_CONF.value = TAX_RATE.value;
        await TAX_RATE_CONF.save();
      }
    } else {
      console.log('Adding config', `${TAX_RATE.name}=${TAX_RATE.value}`, 'to', site.name);
      await Config.create({ ...TAX_RATE, site: site.id });
    }
  });
};

module.exports = { migrate };
