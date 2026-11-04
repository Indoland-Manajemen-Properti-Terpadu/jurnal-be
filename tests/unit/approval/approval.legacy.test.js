const { convertLegacyApproval } = require('../../../src/modules/approval/approval.legacy');

const levels = [
  { name: 'Persetujuan', mode: 'ANY', roles: [{ id: 'cf', name: 'Chief Finance' }], minAmount: 0 },
  { name: 'Nominal besar', mode: 'ALL', roles: [{ id: 'sa', name: 'Owner' }], minAmount: 1000000 },
];

describe('convertLegacyApproval', () => {
  test('a document waiting at its only level keeps waiting, against the first level of the rule', () => {
    const { set, unset } = convertLegacyApproval(
      { status: 'PENDING_APPROVAL', approvalFlow: ['PO'], approvalStage: 'PO', approvals: [] },
      levels
    );
    expect(set.approvalStage).toBe(0);
    expect(set.approvalPlan).toEqual([{ name: 'Persetujuan', mode: 'ANY', roles: [{ role: 'cf', name: 'Chief Finance' }] }]);
    expect(unset).toEqual(['approvalFlow']);
  });

  test('the old high-value level takes the second level of the rule and its approvals keep their place', () => {
    const at = new Date('2026-11-01');
    const { set } = convertLegacyApproval(
      {
        status: 'PENDING_APPROVAL',
        approvalFlow: ['PO', 'HIGH'],
        approvalStage: 'HIGH',
        approvals: [{ level: 'PO', by: 'u1', at, note: 'ok' }],
      },
      levels
    );
    expect(set.approvalStage).toBe(1);
    expect(set.approvalPlan.map((l) => l.name)).toEqual(['Persetujuan', 'Nominal besar']);
    expect(set.approvals).toEqual([{ level: 0, role: 'cf', by: 'u1', at, note: 'ok' }]);
  });

  test('without a second level the old high-value level uses the first', () => {
    const { set } = convertLegacyApproval(
      { status: 'PENDING_APPROVAL', approvalFlow: ['PAYMENT', 'HIGH'], approvalStage: 'PAYMENT', approvals: [] },
      [levels[0]]
    );
    expect(set.approvalPlan.map((l) => l.name)).toEqual(['Persetujuan', 'Persetujuan']);
  });

  test('a document that is not waiting keeps its history and waits for nothing', () => {
    const { set } = convertLegacyApproval(
      { status: 'APPROVED', approvalFlow: ['PR'], approvalStage: null, approvals: [{ level: 'PR', by: 'u1' }] },
      levels
    );
    expect(set.approvalStage).toBeNull();
    expect(set.approvals[0]).toMatchObject({ level: 0, role: 'cf', by: 'u1' });
  });

  test('a document that was never submitted has nothing to convert but the fields', () => {
    const { set, unset } = convertLegacyApproval({ status: 'DRAFT', approvalFlow: [], approvals: [] }, levels);
    expect(set).toEqual({ approvalPlan: [], approvalStage: null, approvals: [] });
    expect(unset).toEqual(['approvalFlow']);
  });

  test('without any rule level nothing waits (the document is not left pointing at a missing level)', () => {
    const { set } = convertLegacyApproval(
      { status: 'PENDING_APPROVAL', approvalFlow: ['PR'], approvalStage: 'PR', approvals: [] },
      []
    );
    expect(set.approvalStage).toBeNull();
    expect(set.approvalPlan).toEqual([]);
  });
});
