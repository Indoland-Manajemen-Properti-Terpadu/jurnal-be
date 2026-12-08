const { APPROVAL_STEPS } = require('../../../src/modules/approval/approval.catalog');
const { ACCESS_ROLE_DEFAULT, MENU } = require('../../../src/constant/roles');
const engine = require('../../../src/modules/approval/approval.engine');
const verification = require('../../../src/modules/purchaseRequest/purchaseRequest.verification');

const actor = (id, role) => ({ id, _id: id, accessRole: [{ _id: role }] });
const level = (name, role) => ({ name, mode: 'ANY', roles: [{ role, name }] });

describe('purchase request verification approval', () => {
  test('is a configurable purchase step with the former verifiers as defaults', () => {
    expect(APPROVAL_STEPS.PURCHASE_REQUEST_VERIFY).toMatchObject({
      feature: 'PURCHASE',
      menuId: MENU.PURCHASE_FPPBJ_VERIFY,
      parentMenuId: MENU.PURCHASE_FPPBJ,
      supportsAmount: false,
      defaultRoles: [ACCESS_ROLE_DEFAULT.ACCOUNTANT, ACCESS_ROLE_DEFAULT.PAY_CLERK],
    });
  });

  test('waits for each configured level without changing procurement approval', () => {
    const request = {
      status: 'SUBMITTED',
      createdBy: 'maker',
      requestApproval: { approvals: [] },
      approvalPlan: [level('Pengadaan', 'procurement')],
      approvalStage: null,
    };
    verification.startVerification(request, [level('Finance', 'finance'), level('Manager', 'manager')]);
    expect(verification.approveVerification(request, actor('first', 'finance'), 'sesuai')).toBe(false);
    expect(request.status).toBe('SUBMITTED');
    expect(request.requestApproval.approvalStage).toBe(1);
    expect(engine.canDecide(request.requestApproval, actor('first', 'manager'))).toBe(false);
    expect(verification.approveVerification(request, actor('second', 'manager'), 'setuju')).toBe(true);
    expect(request.status).toBe('VERIFIED');
    expect(request.verifiedBy).toBe('second');
    expect(request.requestApproval.approvalStage).toBeNull();
    expect(request.approvalPlan[0].name).toBe('Pengadaan');
    expect(request.approvalStage).toBeNull();
  });

  test('return stops the request approval and resubmission starts again at the first level', () => {
    const request = { createdBy: 'maker', status: 'SUBMITTED', requestApproval: { approvals: [] } };
    const plan = [level('Finance', 'finance'), level('Manager', 'manager')];
    verification.startVerification(request, plan);
    verification.approveVerification(request, actor('first', 'finance'));
    verification.rejectVerification(request, actor('second', 'manager'), 'Perbaiki jumlah');
    expect(request).toMatchObject({ status: 'RETURNED', returnNote: 'Perbaiki jumlah' });
    expect(request.requestApproval).toMatchObject({
      approvalStage: null,
      approvals: [],
      rejectionReason: 'Perbaiki jumlah',
    });
    verification.startVerification(request, plan);
    expect(request.requestApproval).toMatchObject({ approvalStage: 0, approvals: [] });
    expect(request.requestApproval.rejectionReason).toBeUndefined();
  });
});
