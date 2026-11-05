const {
  getDisplayStatus,
  buildDisplayStatusFilter,
  parseDisplayStatuses,
  buildPaymentStatusFilter,
  buildTransactionDateFilter,
  getSaleActions,
} = require('../../../src/modules/sale/sale.status');

const now = new Date('2026-11-04T10:00:00');

describe('getDisplayStatus', () => {
  test('draft and void keep their own status', () => {
    expect(getDisplayStatus({ status: 'DRAFT', remainingAmount: 100 }, now).code).toBe('DRAFT');
    expect(getDisplayStatus({ status: 'VOID', remainingAmount: 100 }, now).code).toBe('VOID');
  });

  test('a fully paid sale is Lunas', () => {
    expect(getDisplayStatus({ status: 'PAID', remainingAmount: 0, dueDate: new Date('2026-01-01') }, now)).toEqual({
      code: 'PAID',
      label: 'Lunas',
    });
  });

  test('an open sale past its due date is Jatuh Tempo, even when partly paid', () => {
    const dueDate = new Date('2026-11-03T00:00:00');
    expect(getDisplayStatus({ status: 'SENT', remainingAmount: 50, dueDate }, now).label).toBe('Jatuh Tempo');
    expect(getDisplayStatus({ status: 'PARTIAL_PAID', remainingAmount: 50, dueDate }, now).label).toBe('Jatuh Tempo');
  });

  test('an open sale due today or later is Belum Lunas', () => {
    expect(
      getDisplayStatus({ status: 'SENT', remainingAmount: 50, dueDate: new Date('2026-11-04T00:00:00') }, now).label
    ).toBe('Belum Lunas');
    expect(getDisplayStatus({ status: 'SENT', remainingAmount: 50, dueDate: new Date('2026-12-01') }, now).code).toBe(
      'UNPAID'
    );
  });
});

describe('buildDisplayStatusFilter', () => {
  test('overdue and unpaid split on today and both need an open balance', () => {
    const today = new Date('2026-11-04T00:00:00');
    const overdue = buildDisplayStatusFilter('OVERDUE', now);
    const unpaid = buildDisplayStatusFilter('UNPAID', now);
    expect(overdue.dueDate).toEqual({ $lt: today });
    expect(unpaid.dueDate).toEqual({ $gte: today });
    expect(overdue.remainingAmount).toEqual({ $gt: 0 });
    expect(unpaid.status.$nin).toEqual(expect.arrayContaining(['DRAFT', 'VOID', 'PAID']));
  });

  test('draft and paid select by stored status', () => {
    expect(buildDisplayStatusFilter('DRAFT', now)).toEqual({ status: 'DRAFT' });
    expect(buildDisplayStatusFilter('PAID', now).$or).toContainEqual({ status: 'PAID' });
  });
});

describe('buildPaymentStatusFilter', () => {
  test('accepts a comma separated list, an array or a single code', () => {
    expect(parseDisplayStatuses('UNPAID, PAID,OVERDUE')).toEqual(['UNPAID', 'PAID', 'OVERDUE']);
    expect(parseDisplayStatuses(['UNPAID', 'UNPAID'])).toEqual(['UNPAID']);
    expect(parseDisplayStatuses(undefined)).toEqual([]);
  });

  test('several statuses are OR-ed together', () => {
    const filter = buildPaymentStatusFilter('UNPAID,PAID,OVERDUE', false, now);
    expect(filter.$or).toHaveLength(3);
    expect(filter.$or[1]).toEqual(buildDisplayStatusFilter('PAID', now));
  });

  test('a single status gives the plain filter', () => {
    expect(buildPaymentStatusFilter('DRAFT', false, now)).toEqual({ status: 'DRAFT' });
  });

  test('excludeDraft alone and combined with statuses', () => {
    expect(buildPaymentStatusFilter(undefined, true, now)).toEqual({ status: { $ne: 'DRAFT' } });
    expect(buildPaymentStatusFilter('PAID,VOID', true, now).$and).toHaveLength(2);
  });

  test('nothing to filter returns null', () => {
    expect(buildPaymentStatusFilter(undefined, false, now)).toBeNull();
  });
});

describe('buildTransactionDateFilter', () => {
  test('covers whole days and is null without dates', () => {
    expect(buildTransactionDateFilter()).toBeNull();
    const range = buildTransactionDateFilter('2026-11-01', '2026-11-30');
    expect(range.$gte).toEqual(new Date('2026-11-01T00:00:00'));
    expect(range.$lte).toEqual(new Date('2026-11-30T23:59:59.999'));
  });
});

describe('getSaleActions', () => {
  test('draft made in the app can be edited and deleted', () => {
    expect(getSaleActions({ status: 'DRAFT', paidAmount: 0 })).toEqual({ canEdit: true, canDelete: true });
  });

  test('a sent sale can be edited but not deleted', () => {
    expect(getSaleActions({ status: 'SENT', paidAmount: 0 })).toEqual({ canEdit: true, canDelete: false });
  });

  test('paid and void sales cannot be edited', () => {
    expect(getSaleActions({ status: 'PAID' }).canEdit).toBe(false);
    expect(getSaleActions({ status: 'VOID' }).canEdit).toBe(false);
  });

  test('a sale created from ProApps can be neither edited nor deleted from the UI', () => {
    expect(getSaleActions({ status: 'DRAFT', createdByApi: true })).toEqual({ canEdit: false, canDelete: false });
  });
});
