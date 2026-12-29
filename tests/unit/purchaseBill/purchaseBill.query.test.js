const validation = require('../../../src/modules/purchaseBill/purchaseBill.validations');
const { buildPurchaseBillFilter } = require('../../../src/modules/purchaseBill/purchaseBill.query');
const {
  BILL_STATUS,
  BILL_TYPE,
  BILL_SOURCE,
  BILL_DISPLAY_STATUS,
  BILL_PAYABLE_STATUSES,
} = require('../../../src/modules/purchaseBill/purchaseBill.constant');

const tags = ['507f1f77bcf86cd799439011', '507f1f77bcf86cd799439012'];
const now = new Date('2026-12-28T09:00:00Z');
const today = new Date('2026-12-27T17:00:00Z');
const legacyInvoices = { $or: [{ type: BILL_TYPE.INVOICE }, { type: { $exists: false } }] };

describe('PRO-120 purchase bill tag filtering', () => {
  test.each([validation.getPurchaseBills, validation.exportList])(
    'list/export accepts scalar and repeated tag IDs',
    ({ query }) => {
      expect(query.validate({ tag: tags[0] }).value.tag).toBe(tags[0]);
      expect(query.validate({ tag: tags }).error).toBeUndefined();
      expect(query.validate({ tag: tags }).value.tag).toEqual(tags);
      expect(query.validate({ tag: [tags[0], 'invalid'] }).error).toBeDefined();
      expect(query.validate({ tag: [] }).error).toBeDefined();
      expect(query.validate({ tag: { $ne: null } }).error).toBeDefined();
    }
  );

  test('scalar requests retain their scope; selecting several tags uses OR within the same scope', () => {
    const query = {
      vendor: 'vendor-a',
      source: BILL_SOURCE.RECEIPT,
      purchaseOrder: 'order-a',
      goodsReceipt: 'receipt-a',
      status: [BILL_STATUS.VERIFIED, BILL_STATUS.PARTIAL_PAID],
      period: 'custom',
      startDate: '2026-12-01',
      endDate: '2026-12-28',
    };
    const expected = {
      site: 'site-a',
      ...legacyInvoices,
      vendor: 'vendor-a',
      source: BILL_SOURCE.RECEIPT,
      purchaseOrders: 'order-a',
      goodsReceipts: 'receipt-a',
      status: { $in: query.status },
      transactionDate: { $gte: new Date('2026-11-30T17:00:00Z'), $lte: new Date('2026-12-28T16:59:59.999Z') },
    };
    expect(buildPurchaseBillFilter('site-a', { ...query, tag: tags[0] }, { now })).toEqual({ ...expected, tags: tags[0] });
    expect(buildPurchaseBillFilter('site-a', { ...query, tag: tags }, { now })).toEqual({
      ...expected,
      tags: { $in: tags },
    });
    expect(query).not.toHaveProperty('tag');
  });

  test('vendor/number search spans dates while preserving tags, explicit vendor and invoice-only scope', () => {
    const search = { $or: [{ transactionNumber: { $regex: 'Vendor', $options: 'i' } }, { vendor: { $in: ['vendor-b'] } }] };
    const filter = buildPurchaseBillFilter(
      'site-a',
      { tag: tags, search: 'Vendor', vendor: 'vendor-a', status: BILL_STATUS.VERIFIED, period: 'this_month' },
      { search, now }
    );
    expect(filter).toEqual({
      site: 'site-a',
      vendor: 'vendor-a',
      tags: { $in: tags },
      status: { $in: [BILL_STATUS.VERIFIED] },
      $and: [legacyInvoices, search],
    });
  });

  test.each([BILL_TYPE.INVOICE, BILL_TYPE.EXPENSE, 'all'])('keeps explicit type %s with multi-tag selection', (type) => {
    const filter = buildPurchaseBillFilter('site-a', { type, tag: tags, period: 'all' });
    expect(filter).toEqual({ site: 'site-a', tags: { $in: tags }, ...(type === 'all' ? {} : { type }) });
  });

  test.each([
    [{ payable: true }, { status: { $in: BILL_PAYABLE_STATUSES }, remainingAmount: { $gt: 0 } }],
    [{ overdue: true }, { status: { $in: BILL_PAYABLE_STATUSES }, remainingAmount: { $gt: 0 }, dueDate: { $lt: today } }],
    [
      { displayStatus: BILL_DISPLAY_STATUS.OVERDUE },
      { status: { $in: BILL_PAYABLE_STATUSES }, remainingAmount: { $gt: 0 }, dueDate: { $lt: today } },
    ],
    [
      { displayStatus: BILL_DISPLAY_STATUS.UNPAID },
      { status: { $in: BILL_PAYABLE_STATUSES }, remainingAmount: { $gt: 0 }, dueDate: { $gte: today } },
    ],
    [
      { displayStatus: BILL_DISPLAY_STATUS.PAID },
      { status: { $in: [...BILL_PAYABLE_STATUSES, BILL_STATUS.PAID] }, remainingAmount: { $lte: 0 } },
    ],
    [{ displayStatus: BILL_DISPLAY_STATUS.DRAFT }, { status: BILL_STATUS.DRAFT }],
    [{ displayStatus: BILL_DISPLAY_STATUS.VOID }, { status: BILL_STATUS.VOID }],
  ])('preserves payment/display filters %p with multiple tags', (query, expected) => {
    expect(buildPurchaseBillFilter('site-a', { ...query, tag: tags, period: 'all' }, { now })).toEqual({
      site: 'site-a',
      ...legacyInvoices,
      tags: { $in: tags },
      ...expected,
    });
  });
});
