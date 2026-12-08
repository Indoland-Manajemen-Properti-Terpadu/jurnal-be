/**
 * Run `task` again when another request changed the same document in between (Mongoose `VersionError`: the version
 * the task read is no longer the saved one). The task must read the document again on every call, so the retry works
 * on what the other request saved. Any other error is thrown at once.
 * @param {Function} task - async, reads and saves the document
 * @param {number} [attempts=5]
 */
const retryOnVersionConflict = async (task, attempts = 5) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await task(attempt);
    } catch (error) {
      if (!error || error.name !== 'VersionError' || attempt >= attempts) throw error;
    }
  }
};

module.exports = retryOnVersionConflict;
