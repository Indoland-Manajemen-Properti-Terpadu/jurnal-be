const { Config } = require('./config.model');

module.exports.getConfigSiteByName = async (site, configName) => {
  return Config.findOne({ site, name: configName });
};
