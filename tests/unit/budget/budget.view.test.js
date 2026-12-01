const mongoose = require('mongoose');
const { Budget } = require('../../../src/modules/budget/budget.model');
const { toView } = require('../../../src/modules/budget/budget.view');

describe('budget response', () => {
  test('reads a budget created before revision history was stored', () => {
    const view = toView({
      _id: 'budget-id',
      year: 2026,
      name: 'Operasional',
      revision: 1,
      lines: [{ account: 'account-id', month: 1, amountUnits: 125000 }],
    });

    expect(view.lines).toEqual([{ account: 'account-id', month: 1, amount: 12.5 }]);
    expect(view.history).toEqual([]);
  });

  test('expands a legacy twelve-month account line without changing the stored document', () => {
    const legacy = {
      _id: 'budget-id',
      year: 2026,
      name: 'Operasional',
      lines: [{ account: 'account-id', amounts: [100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 200] }],
    };
    const view = toView(legacy);
    expect(view.revision).toBe(1);
    expect(view.lines).toHaveLength(12);
    expect(view.lines[0]).toEqual({ account: 'account-id', month: 1, amount: 100 });
    expect(view.lines[11]).toEqual({ account: 'account-id', month: 12, amount: 200 });
    expect(legacy.lines[0]).not.toHaveProperty('month');
  });

  test('serializes a newly created Mongoose document', () => {
    const id = new mongoose.Types.ObjectId();
    const doc = new Budget({
      site: id,
      year: 2027,
      name: 'Operasional',
      createdBy: id,
      updatedBy: id,
      lines: [{ account: id, month: 1, amountUnits: 10000 }],
    });
    expect(toView(doc)).toMatchObject({ year: 2027, revision: 1, history: [], lines: [{ month: 1, amount: 1 }] });
  });
});
