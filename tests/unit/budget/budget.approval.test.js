jest.mock('../../../src/modules/budget/budget.model', () => ({
  Budget: { findOne: jest.fn() },
}));
jest.mock('../../../src/modules/approval/approval.service', () => ({ getPlanFor: jest.fn() }));
jest.mock('../../../src/models/user.model', () => ({ User: { find: jest.fn() } }));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn() }));

const { Budget } = require('../../../src/modules/budget/budget.model');
const { User } = require('../../../src/models/user.model');
const settingService = require('../../../src/modules/setting/setting.service');
const approvalService = require('../../../src/modules/approval/approval.service');
const service = require('../../../src/modules/budget/budget.service');

const waitingBudget = (createdBy = 'maker') => ({
  _id: 'budget-id',
  year: 2026,
  name: 'Operasional',
  note: '',
  status: 'PENDING_APPROVAL',
  revision: 1,
  createdBy,
  approvalPlan: [{ name: 'Finance', mode: 'ANY', roles: [{ role: 'finance-role', name: 'Finance' }] }],
  approvalStage: 0,
  approvals: [],
  activity: [],
  lines: [{ account: 'account-id', month: 1, amountUnits: 10000 }],
  history: [],
  save: jest.fn().mockResolvedValue(undefined),
});

const returnBudget = (doc) => {
  Budget.findOne.mockReturnValue({ setOptions: () => Promise.resolve(doc) });
};

describe('budget approval permissions', () => {
  afterEach(() => jest.clearAllMocks());

  test('detail names active approvers from the same site without changing decision rights', async () => {
    const site = '507f1f77bcf86cd799439011';
    const doc = waitingBudget();
    Budget.findOne.mockReturnValue({ setOptions: () => ({ lean: () => Promise.resolve(doc) }) });
    settingService.getDecimalPrecision.mockResolvedValue(2);
    User.find.mockImplementation((filter) => ({
      setOptions: () => ({
        select: () => ({
          lean: () =>
            Promise.resolve(
              filter.accessRole
                ? [{ name: 'Hendra Wijaya', accessRole: ['finance-role'] }]
                : [{ _id: 'maker', name: 'Pengaju' }]
            ),
        }),
      }),
    }));

    const result = await service.get(site, 2026, { id: 'reader', accessRole: [] });

    expect(result.pendingApprovers[0].assignees).toEqual(['Hendra Wijaya']);
    expect(result.canDecide).toBe(false);
    expect(User.find).toHaveBeenCalledWith(
      expect.objectContaining({
        site: expect.anything(),
        isActive: { $ne: false },
        accessRole: { $in: ['finance-role'] },
      })
    );
  });

  test('Super Admin can approve their own budget without being selected for the role', async () => {
    const doc = waitingBudget('root');
    returnBudget(doc);

    const result = await service.decide(
      '507f1f77bcf86cd799439011',
      {
        id: 'root',
        accessRole: [{ _id: 'super-admin-role', isDefault: true, name: 'Super Admin' }],
      },
      2026,
      'approve',
      ''
    );

    expect(result.status).toBe('APPROVED');
    expect(doc.approvals).toHaveLength(1);
    expect(doc.approvals[0]).toMatchObject({ role: 'finance-role', by: 'root' });
    expect(doc.activity[0]).toMatchObject({ type: 'APPROVED', actor: 'root', levelName: 'Finance' });
    expect(doc.save).toHaveBeenCalledTimes(1);
  });

  test('uses the last recorded editor as the owner of a legacy draft and records its submitter', async () => {
    const doc = waitingBudget(null);
    doc.updatedBy = 'last-editor';
    doc.status = 'DRAFT';
    doc.approvalPlan = [];
    doc.approvalStage = null;
    approvalService.getPlanFor.mockResolvedValue([
      { name: 'Finance', mode: 'ANY', roles: [{ role: 'finance-role', name: 'Finance' }] },
    ]);
    returnBudget(doc);

    const result = await service.submit('507f1f77bcf86cd799439011', { id: 'root', role: 'superadmin' }, 2026);

    expect(result.status).toBe('PENDING_APPROVAL');
    expect(doc.createdBy).toBe('last-editor');
    expect(doc.submittedBy).toBe('root');
    expect(doc.activity).toHaveLength(1);
    expect(doc.activity[0]).toMatchObject({ type: 'SUBMITTED', actor: 'root', note: '' });
    expect(doc.save).toHaveBeenCalledTimes(1);
  });

  test('a configured approver still cannot approve their own budget', async () => {
    const doc = waitingBudget('finance-user');
    returnBudget(doc);

    await expect(
      service.decide(
        '507f1f77bcf86cd799439011',
        { id: 'finance-user', accessRole: [{ _id: 'finance-role' }] },
        2026,
        'approve',
        ''
      )
    ).rejects.toThrow('dibuat sendiri');
    expect(doc.save).not.toHaveBeenCalled();
  });

  test('imported revision stays ineffective until both Chief Finance and Building Manager approve', async () => {
    const doc = waitingBudget();
    doc.revision = 2;
    doc.lines = Array.from({ length: 12 }, (_, index) => ({
      account: 'account-id',
      month: index + 1,
      amountUnits: (index === 11 ? 10000001 : 10000000) * 10000,
    }));
    doc.approvedVersion = {
      revision: 1,
      name: 'Versi lama',
      lines: [{ account: 'account-id', month: 1, amountUnits: 10000 }],
    };
    doc.approvalPlan = [
      { name: 'Chief Finance', mode: 'ANY', roles: [{ role: 'finance-role', name: 'Chief Finance' }] },
      { name: 'Building Manager', mode: 'ANY', roles: [{ role: 'manager-role', name: 'Building Manager' }] },
    ];
    returnBudget(doc);
    const finance = { id: 'finance-user', accessRole: [{ _id: 'finance-role' }] };
    const manager = { id: 'manager-user', accessRole: [{ _id: 'manager-role' }] };
    const waiting = await service.decide('site', finance, 2026, 'approve', 'Diperiksa');
    expect(waiting.status).toBe('PENDING_APPROVAL');
    expect(waiting.approvedVersion.revision).toBe(1);
    expect(waiting.approvedVersion.lines[0].amount).toBe(1);
    const approved = await service.decide('site', manager, 2026, 'approve', 'Disetujui');
    expect(approved.status).toBe('APPROVED');
    expect(approved.approvedVersion.revision).toBe(2);
    expect(approved.approvedVersion.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(120000001);
    expect(approved.approvedVersion.lines[11].amount).toBe(10000001);
  });
});
