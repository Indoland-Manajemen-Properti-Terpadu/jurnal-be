/**
 * Extracts and formats path segments from an Express route or router layer.
 *
 * @param {string|RegExp} pathSpec - The path string or regex from an Express layer.
 * @returns {string[]} An array of path segments.
 */
function getPathSegments(pathSpec) {
  if (typeof pathSpec === 'string') {
    return pathSpec.split('/');
  }

  if (pathSpec.fast_slash) {
    return [];
  }

  // Handle RegExp based routes by cleaning up common Express-generated regex patterns
  const pathRegexString = pathSpec.toString().replace('\\/?', '').replace('(?=\\/|$)', '$');

  const match = pathRegexString.match(/^\/\^((?:\\[.*+?^${}()|[\]\\/]|[^.*+?^${}()|[\]\\/])*)\$\//);

  if (match) {
    return match[1].replace(/\\(.)/g, '$1').split('/');
  }

  return [`<complex:${pathSpec.toString()}>`];
}

/**
 * Traverses an Express application's router stack and lists all registered routes.
 *
 * @param {import('express').Application} app - The Express application instance.
 * @returns {string[]} An array of formatted route strings, e.g., ["GET /v1/users"].
 */
function listRoutes(app) {
  const routes = new Set();

  /**
   * Recursively traverses router layers to extract endpoint paths and methods.
   *
   * @param {string[]} pathStack - The accumulated path segments from parent routers.
   * @param {any} layer - An Express router layer object.
   */
  const traverse = (pathStack, layer) => {
    if (layer.route) {
      // Layer is a route object (e.g., app.get('/path', ...))
      const segments = getPathSegments(layer.route.path);
      const newPath = [...pathStack, ...segments];
      layer.route.stack.forEach((subLayer) => traverse(newPath, subLayer));
    } else if (layer.name === 'router' && layer.handle.stack) {
      // Layer is a nested router (e.g., app.use('/api', router))
      const segments = getPathSegments(layer.regexp);
      const newPath = [...pathStack, ...segments];
      layer.handle.stack.forEach((subLayer) => traverse(newPath, subLayer));
    } else if (layer.method) {
      // Layer is a final method handler (e.g., GET, POST)
      const segments = getPathSegments(layer.regexp);
      const routePath = [...pathStack, ...segments].filter(Boolean).join('/');

      const method = layer.method.toUpperCase();
      routes.add(`${method} /${routePath}`);
    }
  };

  // Initiate traversal from the main application router
  if (app._router && app._router.stack) {
    app._router.stack.forEach((layer) => traverse([], layer));
  }

  // Filter out internal/boilerplate routes
  routes.delete('OPTIONS /*');

  return Array.from(routes);
}

module.exports = listRoutes;
