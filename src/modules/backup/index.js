const controller = require('./backup.controller');
const service = require('./backup.service');
const routes = require('./backup.routes');

const BackupModule = {
  controller,
  service,
  routes,
};

module.exports = BackupModule;
