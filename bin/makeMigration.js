const fs = require('fs');
const path = require('path');

const migrationName = process.argv[2];

if (!migrationName) {
  console.error('Please provide a migration name (e.g. npm run migration:make update_user_status)');
  process.exit(1);
}

const timestamp = new Date().toISOString().replace(/[-:T]/g, '').split('.')[0];
const fileName = `${timestamp}_${migrationName}.migration.js`;
const filePath = path.join(__dirname, '../src/models/migrations', fileName);

const template = `const { Migration } = require('./migration.model');
// Import models you need here, e.g.:
// const { User } = require('../index');

/**
 * Migration Logic
 */
const migrate = async () => {
  console.log('--- Start migration: ${migrationName} ---');
  try {
    // Write your migration logic here
    // Example:
    // await User.updateMany({}, { $set: { status: 'active' } });
    
    console.log('Migration ${migrationName} completed successfully.');
  } catch (error) {
    console.error('Migration ${migrationName} failed:', error.message);
    throw error;
  }
  console.log('--- End migration: ${migrationName} ---');
};

module.exports = { migrate };
`;

fs.writeFileSync(filePath, template);

console.log(`\x1b[32mSUCCESS:\x1b[0m Migration file created: ${filePath}`);
console.log('\nNext steps:');
console.log(`1. Add your logic to ${fileName}`);
console.log('2. Register it in src/models/migrations/index.js');
console.log('3. Run it using: npm run migrate');
