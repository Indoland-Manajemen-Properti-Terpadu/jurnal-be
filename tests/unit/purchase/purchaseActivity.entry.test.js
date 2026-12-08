const { approvalMeta, buildEntry, textOf, viewOf } = require('../../../src/modules/purchaseActivity/purchaseActivity.entry');

const plan = [
  { name: 'Tingkat 1', mode: 'ANY', roles: [{ role: 'r1', name: 'Chief Finance' }] },
  { name: 'Tingkat 2', mode: 'ANY', roles: [{ role: 'r2', name: 'Building Manager' }] },
];

describe('approvalMeta', () => {
  test('the level just approved, the number of levels and the role that filled it', () => {
    const doc = { approvalPlan: plan, approvals: [{ level: 0, role: 'r1', by: 'u1', note: 'ok' }] };
    expect(approvalMeta(doc)).toEqual({
      level: 0,
      levelName: 'Tingkat 1',
      totalLevels: 2,
      roleId: 'r1',
      roleName: 'Chief Finance',
    });
  });

  test('the second approval is level 1 of 2', () => {
    const doc = {
      approvalPlan: plan,
      approvals: [
        { level: 0, role: 'r1' },
        { level: 1, role: 'r2' },
      ],
    };
    expect(approvalMeta(doc)).toMatchObject({ level: 1, totalLevels: 2, roleName: 'Building Manager' });
  });

  test('a given level (the one that waits before a rejection)', () => {
    expect(approvalMeta({ approvalPlan: plan, approvals: [] }, 1)).toMatchObject({
      level: 1,
      levelName: 'Tingkat 2',
      totalLevels: 2,
      roleId: null,
    });
  });

  test('a document without plan has no steps', () => {
    expect(approvalMeta({})).toEqual({ level: null, levelName: null, totalLevels: null, roleId: null, roleName: null });
  });
});

describe('entries', () => {
  test('an entry keeps the document, who, when and the note', () => {
    const at = new Date('2026-11-25T10:00:00Z');
    const entry = buildEntry({
      site: 's1',
      documentType: 'PAYMENT_REQUEST',
      document: { _id: 'd1', transactionNumber: 'PP/2026/11/0001' },
      action: 'REJECT',
      by: { _id: 'u1' },
      note: '  Nominal salah ',
      level: 0,
      totalLevels: 2,
      at,
    });
    expect(entry).toMatchObject({
      document: 'd1',
      documentNumber: 'PP/2026/11/0001',
      action: 'REJECT',
      stage: 'REQUEST',
      level: 0,
      totalLevels: 2,
      by: 'u1',
      note: 'Nominal salah',
      at,
    });
  });

  test('reads as one sentence: approval says its step and role', () => {
    expect(textOf({ action: 'APPROVE', level: 0, totalLevels: 2, roleName: 'Chief Finance' })).toBe(
      'Disetujui, langkah 1 dari 2 (Chief Finance)'
    );
    expect(textOf({ action: 'REJECT', level: 1, totalLevels: 2 })).toBe('Ditolak, langkah 2 dari 2');
    expect(textOf({ action: 'SUBMIT', level: null })).toBe('Diajukan');
    expect(textOf({ action: 'RETURN' })).toBe('Dikembalikan');
  });

  test('the log lists oldest first, steps from 1, with the name of who acted', () => {
    const entries = [
      {
        _id: 'b',
        action: 'APPROVE',
        stage: 'PROCUREMENT',
        level: 0,
        totalLevels: 2,
        roleId: 'r1',
        roleName: 'Chief Finance',
        by: 'u2',
        at: '2026-11-02',
        note: 'ok',
      },
      { _id: 'a', action: 'SUBMIT', stage: 'PROCUREMENT', level: null, by: 'u1', at: '2026-11-01', note: '' },
    ];
    const users = new Map([
      ['u1', { id: 'u1', name: 'Andi' }],
      ['u2', { id: 'u2', name: 'Sari' }],
    ]);
    const view = viewOf(entries, users);
    expect(view.map((v) => v.action)).toEqual(['SUBMIT', 'APPROVE']);
    expect(view[1]).toMatchObject({
      step: 1,
      totalSteps: 2,
      role: { id: 'r1', name: 'Chief Finance' },
      by: { id: 'u2', name: 'Sari' },
      stageLabel: 'Pengadaan',
      text: 'Disetujui, langkah 1 dari 2 (Chief Finance)',
    });
    expect(view[0].step).toBeNull();
  });
});
