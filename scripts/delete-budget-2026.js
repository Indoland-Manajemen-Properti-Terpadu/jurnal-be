/* eslint-disable no-console */
/**
 * Permanently remove every 2026 budget document for one explicitly named site.
 *
 * Default mode is read-only. For apply, first run a dry-run and keep its fingerprint:
 *
 *   node scripts/delete-budget-2026.js --site-name="Demo Site"
 *   node scripts/delete-budget-2026.js --site-id=<id> --site-name="Demo Site" \
 *     --apply --expect-db=<db-from-dry-run> --expect-host=<host-from-dry-run> --expected-fingerprint=<fingerprint> \
 *     --confirm=DELETE-BUDGET-2026-<SITE_ID> --operator=<operator> \
 *     --backup-file=/mounted-backups/budget-demo-site-2026.json
 *
 * The backup is Extended JSON and must be stored outside an ephemeral container layer.
 * The apply mode requires a production or development connection and MongoDB transaction support.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const dotenv = require('dotenv');
const path = require('node:path');
const mongoose = require('mongoose');
const { Site } = require('../src/models/site.model');
const { Budget } = require('../src/modules/budget/budget.model');

dotenv.config({ path: path.join(__dirname, '../.env'), quiet: true });

const TARGET_YEAR = 2026;
const SITE_ID_PATTERN = /^[a-f\d]{24}$/i;
const FINGERPRINT_PATTERN = /^[a-f\d]{64}$/i;
const VALUE_OPTIONS = new Set([
  '--site-id',
  '--site-name',
  '--expect-db',
  '--expect-host',
  '--expected-fingerprint',
  '--confirm',
  '--operator',
  '--backup-file',
]);

const usage = `Usage:
  Dry run:
    node scripts/delete-budget-2026.js --site-name="Demo Site"
    node scripts/delete-budget-2026.js --site-id=<24-char-id> --site-name="Demo Site"

  Permanent delete (run dry-run first):
    node scripts/delete-budget-2026.js --site-id=<24-char-id> --site-name="Demo Site" \\
      --apply --expect-db=<database-name> --expect-host=<host-from-dry-run> --expected-fingerprint=<sha256> \\
      --confirm=DELETE-BUDGET-2026-<SITE_ID> --operator=<operator-name> \\
      --backup-file=/mounted-backups/budget-demo-site-2026.json

Only year ${TARGET_YEAR} is supported. Dry-run resolves a unique exact site name; apply requires its ObjectId too.
The --apply operation always takes a backup before deleting and requires NODE_ENV=production or development.`;

const parseArgs = (argv) => {
  const options = {};
  let apply = false;
  let help = false;

  argv.forEach((argument) => {
    if (argument === '--apply') {
      if (apply) throw new Error('Duplicate option: --apply');
      apply = true;
      return;
    }
    if (argument === '--help' || argument === '-h') {
      help = true;
      return;
    }

    const separator = argument.indexOf('=');
    if (!argument.startsWith('--') || separator < 0) {
      throw new Error(`Expected an option in --name=value form: ${argument}`);
    }

    const name = argument.slice(0, separator);
    const value = argument.slice(separator + 1).trim();
    if (!VALUE_OPTIONS.has(name)) throw new Error(`Unknown option: ${name}`);
    if (!value) throw new Error(`Missing value for ${name}`);
    if (Object.hasOwn(options, name)) throw new Error(`Duplicate option: ${name}`);
    options[name] = value;
  });

  return { options, apply, help };
};

const parseMongoTarget = (uri) => {
  const protocolEnd = uri.indexOf('://');
  const protocol = protocolEnd < 0 ? '' : uri.slice(0, protocolEnd).toLowerCase();
  if (!['mongodb', 'mongodb+srv'].includes(protocol)) {
    throw new Error('MONGODB_URL must use mongodb:// or mongodb+srv://.');
  }

  const remainder = uri.slice(protocolEnd + 3);
  const pathStart = remainder.indexOf('/');
  if (pathStart < 1) throw new Error('MONGODB_URL must include hosts and a database name.');
  const authority = remainder.slice(0, pathStart);
  const databaseAndOptions = remainder.slice(pathStart + 1);
  const queryStart = databaseAndOptions.indexOf('?');
  const fragmentStart = databaseAndOptions.indexOf('#');
  const databaseEnd = [queryStart, fragmentStart]
    .filter((index) => index >= 0)
    .reduce((min, index) => Math.min(min, index), databaseAndOptions.length);
  const encodedDatabase = databaseAndOptions.slice(0, databaseEnd);
  if (!authority || !encodedDatabase || encodedDatabase.includes('/')) {
    throw new Error('MONGODB_URL must be a valid MongoDB URI that includes a database name.');
  }

  const hostList = authority.slice(authority.lastIndexOf('@') + 1);
  const database = decodeURIComponent(encodedDatabase);
  if (!database) throw new Error('MONGODB_URL must include the database name in its path.');

  const hosts = hostList.split(',').map((host) => {
    const closeBracket = host.indexOf(']');
    return (closeBracket >= 0 ? host.slice(1, closeBracket) : host.split(':')[0]).toLowerCase();
  });
  if (hosts.some((host) => !host)) throw new Error('MONGODB_URL must include valid MongoDB hosts.');

  return {
    database,
    hosts,
    isLocal: hosts.some((host) => ['localhost', '127.0.0.1', '::1'].includes(host)),
  };
};

const sortedDocuments = (documents) =>
  [...documents].sort((left, right) => left._id.toString().localeCompare(right._id.toString()));

const getFingerprint = (documents) => {
  if (documents.length === 0) return null;
  const serialized = mongoose.mongo.BSON.EJSON.stringify(sortedDocuments(documents), null, 0, { relaxed: false });
  return crypto.createHash('sha256').update(serialized).digest('hex');
};

const summarizeDocument = (document) => ({
  id: document._id.toString(),
  name: document.name || '(unnamed legacy budget)',
  status: document.status || 'LEGACY',
  revision: Number.isInteger(document.revision) ? document.revision : null,
  softDeleted: document.deleted === true,
});

const writeBackup = (backupPath, backup) => {
  if (!path.isAbsolute(backupPath)) throw new Error('--backup-file must be an absolute path.');
  if (!backupPath.toLowerCase().endsWith('.json')) throw new Error('--backup-file must end in .json.');

  const directory = path.dirname(backupPath);
  // The operator chooses an absolute path in a mounted backup directory; the exclusive open prevents overwrites.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
    throw new Error('The backup directory must already exist and be mounted in the backend container.');
  }

  const content = `${mongoose.mongo.BSON.EJSON.stringify(backup, null, 2, { relaxed: false })}\n`;
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const fd = fs.openSync(backupPath, 'wx', 0o600);
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
  } catch (error) {
    fs.closeSync(fd);
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    fs.unlinkSync(backupPath);
    throw error;
  }
  fs.closeSync(fd);
};

const requireSiteArgs = (options) => {
  const siteId = options['--site-id'] || null;
  const siteName = options['--site-name'];
  if (siteId && !SITE_ID_PATTERN.test(siteId)) {
    throw new Error('--site-id must be a 24-character MongoDB ObjectId.');
  }
  if (!siteName || siteName.length > 200 || /[\r\n]/.test(siteName)) {
    throw new Error('--site-name must be the exact site name (maximum 200 characters).');
  }
  return {
    siteId: siteId ? new mongoose.Types.ObjectId(siteId) : null,
    siteName,
    explicitSiteId: Boolean(siteId),
  };
};

const printDryRun = ({ target, site, documents, fingerprint, mongoTarget }) => {
  console.log(
    JSON.stringify(
      {
        mode: 'DRY_RUN',
        environment: process.env.NODE_ENV || '(unset)',
        database: mongoTarget.database,
        hosts: mongoTarget.hosts,
        site: { id: site._id.toString(), name: site.name },
        year: TARGET_YEAR,
        matchingDocuments: documents.length,
        fingerprint,
        confirmationToken: `DELETE-BUDGET-2026-${target.siteId.toString().toUpperCase()}`,
        documents: documents.map(summarizeDocument),
        note: 'No data was changed. Check this site, DB, host, count, and fingerprint before applying.',
      },
      null,
      2
    )
  );
};

const validateApplyArgs = ({ options, target, mongoTarget, fingerprint, documents }) => {
  if (!['production', 'development'].includes(process.env.NODE_ENV)) {
    throw new Error('Refusing --apply: NODE_ENV must be production or development.');
  }
  const looksNonProduction =
    mongoTarget.isLocal || ['test', 'development', 'local'].includes(mongoTarget.database.toLowerCase());
  if (process.env.NODE_ENV === 'production' && looksNonProduction) {
    throw new Error('Refusing --apply: the configured MongoDB target looks local or non-production.');
  }
  if (options['--expect-db'] !== mongoTarget.database) {
    throw new Error('--expect-db must exactly match the database shown by the dry-run.');
  }
  if (options['--expect-host'] !== mongoTarget.hosts.join(',')) {
    throw new Error('--expect-host must exactly match the MongoDB host shown by the dry-run.');
  }
  if (!target.explicitSiteId) throw new Error('--site-id from the dry-run is required for --apply.');
  if (documents.length === 0) throw new Error('No 2026 budget documents match this site; nothing to delete.');
  if (!FINGERPRINT_PATTERN.test(options['--expected-fingerprint'] || '')) {
    throw new Error('--expected-fingerprint must be the SHA-256 fingerprint printed by dry-run.');
  }
  if (options['--expected-fingerprint'].toLowerCase() !== fingerprint) {
    throw new Error('The target changed since dry-run. Run dry-run again; no data was deleted.');
  }

  const expectedConfirmation = `DELETE-BUDGET-2026-${target.siteId.toString().toUpperCase()}`;
  if (options['--confirm'] !== expectedConfirmation) {
    throw new Error(`--confirm must exactly equal ${expectedConfirmation}.`);
  }
  if (!options['--operator'] || options['--operator'].length > 100 || /[\r\n]/.test(options['--operator'])) {
    throw new Error('--operator is required (maximum 100 characters).');
  }
  if (!options['--backup-file']) throw new Error('--backup-file is required for --apply.');
};

const main = async () => {
  const { options, apply, help } = parseArgs(process.argv.slice(2));
  if (help) {
    console.log(usage);
    return;
  }

  const target = requireSiteArgs(options);
  const mongoUrl = process.env.MONGODB_URL;
  if (!mongoUrl) throw new Error('MONGODB_URL is not configured in the container environment or .env file.');
  const mongoTarget = parseMongoTarget(mongoUrl);

  await mongoose.connect(mongoUrl, {});
  try {
    const siteQuery = { name: target.siteName };
    if (target.siteId) siteQuery._id = target.siteId;
    const sites = await Site.collection
      .find(siteQuery, { projection: { _id: 1, name: 1 } })
      .limit(2)
      .toArray();
    if (sites.length === 0) throw new Error('No site matches the supplied site name and optional site ID.');
    if (sites.length > 1) {
      const matchingIds = sites.map((site) => site._id.toString()).join(', ');
      throw new Error(`Multiple sites share that name. Rerun dry-run with --site-id=<one of: ${matchingIds}>.`);
    }
    const [site] = sites;
    target.siteId = site._id;

    // Use the raw collection so soft-deleted budget documents are included in the target set.
    const filter = { site: target.siteId, year: TARGET_YEAR };
    const documents = await Budget.collection.find(filter).sort({ _id: 1 }).toArray();
    const fingerprint = getFingerprint(documents);

    if (!apply) {
      printDryRun({ target, site, documents, fingerprint, mongoTarget });
      return;
    }

    validateApplyArgs({ options, target, mongoTarget, fingerprint, documents });

    const backup = {
      metadata: {
        operation: 'permanent-budget-delete',
        createdAt: new Date(),
        operator: options['--operator'],
        database: mongoTarget.database,
        site: { id: site._id, name: site.name },
        year: TARGET_YEAR,
        documentCount: documents.length,
        fingerprint,
      },
      documents,
    };
    writeBackup(options['--backup-file'], backup);

    let deletedCount = 0;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(
        async () => {
          const currentSite = await Site.collection.findOne(
            { _id: target.siteId, name: target.siteName },
            { session, projection: { _id: 1, name: 1 } }
          );
          if (!currentSite) throw new Error('The site name changed after backup; no budget was deleted.');

          const currentDocuments = await Budget.collection.find(filter, { session }).sort({ _id: 1 }).toArray();
          if (getFingerprint(currentDocuments) !== fingerprint) {
            throw new Error('The budget changed after backup; no budget was deleted.');
          }

          const result = await Budget.collection.deleteMany(filter, { session });
          if (result.deletedCount !== documents.length) {
            throw new Error('Deleted count did not match the backed-up target; transaction aborted.');
          }
          const remaining = await Budget.collection.countDocuments(filter, { session });
          if (remaining !== 0) throw new Error('Matching budget documents remain; transaction aborted.');
          deletedCount = result.deletedCount;
        },
        {
          readPreference: 'primary',
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        }
      );
    } catch (error) {
      throw new Error(
        `MongoDB transaction outcome was not confirmed. Inspect the target before retrying; backup remains at ${options['--backup-file']}. ${error.message}`
      );
    } finally {
      await session.endSession();
    }

    const remaining = await Budget.collection.countDocuments(filter);
    if (remaining !== 0) {
      throw new Error(`Delete committed but ${remaining} matching document(s) remain; rerun dry-run before further action.`);
    }

    console.log(
      JSON.stringify(
        {
          mode: 'APPLIED',
          completedAt: new Date().toISOString(),
          operator: options['--operator'],
          database: mongoTarget.database,
          site: { id: site._id.toString(), name: site.name },
          year: TARGET_YEAR,
          deletedDocuments: deletedCount,
          remainingDocuments: remaining,
          backupFile: options['--backup-file'],
        },
        null,
        2
      )
    );
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  const safeMessage = String(error.message || 'Unexpected error').replace(
    /mongodb(?:\+srv)?:\/\/\S+/gi,
    '[redacted MongoDB URI]'
  );
  console.error(`Budget deletion script stopped: ${safeMessage}`);
  process.exitCode = 1;
});
