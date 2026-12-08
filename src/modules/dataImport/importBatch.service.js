const { ImportBatch } = require('./importBatch.model');
const ApiError = require('../../utils/ApiError');

let ready;
/** Ensure the unique receipt index exists before starting a posting transaction. */
const ensureIndexes = async () => {
  if (!ready)
    ready = ImportBatch.createIndexes().catch((error) => {
      ready = null;
      throw error;
    });
  return ready;
};
const duplicateError = () =>
  new ApiError(409, 'File ini sudah berhasil diimport. Data tidak dibuat ulang.', { errorCode: 'IMPORT_ALREADY_COMPLETED' });

/** Reject a file that has already committed on this site. */
const assertAvailable = async (kind, site, fingerprint, session = null) => {
  if (await ImportBatch.findOne({ kind, site, fingerprint }).session(session).lean()) throw duplicateError();
};

/** Claim a file inside the same transaction as its documents; the unique index also protects concurrent uploads. */
const claim = async (data, session) => {
  try {
    await ImportBatch.create([data], { session });
  } catch (error) {
    if (error.code === 11000) throw duplicateError();
    throw error;
  }
};

module.exports = { ensureIndexes, assertAvailable, claim };
