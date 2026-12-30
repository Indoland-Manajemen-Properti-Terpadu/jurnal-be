const fs = require('node:fs');
const mongoose = require('mongoose');
const app = require('./app');
const config = require('./config/config');
const logger = require('./config/logger');
const listRoutes = require('./utils/listRoutes');
const { AppRoute } = require('./models');

const {
  startPendingChangeScheduler,
  stopPendingChangeScheduler,
} = require('./modules/pendingChange/pendingChange.scheduler');
const { startAssetDepreciationScheduler, stopAssetDepreciationScheduler } = require('./modules/asset/asset.scheduler');

const { initSocket, closeSocket } = require('./modules/notification/notification.socket');
const reportPool = require('./workers/report.pool');

let server;
mongoose.set('debug', config.mongoose.debug);
mongoose.connect(config.mongoose.url, config.mongoose.options).then(async () => {
  logger.info(`Connected to MongoDB ${config.mongoose.url}`);

  // registering routes to db
  const routes = listRoutes(app);
  const mappedRoutes = routes.map((e) => {
    const sp = e.replace('/v1', '').replace('/v2', '').split(' ');
    return {
      method: sp[0],
      path: sp[1],
    };
  });
  await AppRoute.deleteMany({});
  await AppRoute.create(mappedRoutes);
  fs.writeFileSync('./routes.txt', JSON.stringify(mappedRoutes, null, 4), 'utf8');
  // registering done

  server = app.listen(config.port, () => {
    logger.info(`Listening to port ${config.port}`);
    initSocket(server);
    startPendingChangeScheduler();
    startAssetDepreciationScheduler();
  });
});

const stopReportWorkers = () =>
  reportPool.destroy().catch((error) => logger.error(`Report worker shutdown failed: ${error.message}`));

const exitHandler = () => {
  closeSocket();
  stopReportWorkers();
  stopPendingChangeScheduler();
  stopAssetDepreciationScheduler();
  if (server) {
    server.close(() => {
      logger.info('Server closed');
      process.exit(1);
    });
  } else {
    process.exit(1);
  }
};

const unexpectedErrorHandler = (error) => {
  logger.error(error);
  exitHandler();
};

process.on('uncaughtException', unexpectedErrorHandler);
process.on('unhandledRejection', unexpectedErrorHandler);

process.on('SIGTERM', () => {
  logger.info('SIGTERM received');
  stopPendingChangeScheduler();
  stopReportWorkers();
  if (server) {
    server.close();
  }
});
