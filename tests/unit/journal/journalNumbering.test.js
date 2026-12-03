const { allocateNextJournalNumber, nextSequencePipeline } = require('../../../src/modules/journal/journal.numbering');

const makeJournalModel = (transactionNumber) => ({
  findOneWithDeleted: jest.fn(() => ({
    sort: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(transactionNumber === null ? null : { transactionNumber }),
  })),
});

const makeAtomicSequenceModel = (initialSequence = null) => {
  let sequence = initialSequence;
  const model = {
    createIndexes: jest.fn().mockResolvedValue([]),
    findOneAndUpdate: jest.fn(async (_filter, pipeline) => {
      const expression = pipeline[0].$set.sequence.$add;
      const highWaterMark = expression[0].$max[1];
      sequence = Math.max(sequence || 0, highWaterMark) + 1;
      return { sequence };
    }),
  };
  return model;
};

describe('journal number allocator', () => {
  test('starts above existing journal numbers and reserves unique numbers under concurrent requests', async () => {
    const JournalTransaction = makeJournalModel(31908);
    const JournalTransactionSequence = makeAtomicSequenceModel();

    const numbers = await Promise.all(
      Array.from({ length: 8 }, () =>
        allocateNextJournalNumber({ site: 'site-1', JournalTransaction, JournalTransactionSequence })
      )
    );

    expect(numbers.sort((a, b) => a - b)).toEqual([31909, 31910, 31911, 31912, 31913, 31914, 31915, 31916]);
    expect(JournalTransactionSequence.createIndexes).toHaveBeenCalledTimes(1);
    expect(JournalTransactionSequence.findOneAndUpdate).toHaveBeenCalledTimes(8);
  });

  test('continues above an existing sequence and the current journal high-water mark', async () => {
    const JournalTransaction = makeJournalModel(240);
    const JournalTransactionSequence = makeAtomicSequenceModel(255);

    await expect(
      allocateNextJournalNumber({ site: 'site-1', JournalTransaction, JournalTransactionSequence })
    ).resolves.toBe(256);
  });

  test('retries initialization after a duplicate key race', async () => {
    const JournalTransaction = makeJournalModel(80);
    const duplicateKey = Object.assign(new Error('duplicate key'), { code: 11000 });
    const JournalTransactionSequence = {
      createIndexes: jest.fn().mockResolvedValue([]),
      findOneAndUpdate: jest.fn().mockRejectedValueOnce(duplicateKey).mockResolvedValueOnce({ sequence: 82 }),
    };

    await expect(
      allocateNextJournalNumber({ site: 'site-1', JournalTransaction, JournalTransactionSequence })
    ).resolves.toBe(82);
    expect(JournalTransactionSequence.findOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      { site: 'site-1' },
      nextSequencePipeline(80),
      { new: true, upsert: false }
    );
  });
});
