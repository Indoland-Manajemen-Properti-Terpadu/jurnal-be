/* eslint-disable no-console */
/**
 * Verifies that every API route is protected by a permission and that every permission used
 * by a route exists in the menu catalog. Run with `npm run check:permissions`.
 *
 * A route is protected when it uses `menuAccess(...)` or `apiTokenAuth(...)`. Routes that are
 * public or only need a logged-in user must be listed in PUBLIC_ROUTES with a reason.
 */
process.env.NODE_ENV = process.env.NODE_ENV || 'test';

const app = require('../src/app');
const { data: menus } = require('../src/models/migrations/menu.migration');
const { ACCESS_METHOD } = require('../src/constant/roles');

const PUBLIC_ROUTES = {
  'POST /v1/auth/login': 'public: login',
  'POST /v1/auth/oauth/exchange': 'public: OAuth login',
  'GET /v1/auth/oauth/config': 'public: OAuth provider, client ID and redirect URI; no secret',
  'POST /v1/auth/logout': 'public: needs the refresh token',
  'POST /v1/auth/refresh-tokens': 'public: needs the refresh token',
  'POST /v1/auth/forgot-password': 'public: password reset request',
  'POST /v1/auth/reset-password': 'public: needs a reset token',
  'POST /v1/auth/send-verification-email': 'logged-in user, own account',
  'POST /v1/auth/verify-email': 'public: needs a verification token',
  'GET /v1/sales/public/:linkToken': 'public: invoice link shared with customers',
  'GET /v1/purchase-signatures/:token': 'public: encrypted, authenticated QR proof for one purchase document signature',
  'GET /v1/petty-cash/attachments/:attachmentId/file': 'public: short-lived HMAC-signed URL issued to an authorised user',
  'GET /v1/users/me': 'logged-in user, own profile',
  'GET /v1/users/me/permissions': 'logged-in user, own permissions',
  'POST /v1/users/me/password': 'logged-in user, own password',
  'GET /v1/notifications': 'logged-in user, own notifications',
  'GET /v1/notifications/unread-count': 'logged-in user, own notifications',
  'POST /v1/notifications/test': 'logged-in user, sample notification to self (not mounted in production)',
  'PATCH /v1/notifications/read-all': 'logged-in user, own notifications',
  'PATCH /v1/notifications/:notificationId/read': 'logged-in user, own notifications',
};

const methodsOf = (route) =>
  Object.keys(route.methods)
    .filter((m) => route.methods[m] && m !== 'options') // CORS preflight is answered by `cors`
    .map((m) => m.toUpperCase());

const mountPath = (layer) =>
  layer.regexp.source.replace('^', '').replace('\\/?(?=\\/|$)', '').replace(/\\\//g, '/').replace(/\/$/, '');

const collect = (stack, prefix = '', inherited = [], out = []) => {
  const routerMiddlewares = [...inherited];
  stack.forEach((layer) => {
    if (layer.route) {
      out.push({
        methods: methodsOf(layer.route),
        path: `${prefix}${layer.route.path === '/' ? '' : layer.route.path}` || '/',
        handlers: [...routerMiddlewares, ...layer.route.stack.map((l) => l.handle)],
      });
    } else if (layer.name === 'router' && layer.handle.stack) {
      collect(layer.handle.stack, `${prefix}${mountPath(layer)}`, routerMiddlewares, out);
    } else {
      // `router.use(...)` applies to the routes defined after it
      routerMiddlewares.push(layer.handle);
    }
  });
  return out;
};

const routes = collect(app._router.stack);
const problems = [];

routes.forEach(({ methods, path, handlers }) => {
  methods.forEach((method) => {
    const label = `${method} ${path}`;
    const guards = handlers.filter((h) => h && (h.menuAccess || h.apiTokenAuth));

    if (guards.length === 0) {
      if (!PUBLIC_ROUTES[label]) problems.push(`${label}: no menuAccess(...) and not listed in PUBLIC_ROUTES`);
      return;
    }
    guards
      .filter((g) => g.menuAccess)
      .forEach(({ menuAccess: { menuIds, method: right } }) => {
        menuIds.forEach((menuId) => {
          const menu = menus.find((m) => m.menuId === menuId);
          if (!menu) {
            problems.push(`${label}: menu "${menuId}" is not in the menu catalog (menu.migration.js)`);
          } else if (!Object.values(ACCESS_METHOD).includes(right)) {
            problems.push(`${label}: invalid access method "${right}"`);
          } else if (!menu.enabled.includes(right[0])) {
            problems.push(`${label}: menu "${menuId}" does not support "${right}" (enabled: ${menu.enabled.join('')})`);
          }
        });
      });
  });
});

Object.keys(PUBLIC_ROUTES).forEach((label) => {
  if (!routes.some(({ methods, path }) => methods.some((m) => `${m} ${path}` === label))) {
    problems.push(`${label}: listed in PUBLIC_ROUTES but the route does not exist (remove it)`);
  }
});

if (problems.length > 0) {
  console.error(`Route permission check failed (${problems.length}):`);
  problems.forEach((p) => console.error(`  - ${p}`));
  process.exit(1);
}
console.log(`Route permission check passed (${routes.length} routes).`);
process.exit(0);
