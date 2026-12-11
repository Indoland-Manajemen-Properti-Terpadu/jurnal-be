const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * Jest 26 does not recognise the `node:` prefix of core modules, which current mongoose and its driver use
 * (`node:async_hooks`, `node:fs/promises`, `node:os`, ...). Each such request is answered with a tiny generated file
 * that re-exports the plain core module.
 */
const SHIM_DIR = path.join(os.tmpdir(), 'jest-node-core-shims');

module.exports = (request, options) => {
  // csv exposes its synchronous API through an exports map, unsupported by Jest 26.
  if (request === 'csv/sync') return require.resolve(request);
  if (!request.startsWith('node:')) return options.defaultResolver(request, options);
  const name = request.slice('node:'.length);
  const file = path.join(SHIM_DIR, `${name.replace(/\//g, '__')}.js`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(SHIM_DIR, { recursive: true });
    fs.writeFileSync(file, `module.exports = require(${JSON.stringify(name)});\n`);
  }
  return file;
};
