const { convertLegacyFlow, convertWaiting } = require('../../../src/modules/pettyCash/pettyCash.legacy');
const { APPROVAL_STEPS, FINANCE_ONLY_LEVELS } = require('../../../src/modules/approval/approval.catalog');
const { MENU } = require('../../../src/constant/roles');
const engine = require('../../../src/modules/approval/approval.engine');

const bmCf = [
  { name: 'Building Manager', mode: 'ANY', roles: [{ id: 'bm', name: 'Building Manager' }], minAmount: 0 },
  { name: 'Chief Finance', mode: 'ANY', roles: [{ id: 'cf', name: 'Chief Finance' }], minAmount: 0 },
];
const financeOnly = [{ name: 'Finance', mode: 'ANY', roles: [{ id: 'fin', name: 'Accountant' }], minAmount: 0 }];

describe('convertLegacyFlow', () => {
  test('a count waiting at Chief Finance keeps its place and the approval of Building Manager', () => {
    const at = new Date('2026-11-01');
    const { set, unset } = convertLegacyFlow(
      { status: 'SUBMITTED', approvalFlow: ['BM', 'CF'], approvalStage: 'CF', approvals: [{ level: 'BM', by: 'u1', at }] },
      bmCf
    );
    expect(set.approvalStage).toBe(1);
    expect(set.approvalPlan.map((l) => l.name)).toEqual(['Building Manager', 'Chief Finance']);
    expect(set.approvals).toEqual([{ level: 0, role: 'bm', by: 'u1', at }]);
    expect(unset).toEqual(['approvalFlow']);
  });

  test('a document submitted before the flow was stored follows Building Manager then Chief Finance', () => {
    const { set } = convertLegacyFlow({ status: 'SUBMITTED', approvalFlow: [], approvalStage: 'BM' }, bmCf);
    expect(set.approvalStage).toBe(0);
    expect(set.approvalPlan).toHaveLength(2);
  });

  test('a Finance-only document on a site whose rule has two levels keeps one level', () => {
    const { set } = convertLegacyFlow({ status: 'SUBMITTED', approvalFlow: ['FINANCE'], approvalStage: 'FINANCE' }, bmCf);
    expect(set.approvalPlan).toHaveLength(1);
    expect(set.approvalPlan[0].name).toBe('Building Manager');
    expect(set.approvalStage).toBe(0);
  });

  test('old levels beyond the rule take its last level', () => {
    const { set } = convertLegacyFlow({ status: 'SUBMITTED', approvalFlow: ['BM', 'CF'], approvalStage: 'BM' }, financeOnly);
    expect(set.approvalPlan.map((l) => l.name)).toEqual(['Finance', 'Finance']);
  });

  test('a finished document is not waiting', () => {
    const { set } = convertLegacyFlow(
      { status: 'APPROVED', approvalFlow: ['FINANCE'], approvalStage: null, approvals: [] },
      financeOnly
    );
    expect(set.approvalStage).toBeNull();
  });

  test('a rule without levels leaves no plan and nothing waiting', () => {
    const { set } = convertLegacyFlow({ status: 'SUBMITTED', approvalFlow: ['FINANCE'], approvalStage: 'FINANCE' }, []);
    expect(set.approvalPlan).toEqual([]);
    expect(set.approvalStage).toBeNull();
  });

  test('the converted document can be approved by the engine', () => {
    const { set } = convertLegacyFlow(
      { status: 'SUBMITTED', approvalFlow: ['BM', 'CF'], approvalStage: 'BM', approvals: [] },
      bmCf
    );
    const doc = { ...set };
    const manager = { _id: 'u1', accessRole: ['bm'] };
    expect(engine.recordApproval(doc, manager, undefined, { segregation: false })).toBe(false);
    expect(doc.approvalStage).toBe(1);
    const finance = { _id: 'u2', accessRole: ['cf'] };
    expect(engine.recordApproval(doc, finance, undefined, { segregation: false })).toBe(true);
  });
});

describe('convertWaiting', () => {
  test('a voucher waiting for its single step waits at the first level', () => {
    const waiting = convertWaiting(financeOnly);
    expect(waiting.stage).toBe(0);
    expect(waiting.plan).toEqual([{ name: 'Finance', mode: 'ANY', roles: [{ role: 'fin', name: 'Accountant' }] }]);
  });

  test('is null when the rule has no level', () => {
    expect(convertWaiting([])).toBeNull();
  });
});

describe('petty cash approval steps', () => {
  const steps = Object.values(APPROVAL_STEPS).filter((s) => s.feature === 'PETTY_CASH');

  test('the six steps are registered, each with its own approval menu under the petty cash menu', () => {
    expect(steps.map((s) => s.key).sort()).toEqual(
      [
        'PETTY_CASH_ADVANCE',
        'PETTY_CASH_ADVANCE_VERIFY',
        'PETTY_CASH_COUNT',
        'PETTY_CASH_REIMBURSEMENT',
        'PETTY_CASH_VOUCHER',
        'PETTY_CASH_VOUCHER_VERIFY',
      ].sort()
    );
    expect(new Set(steps.map((s) => s.menuId)).size).toBe(steps.length);
    steps.forEach((s) => {
      expect(s.parentMenuId).toBe(MENU.PETTY_CASH);
      expect(Object.values(MENU)).toContain(s.menuId);
    });
  });

  test('counts and reimbursements default to Building Manager then Chief Finance', () => {
    [APPROVAL_STEPS.PETTY_CASH_COUNT, APPROVAL_STEPS.PETTY_CASH_REIMBURSEMENT].forEach((step) => {
      expect(step.defaultLevels.map((l) => l.roles[0])).toEqual(['Building Manager', 'Chief Finance']);
    });
  });

  test('the Finance-only default is one level held by Accountant', () => {
    expect(FINANCE_ONLY_LEVELS).toHaveLength(1);
    expect(FINANCE_ONLY_LEVELS[0].roles).toEqual(['Accountant']);
  });
});
