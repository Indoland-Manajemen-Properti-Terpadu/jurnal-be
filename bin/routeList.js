const app = require('../src/app');
const listRoutes = require('../src/utils/listRoutes');

console.log('\x1b[36mCollecting all registered routes...\x1b[0m\n');

try {
  const routes = listRoutes(app);
  
  const formattedRoutes = routes.map((routeStr) => {
    const [method, ...pathParts] = routeStr.split(' ');
    const path = pathParts.join(' ');
    return {
      Method: method,
      Path: path
    };
  });

  // Sort by Path
  formattedRoutes.sort((a, b) => a.Path.localeCompare(b.Path));

  if (formattedRoutes.length > 0) {
    console.table(formattedRoutes);
    console.log(`\n\x1b[32mTotal routes found: ${formattedRoutes.length}\x1b[0m`);
  } else {
    console.warn('No routes found.');
  }

} catch (error) {
  console.error('\n\x1b[31mError listing routes:\x1b[0m', error.message);
  process.exit(1);
}
