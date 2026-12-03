const {
  buildPlan,
  submitForApproval,
  assertCanDecide,
  canDecide,
  recordApproval,
  recordRejection,
  approvalView,
  assertDifferentUser,
} = require('../../../src/modules/approval/approval.engine');

const role = (id, name = id) => ({ role: id, name });
const user = (id, ...roles) => ({ id, _id: id, accessRole: roles.map((r) => ({ _id: r })) });
const superAdmin = { id: 'root', _id: 'root', accessRole: [{ _id: 'sa', isDefault: true, name: 'Super Admin' }] };

const doc = (levels, createdBy = 'maker') => {
  const d = { createdBy, approvals: [] };
  submitForApproval(d, levels);
  return d;
};

const off = { segregation: false };

describe('buildPlan', () => {
  const levels = [
    { name: 'Biasa', mode: 'ANY', roles: [{ id: 'a', name: 'Role A' }], minAmount: 0 },
    {
      name: 'Besar',
      mode: 'ALL',
      roles: [
        { id: 'b', name: 'Role B' },
        { id: 'c', name: 'Role C' },
      ],
      minAmount: 1000000,
    },
  ];

  test('keeps the levels that apply to the amount, in order', () => {
    expect(buildPlan(levels, 500).map((l) => l.name)).toEqual(['Biasa']);
    expect(buildPlan(levels, 1000000).map((l) => l.name)).toEqual(['Biasa', 'Besar']);
  });

  test('levels with the same threshold all apply, in order (a step without an amount)', () => {
    const same = [
      { name: 'Tingkat 1', mode: 'ANY', roles: [{ id: 'a', name: 'Role A' }], minAmount: 0 },
      { name: 'Tingkat 2', mode: 'ANY', roles: [{ id: 'b', name: 'Role B' }], minAmount: 0 },
    ];
    expect(buildPlan(same, undefined).map((l) => l.name)).toEqual(['Tingkat 1', 'Tingkat 2']);
    expect(buildPlan(same, 0).map((l) => l.name)).toEqual(['Tingkat 1', 'Tingkat 2']);
  });

  test('takes a snapshot of the roles with their names', () => {
    expect(buildPlan(levels, 0)[0].roles).toEqual([{ role: 'a', name: 'Role A' }]);
  });
});

describe('submitForApproval', () => {
  test('waits for the first level and clears an earlier rejection', () => {
    const d = { createdBy: 'm', approvals: [{ level: 0 }], rejectionReason: 'x', rejectedBy: 'u' };
    submitForApproval(d, [{ name: 'L', mode: 'ANY', roles: [role('a')] }]);
    expect(d.approvalStage).toBe(0);
    expect(d.approvals).toEqual([]);
    expect(d.rejectionReason).toBeUndefined();
    expect(d.submittedAt).toBeInstanceOf(Date);
  });

  test('refuses a plan without levels', () => {
    expect(() => submitForApproval({}, [])).toThrow('tidak punya tingkat');
  });
});

describe('mode ANY', () => {
  const plan = [{ name: 'L', mode: 'ANY', roles: [role('a', 'Accountant'), role('b', 'Chief Finance')] }];

  test('one role is enough and the document is approved', () => {
    const d = doc(plan);
    expect(recordApproval(d, user('u1', 'b'), 'ok')).toBe(true);
    expect(d.approvalStage).toBeNull();
    expect(d.approvals[0]).toMatchObject({ level: 0, role: 'b', by: 'u1', note: 'ok' });
  });

  test('a user without one of the roles cannot approve', () => {
    expect(() => assertCanDecide(doc(plan), user('u1', 'x'))).toThrow('Accountant atau Chief Finance');
    expect(canDecide(doc(plan), user('u1', 'x'))).toBe(false);
  });
});

describe('mode ALL', () => {
  const plan = [{ name: 'L', mode: 'ALL', roles: [role('a'), role('b')] }];

  test('every role has to approve before the document is approved', () => {
    const d = doc(plan);
    expect(recordApproval(d, user('u1', 'a'))).toBe(false);
    expect(d.approvalStage).toBe(0);
    expect(recordApproval(d, user('u2', 'b'))).toBe(true);
    expect(d.approvalStage).toBeNull();
  });

  test('a role that already approved cannot be filled again', () => {
    const d = doc(plan);
    recordApproval(d, user('u1', 'a'), undefined, off);
    expect(() => assertCanDecide(d, user('u2', 'a'), off)).toThrow('menunggu persetujuan');
  });

  test('one person holding both roles fills one role per approval', () => {
    const d = doc(plan);
    const both = user('u1', 'a', 'b');
    expect(recordApproval(d, both, undefined, off)).toBe(false);
    expect(d.approvals).toHaveLength(1);
    expect(recordApproval(d, both, undefined, off)).toBe(true);
    expect(d.approvals.map((a) => a.role).sort()).toEqual(['a', 'b']);
  });

  test('with separation of duties the same person cannot fill the second role', () => {
    const d = doc(plan);
    const both = user('u1', 'a', 'b');
    recordApproval(d, both);
    expect(() => assertCanDecide(d, both)).toThrow('berbeda');
  });
});

