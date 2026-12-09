const { canDecide, submittedAt } = require('../../../src/modules/stock/opname.approval');

const pending = (overrides = {}) => ({
  status: 'pending_approval',
  createdBy: 'maker',
  history: [{ action: 'Dikirim untuk persetujuan', user: 'submitter' }],
  ...overrides,
});

describe('opname approval actions', () => {
  test('only approvers who were not involved may decide', () => {
    expect(canDecide(pending(), 'reviewer', { canApprove: true })).toBe(true);
    expect(canDecide(pending(), 'maker', { canApprove: true })).toBe(false);
    expect(canDecide(pending(), 'submitter', { canApprove: true })).toBe(false);
    expect(canDecide(pending(), 'reviewer', { canApprove: false })).toBe(false);
  });

  test('Super Admin may decide a pending opname even when they prepared it', () => {
    expect(canDecide(pending({ createdBy: 'admin' }), 'admin', { canApprove: true, isSuperAdmin: true })).toBe(true);
  });

  test('completed opnames are never decision actions', () => {
    expect(canDecide(pending({ status: 'posted' }), 'admin', { canApprove: true, isSuperAdmin: true })).toBe(false);
  });

  test('reports the latest submit time for action aging', () => {
    const first = new Date('2026-12-01T10:00:00.000Z');
    const latest = new Date('2026-12-08T10:00:00.000Z');
    expect(
      submittedAt({
        createdAt: new Date('2026-11-30T10:00:00.000Z'),
        history: [
          { action: 'Dikirim untuk persetujuan', at: first },
          { action: 'Ditolak', at: new Date('2026-12-02T10:00:00.000Z') },
          { action: 'Dikirim untuk persetujuan', at: latest },
        ],
      })
    ).toBe(latest);
  });
});
