const { APPROVAL_EVENT, approvalEvent } = require('../../../src/modules/notification/approvalNotify.events');

describe('approvalEvent', () => {
  test('waiting level that just changed is a submission', () => {
    expect(approvalEvent({ stageModified: true, rejectedModified: false, approvalStage: 0, approvals: [] })).toBe(
      APPROVAL_EVENT.SUBMITTED
    );
  });
  test('rejection clears the stage and sets rejectedAt', () => {
    expect(approvalEvent({ stageModified: true, rejectedModified: true, approvalStage: null, approvals: [] })).toBe(
      APPROVAL_EVENT.REJECTED
    );
  });
  test('last approval clears the stage and keeps approvals', () => {
    expect(
      approvalEvent({ stageModified: true, rejectedModified: false, approvalStage: null, approvals: [{ level: 0 }] })
    ).toBe(APPROVAL_EVENT.APPROVED);
  });
  test('unrelated save and partial approval of an ALL level are ignored', () => {
    expect(approvalEvent({ stageModified: false, rejectedModified: false, approvalStage: 0, approvals: [] })).toBeNull();
    expect(approvalEvent({ stageModified: false, rejectedModified: false, approvalStage: null, approvals: [] })).toBeNull();
  });
});
