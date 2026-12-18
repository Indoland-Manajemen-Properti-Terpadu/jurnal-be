// Run in a fresh Node process so every environment case exercises the real router/config without a database.
const request = require('supertest');
const app = require('../../src/app');

const server = app.listen(0, '127.0.0.1', async () => {
  try {
    const reset = await request(server).post('/v1/dev/reset-data').send({});
    const docs = await request(server).get('/v1/docs/');
    process.stdout.write(`RESET_EXPOSURE=${JSON.stringify({ reset: reset.status, docs: docs.status })}\n`);
    server.close(() => process.exit(0));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    server.close(() => process.exit(1));
  }
});
