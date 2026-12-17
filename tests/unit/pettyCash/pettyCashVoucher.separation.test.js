jest.mock('../../../src/config/logger', () => ({ info: jest.fn() }));
jest.mock('../../../src/modules/pettyCash/pettyCashVoucher.model', () => ({ PettyCashVoucher: { findOne: jest.fn() } }));
jest.mock('../../../src/modules/tax/tax.model', () => ({ Tax: {} }));
jest.mock('../../../src/modules/pettyCash/pettyCashAttachment.service', () => ({
  listAttachments: jest.fn().mockResolvedValue([]),
}));
jest.mock('../../../src/modules/pettyCash/pettyCashEvidence.service', () => ({ releaseEvidence: jest.fn() }));
jest.mock('../../../src/modules/pettyCash/pettyCash.common', () => ({
  populateUser: jest.fn(),
  populateAccount: jest.fn(),
  runInTransaction: jest.fn(),
  lockFund: jest.fn(),
  assertStatus: jest.fn(),
  assertApprovalLevel: jest.fn(),
  assertDifferentUsers: jest.fn(),
  recordApproval: jest.fn(),
  recordRejection: jest.fn(),
  audit: jest.fn(),
  appendCashBook: jest.fn(),
  withApprovalView: jest.fn((doc) => doc),
  fail: (status, code, message) => Object.assign(new Error(message), { statusCode: status }),
}));

const common = require('../../../src/modules/pettyCash/pettyCash.common');
const { PettyCashVoucher } = require('../../../src/modules/pettyCash/pettyCashVoucher.model');
const service = require('../../../src/modules/pettyCash/pettyCashVoucher.service');

const ctx = { site: 'site', actor: { id: 'cashier' } };
let fund;
let voucher;

beforeEach(() => {
  jest.clearAllMocks();
  fund = { _id: 'fund', custodian: 'cashier' };
  voucher = {
    _id: 'voucher',
    fund,
    requestedBy: 'someone-else',
    status: 'PENDING_FINANCE_VERIFICATION',
    approvalStage: 0,
    pphDeclaration: 'NOT_REQUIRED',
    save: jest.fn(),
  };
  PettyCashVoucher.findOne.mockReturnValue({
    session: jest.fn().mockResolvedValue(voucher),
    populate: jest.fn().mockResolvedValue(voucher),
  });
  common.runInTransaction.mockImplementation((fn) => fn({}));
  common.lockFund.mockResolvedValue(fund);
  common.assertDifferentUsers.mockImplementation(async (f, user, actor) => {
    if (user === actor && !f.singleUserOverride) throw new Error('SoD');
  });
  common.recordApproval.mockImplementation(async (doc, f, excluded, txCtx) => {
    await Promise.all(excluded.map(([user]) => common.assertDifferentUsers(f, user, txCtx.actor.id)));
    return true;
  });
});

test.each(['verify', 'return'])(
  'Finance %s rejects the custodian even when another person created the voucher',
  async (action) => {
    const call =
      action === 'verify'
        ? service.financeVerifyVoucher('voucher', { pphReviewed: true }, ctx)
        : service.financeReturnVoucher('voucher', 'Perbaiki', ctx);
    await expect(call).rejects.toThrow('SoD');
    expect(voucher.save).not.toHaveBeenCalled();
  }
);

test('the explicit single-user fund override still permits Finance verification', async () => {
  fund.singleUserOverride = true;
  await service.financeVerifyVoucher('voucher', { pphReviewed: true }, ctx);
  expect(voucher.status).toBe('PENDING_REIMBURSE');
  expect(voucher.save).toHaveBeenCalled();
});

test.each(['DRAFT', 'REJECTED'])('voiding a %s voucher never refunds cash that was not disbursed', async (status) => {
  Object.assign(voucher, { status, source: 'DIRECT' });
  await service.voidVoucher('voucher', 'Batal draf', ctx);
  expect(voucher.status).toBe('VOID');
  expect(common.appendCashBook).not.toHaveBeenCalled();
});