describe('levels in order', () => {
  const plan = [
    { name: 'Satu', mode: 'ANY', roles: [role('a')] },
    { name: 'Dua', mode: 'ANY', roles: [role('b')] },
  ];

  test('the second level waits until the first is done', () => {
    const d = doc(plan);
    expect(() => assertCanDecide(d, user('u2', 'b'))).toThrow('menunggu persetujuan');
    expect(recordApproval(d, user('u1', 'a'))).toBe(false);
    expect(d.approvalStage).toBe(1);
    expect(recordApproval(d, user('u2', 'b'))).toBe(true);
  });
});

describe('Super Admin', () => {
  test('may fill an open role of the waiting level', () => {
    const d = doc([{ name: 'L', mode: 'ALL', roles: [role('a'), role('b')] }]);
    expect(recordApproval(d, superAdmin)).toBe(false);
    expect(d.approvals[0].role).toBe('a');
  });

  test('may approve their own report when the report flow exempts them from segregation', () => {
    const d = doc([{ name: 'L', mode: 'ANY', roles: [role('a')] }], 'root');
    expect(recordApproval(d, superAdmin, undefined, off)).toBe(true);
  });

  test('an API token is never an approver', () => {
    expect(canDecide(doc([{ name: 'L', mode: 'ANY', roles: [role('a')] }]), { isApiToken: true, accessRole: [] })).toBe(
      false
    );
  });
});

describe('separation of duties', () => {
  const plan = [{ name: 'L', mode: 'ANY', roles: [role('a')] }];

  test('the maker cannot approve their own document', () => {
    expect(() => assertCanDecide(doc(plan, 'u1'), user('u1', 'a'))).toThrow('dibuat sendiri');
  });

  test('switched off, the maker may approve', () => {
    expect(recordApproval(doc(plan, 'u1'), user('u1', 'a'), undefined, off)).toBe(true);
  });

  test('switched off, the role of the level is still needed', () => {
    expect(() => assertCanDecide(doc(plan, 'u1'), user('u1', 'x'), off)).toThrow('menunggu persetujuan');
  });
});

describe('rejection', () => {
  test('stops the approval and keeps the reason', () => {
    const d = doc([{ name: 'L', mode: 'ANY', roles: [role('a')] }]);
    recordRejection(d, user('u1', 'a'), 'Harga terlalu tinggi');
    expect(d.approvalStage).toBeNull();
    expect(d.approvals).toEqual([]);
    expect(d.rejectionReason).toBe('Harga terlalu tinggi');
    expect(d.rejectedBy).toBe('u1');
  });

  test('only someone who could approve can reject', () => {
    const d = doc([{ name: 'L', mode: 'ANY', roles: [role('a')] }]);
    expect(() => recordRejection(d, user('u1', 'x'), 'tidak')).toThrow('menunggu persetujuan');
  });
});

describe('nothing waits', () => {
  test('a document that is not waiting cannot be decided', () => {
    const d = doc([{ name: 'L', mode: 'ANY', roles: [role('a')] }]);
    recordApproval(d, user('u1', 'a'));
    expect(() => assertCanDecide(d, user('u2', 'a'))).toThrow('tidak sedang menunggu');
  });
});

describe('approvalView', () => {
  const plan = [
    { name: 'Satu', mode: 'ANY', roles: [role('a', 'Role A')] },
    { name: 'Dua', mode: 'ALL', roles: [role('b', 'Role B'), role('c', 'Role C')] },
  ];

  test('lists the levels that still wait with who approved and whether the actor can decide', () => {
    const d = doc(plan);
    expect(approvalView(d, user('u1', 'a')).canDecide).toBe(true);
    expect(approvalView(d, user('u1', 'b')).canDecide).toBe(false);
    expect(approvalView(d, user('u1', 'a')).pendingApprovers.map((l) => l.level)).toEqual([0, 1]);

    recordApproval(d, user('u1', 'a'));
    recordApproval(d, user('u2', 'b'));
    const view = approvalView(d, user('u3', 'c'));
    expect(view.pendingApprovers).toHaveLength(1);
    expect(view.pendingApprovers[0].roles).toEqual([
      { id: 'b', name: 'Role B', approved: true },
      { id: 'c', name: 'Role C', approved: false },
    ]);
    expect(view.canDecide).toBe(true);
  });

  test('nothing is pending once the document is approved', () => {
    const d = doc([{ name: 'L', mode: 'ANY', roles: [role('a')] }]);
    recordApproval(d, user('u1', 'a'));
    expect(approvalView(d, user('u2', 'a'))).toEqual({ pendingApprovers: [], canDecide: false });
  });
});

describe('assertDifferentUser', () => {
  test('the maker cannot complete the next control step', () => {
    expect(() => assertDifferentUser('maker', user('maker'), 'harus orang lain')).toThrow('harus orang lain');
  });

  test('someone else can, and nobody is stopped when the control is off', () => {
    expect(() => assertDifferentUser('maker', user('other'), 'harus orang lain')).not.toThrow();
    expect(() => assertDifferentUser('maker', user('maker'), 'harus orang lain', false)).not.toThrow();
  });
});
