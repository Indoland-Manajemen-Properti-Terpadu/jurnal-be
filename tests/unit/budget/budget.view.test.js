const mongoose = require('mongoose');
const { Budget } = require('../../../src/modules/budget/budget.model');
const { toView, withCurrentApproverNames } = require('../../../src/modules/budget/budget.view');

describe('budget response', () => {
  test('lists only active holders of the current open approval roles', () => {
    const pending = [
      { level: 0, name: 'Chief Finance', roles: [{ id: 'finance-role', approved: false }] },
      { level: 1, name: 'Building Manager', roles: [{ id: 'manager-role', approved: false }] },
    ];
    const users = [
      { name: 'Hendra Wijaya', accessRole: ['finance-role'] },
      { name: 'Hendra Wijaya', accessRole: ['finance-role'] },
      { name: 'Maya Sari', accessRole: ['manager-role'] },
    ];

    expect(withCurrentApproverNames(pending, users)).toEqual([{ ...pending[0], assignees: ['Hendra Wijaya'] }, pending[1]]);
  });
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

  test('treats a legacy active budget as approved', () => {
    const view = toView({
      _id: 'budget-id',
      year: 2026,
      name: 'Operasional',
      status: 'active',
      lines: [{ account: 'account-id', amounts: [100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }],
    });

    expect(view.status).toBe('APPROVED');
    expect(view.lines[0]).toEqual({ account: 'account-id', month: 1, amount: 100 });
  });

  test('returns named submit and approval events for the budget timeline', () => {
    const view = toView(
      {
        _id: 'budget-id',
        year: 2026,
        name: 'Operasional',
        status: 'APPROVED',
        createdAt: new Date('2026-11-11T00:00:00.000Z'),
        submittedAt: new Date('2026-11-11T00:10:00.000Z'),
        submittedBy: 'maker-id',
        approvalPlan: [{ name: 'Finance', mode: 'ANY', roles: [{ role: 'finance-role', name: 'Finance' }] }],
        activity: [
          {
            type: 'SUBMITTED',
            at: new Date('2026-11-11T00:10:00.000Z'),
            actor: 'maker-id',
            note: 'Catatan penyusunan',
          },
          {
            type: 'APPROVED',
            at: new Date('2026-11-11T00:20:00.000Z'),
            actor: 'approver-id',
            levelName: 'Finance',
          },
        ],
        lines: [],
      },
      {
        actorNames: new Map([
          ['maker-id', 'Admin Sistem'],
          ['approver-id', 'Chief Finance'],
        ]),
      }
    );

    expect(view.approvalEvents).toEqual([
      expect.objectContaining({
        type: 'SUBMITTED',
        actorName: 'Admin Sistem',
        note: 'Catatan penyusunan',
      }),
      expect.objectContaining({ type: 'APPROVED', actorName: 'Chief Finance', levelName: 'Finance' }),
    ]);
  });

  test('shows factual created and approved events for older active budgets without an approval log', () => {
    const view = toView(
      {
        _id: 'budget-id',
        year: 2026,
        name: 'Operasional',
        status: 'active',
        createdAt: new Date('2026-11-10T00:00:00.000Z'),
        updatedAt: new Date('2026-11-11T00:00:00.000Z'),
        createdBy: 'maker-id',
        updatedBy: 'approver-id',
        lines: [],
      },
      {
        actorNames: new Map([
          ['maker-id', 'Admin Sistem'],
          ['approver-id', 'Superadmin'],
        ]),
      }
    );

    expect(view.approvalEvents).toEqual([
      expect.objectContaining({ type: 'CREATED', actorName: 'Admin Sistem' }),
      expect.objectContaining({ type: 'APPROVED', actorName: 'Superadmin' }),
    ]);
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
