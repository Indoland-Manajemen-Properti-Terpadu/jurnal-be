const indexPromises = new WeakMap();

const ensureSequenceIndex = (JournalTransactionSequence) => {
  let indexPromise = indexPromises.get(JournalTransactionSequence);
  if (!indexPromise) {
    indexPromise = JournalTransactionSequence.createIndexes().catch((error) => {
      indexPromises.delete(JournalTransactionSequence);
      throw error;
    });
    indexPromises.set(JournalTransactionSequence, indexPromise);
  }
  return indexPromise;
};

const nextSequencePipeline = (highestExistingNumber) => [
  {
    $set: {
      sequence: {
        $add: [{ $max: [{ $ifNull: ['$sequence', 0] }, highestExistingNumber] }, 1],
      },
    },
  },
];

/**
 * Reserve a journal number atomically for a site. The sequence update is deliberately outside the journal's
 * transaction: a rolled-back journal may leave a gap, but concurrent requests cannot receive the same number.
 * @param {Object} params
 * @param {string|Object} params.site
 * @param {Object} params.JournalTransaction
 * @param {Object} params.JournalTransactionSequence
 * @returns {Promise<number>}
 */
const allocateNextJournalNumber = async ({ site, JournalTransaction, JournalTransactionSequence }) => {
  await ensureSequenceIndex(JournalTransactionSequence);

  // This model does not override `findOne`; its normal query already includes soft-deleted journals.
  const latest = await JournalTransaction.findOne({ site })
    .sort({ transactionNumber: -1 })
    .select({ transactionNumber: 1 })
    .lean();
  const highestExistingNumber = Math.max(0, Number(latest && latest.transactionNumber) || 0);
  const update = nextSequencePipeline(highestExistingNumber);
  const options = { new: true, upsert: true };

  try {
    const sequence = await JournalTransactionSequence.findOneAndUpdate({ site }, update, options);
    return sequence.sequence;
  } catch (error) {
    // If concurrent requests both initialize a site sequence, the unique site index lets one insert win.
    // The other request retries as an update against the winning row.
    if (Number(error.code) !== 11000) throw error;
    const sequence = await JournalTransactionSequence.findOneAndUpdate({ site }, update, { ...options, upsert: false });
    if (!sequence) throw error;
    return sequence.sequence;
  }
};

module.exports = { allocateNextJournalNumber, nextSequencePipeline };
