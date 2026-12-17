const { canDecide, canRequestAdvance, canCheckAdvance } = require('../../../src/modules/pettyCash/pettyCash.approvalPolicy');

const actor = { id: 'requester', accessRole: ['finance'] };
const pending = (extra = {}) => ({
  approvalPlan: [{ name: 'Finance', mode: 'ANY', roles: [{ role: 'finance', name: 'Finance' }] }],
  approvalStage: 0,
  approvals: [],
  ...extra,
});

test('a requester cannot decide their own document when separation is enabled', () => {
  expect(canDecide(pending(), actor, { singleUserOverride: false }, [{ _id: 'requester' }])).toBe(false);
});

test('the explicit fund override permits the requester who holds the waiting role', () => {
  expect(canDecide(pending(), actor, { singleUserOverride: true }, ['requester'])).toBe(true);
});

test('the override never grants a role or revives a completed approval', () => {
  expect(canDecide(pending(), { id: 'other', accessRole: [] }, { singleUserOverride: true })).toBe(false);
  expect(canDecide(pending({ approvalStage: null }), actor, { singleUserOverride: true })).toBe(false);
});

test('a previous approver cannot fill the next level without an override', () => {
  const doc = pending({ approvals: [{ level: -1, by: { id: 'requester' }, role: 'manager' }] });
  expect(canDecide(doc, actor, { singleUserOverride: false })).toBe(false);
  expect(canDecide(doc, actor, { singleUserOverride: true })).toBe(true);
});

test('Finance cannot verify a settlement checked by the same custodian', () => {
  expect(canDecide(pending(), actor, {}, ['staff', { id: 'requester' }])).toBe(false);
  expect(canDecide(pending(), actor, {}, ['staff', 'custodian'])).toBe(true);
});

test('missing fund settings and unauthenticated actors cannot bypass separation', () => {
  expect(canDecide(pending(), actor, null, ['requester'])).toBe(false);
  expect(canDecide(pending(), null, { singleUserOverride: true })).toBe(false);
});

test('a sole custodian cannot request their own cash under strict separation, but an explicit override allows it', () => {
  const fund = { custodian: { id: 'requester' }, singleUserOverride: false };
  expect(canRequestAdvance(fund, actor)).toBe(false);
  expect(canRequestAdvance({ ...fund, singleUserOverride: true }, actor)).toBe(true);
  expect(canRequestAdvance(fund, { id: 'staff' })).toBe(true);
});

test('custodian decisions are independent from Finance flags and follow fund separation', () => {
  const fund = { custodian: 'cashier' };
  expect(canCheckAdvance(fund, { id: 'cashier' }, 'staff')).toBe(true);
  expect(canCheckAdvance(fund, { id: 'staff' }, 'staff')).toBe(false);
  expect(canCheckAdvance(fund, { id: 'cashier' }, 'cashier')).toBe(false);
  expect(canCheckAdvance({ ...fund, singleUserOverride: true }, { id: 'cashier' }, 'cashier')).toBe(true);
  expect(canCheckAdvance(fund, { id: 'admin', role: 'superadmin' }, 'staff')).toBe(true);
});
