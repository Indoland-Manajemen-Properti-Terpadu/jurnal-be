/* eslint-disable no-console */
const { User } = require('../user.model');

const INDEX_NAME = 'external_user_id_1_site_1';

/**
 * The unique `(external_user_id, site)` index used to be `sparse`, which made every local user
 * without `external_user_id` collide per site. Replace it with the partial index of the user model.
 */
const migrate = async () => {
  try {
    const indexes = await User.collection.indexes();
    const current = indexes.find((index) => index.name === INDEX_NAME);
    if (current && !current.partialFilterExpression) {
      await User.collection.dropIndex(INDEX_NAME);
      console.log(`Migration: dropped index ${INDEX_NAME} (sparse), rebuilding as partial index.`);
    }
    await User.createIndexes();
  } catch (e) {
    console.error('Error migrating users external_user_id index:', e);
  }
};

module.exports = { migrate };
