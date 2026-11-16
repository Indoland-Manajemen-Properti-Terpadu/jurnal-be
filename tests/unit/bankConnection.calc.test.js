const { toStatementFields } = require('../../src/modules/bankConnection/bankConnection.calc');

describe('toStatementFields', () => {
  it('maps CR to positive and DB to negative', () => {
    expect(
      toStatementFields({ transaction_id: 'a1', date: '2025-01-05 10:00:00', amount: 1000, type: 'CR', description: ' x ' })
    ).toEqual({
      date: new Date(2025, 0, 5),
      amount: 1000,
      description: 'x',
      reference: 'mb:a1',
    });
    expect(toStatementFields({ transaction_id: 'a2', date: '2025-01-05', amount: '250.5', type: 'DB' }).amount).toBe(-250.5);
  });

  it('rejects rows without id, valid date or amount', () => {
    expect(toStatementFields({ date: '2025-01-05', amount: 1, type: 'CR' })).toBeNull();
    expect(toStatementFields({ transaction_id: 'a', date: 'nope', amount: 1, type: 'CR' })).toBeNull();
    expect(toStatementFields({ transaction_id: 'a', date: '2025-01-05', amount: 'x', type: 'CR' })).toBeNull();
  });
});
