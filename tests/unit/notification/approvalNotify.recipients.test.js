const { ACCESS_ROLE_DEFAULT } = require('../../../src/constant/roles');
const { APPROVAL_MODE } = require('../../../src/modules/approval/approval.catalog');
const { eligibleApprovalRecipients } = require('../../../src/modules/notification/approvalNotify.recipients');

const currentDoc = () => ({
  site: 'site-1',
  createdBy: 'maker',
  approvalPlan: [
    { mode: APPROVAL_MODE.ANY, roles: [{ role: 'role-1' }] },
    { mode: APPROVAL_MODE.ALL, roles: [{ role: 'role-2' }, { role: 'role-3' }] },
  ],
  approvalStage: 1,
  approvals: [{ level: 1, role: 'role-2', by: 'previous-approver' }],
});

const user = (id, roleIds, overrides = {}) => ({
  _id: id,
  site: 'site-1',
  isActive: true,
  role: 'user',
  accessRole: roleIds.map((_id) => ({ _id })),
  ...overrides,
});

describe('eligibleApprovalRecipients', () => {
  test('targets only active users who can decide the current open role in the same site', () => {
    const doc = currentDoc();
    const currentApprover = user('current-approver', ['role-3']);
    const alreadyApprovedRole = user('already-approved', ['role-2']);
    const futureLevelRole = user('future-approver', ['role-1']);
    const inactiveApprover = user('inactive-approver', ['role-3'], { isActive: false });
    const otherSiteApprover = user('other-site-approver', ['role-3'], { site: 'site-2' });

    expect(
      eligibleApprovalRecipients(
        doc,
        [currentApprover, alreadyApprovedRole, futureLevelRole, inactiveApprover, otherSiteApprover],
        'submitter'
      )
    ).toEqual([currentApprover]);
  });

  test('includes Super Admin through the approval engine override', () => {
    const superAdmin = user('super-admin', [], {
      accessRole: [{ name: ACCESS_ROLE_DEFAULT.SUPERADMIN, isDefault: true }],
    });

    expect(eligibleApprovalRecipients(currentDoc(), [superAdmin], 'submitter')).toEqual([superAdmin]);
  });

  test('honors separation of duties and never notifies the event sender', () => {
    const makerApprover = user('maker', ['role-3']);
    const senderApprover = user('sender', ['role-3']);

    expect(eligibleApprovalRecipients(currentDoc(), [makerApprover], 'another-user', { segregation: true })).toEqual([]);
    expect(eligibleApprovalRecipients(currentDoc(), [senderApprover], 'sender', { segregation: false })).toEqual([]);
  });
});
