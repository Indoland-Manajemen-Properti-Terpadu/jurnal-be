const { APPROVAL_EVENT } = require('../../../src/modules/notification/approvalNotify.events');
const { BILL_TYPE, EXPENSE_STAGE } = require('../../../src/modules/purchaseBill/purchaseBill.constant');
const {
  expenseApprovalEvent,
  expenseEventActor,
} = require('../../../src/modules/purchaseBill/purchaseBill.expenseNotification');

describe('expense notification events', () => {
  test('notifies approval recipients when an expense is submitted', () => {
    expect(
      expenseApprovalEvent(
        { type: BILL_TYPE.EXPENSE, approvalStage: 0, approvals: [] },
        { stageModified: true, approvalStage: 0, approvals: [] }
      )
    ).toBe(APPROVAL_EVENT.SUBMITTED);
  });

  test('notifies the submitter when an expense is returned', () => {
    const doc = { type: BILL_TYPE.EXPENSE, expenseStage: EXPENSE_STAGE.RETURNED };
    expect(expenseApprovalEvent(doc, { expenseStageModified: true, approvalStage: null, approvals: [] })).toBe(
      APPROVAL_EVENT.RETURNED
    );
  });

  test('uses the latest expense actor as the notification sender', () => {
    expect(expenseEventActor({ createdBy: 'maker', expenseLog: [{ by: 'approver' }] })).toBe('approver');
  });
});
