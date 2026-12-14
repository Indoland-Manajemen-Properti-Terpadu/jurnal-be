const { execFileSync } = require('child_process');
const path = require('path');

const fixture = path.join(__dirname, '../../fixtures/siteResetExposure.js');
const environmentFor = (mode, flag) => {
  const env = {
    ...process.env,
    NODE_ENV: mode,
    MONGODB_URL: 'mongodb://127.0.0.1:27017/reset-exposure-test',
    JWT_SECRET: 'reset-exposure-test-only',
    MIGRATION_VERSION: 'reset-exposure-test',
    SKIP_MIGRATION_ON_IMPORT: 'true',
  };
  delete env.ENABLE_SITE_RESET;
  if (flag !== undefined) env.ENABLE_SITE_RESET = flag;
  return env;
};

test.each([
  ['production', undefined, 404, 404],
  ['production', 'false', 404, 404],
  ['production', 'true', 401, 404],
  ['development', 'false', 401, 200],
  ['test', undefined, 404, 404],
  ['test', 'true', 401, 404],
])('mode %s with reset flag %s gives reset %s/docs %s', (mode, flag, resetStatus, docsStatus) => {
  const stdout = execFileSync(process.execPath, [fixture], {
    env: environmentFor(mode, flag),
    encoding: 'utf8',
    timeout: 20000,
  });
  const output = stdout.match(/RESET_EXPOSURE=(.+)/);
  expect(output).not.toBeNull();
  expect(JSON.parse(output[1])).toEqual({ reset: resetStatus, docs: docsStatus });
});

test('invalid reset flag fails configuration validation instead of enabling the route', () => {
  expect(() =>
    execFileSync(process.execPath, [fixture], { env: environmentFor('production', 'maybe'), stdio: 'pipe' })
  ).toThrow(/ENABLE_SITE_RESET/);
});
