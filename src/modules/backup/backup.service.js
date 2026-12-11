const util = require('util');
const exec = util.promisify(require('child_process').exec);
const fs = require('fs');
const path = require('path');
const config = require('../../config/config');

const BACKUP_DIR = path.join(__dirname, '../../../backups');

// Ensure backup directory exists
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

/**
 * Perform a database backup
 * @returns {Promise<string>} Backup filename
 */
const backupDatabase = async () => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `backup-${timestamp}.gzip`;
  const filepath = path.join(BACKUP_DIR, filename);

  const uri = config.mongoose.url;
  // Use mongodump to backup the database
  const command = `mongodump --uri="${uri}" --archive="${filepath}" --gzip`;

  await exec(command);

  return filename;
};

/**
 * Get list of all backups
 * @returns {Promise<Array>} List of backup files
 */
const listBackups = async () => {
  const files = fs.readdirSync(BACKUP_DIR);
  const backups = files
    .filter((file) => file.endsWith('.gzip'))
    .map((file) => {
      const stats = fs.statSync(path.join(BACKUP_DIR, file));
      return {
        filename: file,
        size: stats.size,
        createdAt: stats.birthtime,
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt); // Newest first

  return backups;
};

/**
 * Restore a database from a backup
 * @param {string} filename - Backup filename to restore
 * @returns {Promise<boolean>} Success status
 */
const restoreDatabase = async (filename) => {
  const filepath = path.join(BACKUP_DIR, filename);

  if (!fs.existsSync(filepath)) {
    throw new Error('Backup file not found');
  }

  const uri = config.mongoose.url;
  // Use mongorestore to restore the database
  // --drop drops collections before restoring
  const command = `mongorestore --uri="${uri}" --archive="${filepath}" --gzip --drop`;

  await exec(command);

  return true;
};

module.exports = {
  backupDatabase,
  listBackups,
  restoreDatabase,
};
