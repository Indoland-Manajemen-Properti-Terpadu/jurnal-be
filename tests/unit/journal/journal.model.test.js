const { journalTransactionSchema } = require('../../../src/modules/journal/journal.model');

describe('journal lookup indexes', () => {
  test('indexes site scoped source and opening balance lookups', () => {
    const indexes = journalTransactionSchema.indexes();

    const sourceIndex = indexes.find(([keys]) => keys.site === 1 && keys.sourceType === 1);
    const openingBalanceIndex = indexes.find(([keys]) => keys.site === 1 && keys.transactionType === 1);

    expect(sourceIndex[0]).toEqual({ site: 1, sourceType: 1, sourceId: 1 });
    expect(sourceIndex[1].partialFilterExpression).toEqual({ sourceType: { $type: 'string' } });
    expect(openingBalanceIndex[0]).toEqual({ site: 1, transactionType: 1, status: 1, deleted: 1 });
    expect(openingBalanceIndex[1].partialFilterExpression).toEqual({ transactionType: 'OPENING_BALANCE' });
  });
});
