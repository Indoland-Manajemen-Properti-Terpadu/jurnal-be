const routes = require('./stock.routes');

const { opnameAccountsRouter } = routes;
const service = require('./stock.service');
const queryService = require('./stock.query.service');
const transferService = require('./stockTransfer.service');

module.exports = { routes, opnameAccountsRouter, service, queryService, transferService };
