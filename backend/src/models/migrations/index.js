const { validate } = require('./migration.model');
// const dummyMigration = require('./dummy.migration');
const menuMigration = require('./menu.migration');

const startMigration = validate(async () => {
  //   dummyMigration();
  menuMigration();
});

startMigration();
