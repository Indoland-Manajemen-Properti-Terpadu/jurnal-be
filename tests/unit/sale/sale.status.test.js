const { getDisplayStatus, buildDisplayStatusFilter } = require('../../../src/modules/sale/sale.status');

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
