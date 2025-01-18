/* eslint-disable no-console */
const mongoose = require('mongoose');
const { toJSON } = require('../plugins');

const migrationSchema = mongoose.Schema(
  {
    version: {
      type: mongoose.Schema.Types.String,
      required: true,
      trim: true,
      unique: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
migrationSchema.plugin(toJSON);

/**
 * @typedef Migration
 */
const Migration = mongoose.model('Migration', migrationSchema);

const CURRENT_VERSION = process.env.MIGRATION_VERSION;

const validate = (callback) => async () => {
  if (process.env.NODE_ENV === 'development') {
    console.log('Start Migration data');
    return callback();
  }
  try {
    const migrationVersion = await Migration.findOne({}, {}, { sort: { createdAt: -1 } });
    if (!migrationVersion) {
      await Migration.create({ version: CURRENT_VERSION });
    } else {
      if (migrationVersion.version > CURRENT_VERSION) throw Error('Please use incremental MIGRATION_VERSION');
      await Migration.create({ version: CURRENT_VERSION });
    }
    console.log('Start Migration data');
    callback();
  } catch (e) {
    console.log('No Migration:', e.message);
  }
};

module.exports = { Migration, migrationSchema, validate };
