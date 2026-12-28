const Joi = require('joi');
const { resolvePeriod, periodFilter, inPeriod } = require('../../../src/modules/purchase/purchase.period');
const querySchema = require('../../../src/modules/purchase/purchase.period.validation');
const { buildPurchaseList } = require('../../../src/modules/purchase/purchase.list.calc');

const now = new Date('2026-05-15T10:00:00Z');

test.each([
  ['this_month', '2026-05-01', '2026-05-31'],
  ['last_month', '2026-04-01', '2026-04-30'],
  ['this_quarter', '2026-04-01', '2026-06-30'],
  ['this_year', '2026-01-01', '2026-12-31'],
  ['last_year', '2025-01-01', '2025-12-31'],
])('%s includes the complete calendar period', (period, startDate, endDate) => {
  expect(resolvePeriod({ period }, now)).toMatchObject({ startDate, endDate });
});

test('default month follows Jakarta at the UTC month boundary, including leap day', () => {
  expect(resolvePeriod({}, new Date('2024-01-31T18:00:00Z'))).toMatchObject({
    startDate: '2024-02-01',
    endDate: '2024-02-29',
  });
});

test('custom dates include the entire final Jakarta day after Joi converts dates', () => {
  const { value, error } = Joi.object(querySchema).validate({
    period: 'custom',
    startDate: '2026-05-01',
    endDate: '2026-05-31',
  });
  expect(error).toBeUndefined();
  expect(periodFilter(value).transactionDate).toEqual({
    $gte: new Date('2026-04-30T17:00:00Z'),
    $lte: new Date('2026-05-31T16:59:59.999Z'),
  });
  const period = resolvePeriod(value);
  expect(inPeriod('2026-05-31T16:59:59.999Z', period)).toBe(true);
  expect(inPeriod('2026-05-31T17:00:00Z', period)).toBe(false);
});

test('all dates and searches remove only the date predicate without changing the selected period', () => {
  expect(periodFilter({ period: 'all' }, now)).toEqual({});
  const query = { period: 'this_month', search: ' OLD-001 ', vendor: 'vendor-a', status: 'DRAFT' };
  expect(periodFilter(query, now)).toEqual({});
  expect(resolvePeriod(query, now)).toMatchObject({ selected: 'this_month', mode: 'all', searchAllDates: true });
  expect(query.vendor).toBe('vendor-a');
  expect(periodFilter({ search: ' ' }, now)).toHaveProperty('transactionDate');
});

test('open-ended custom dates work and invalid or reversed periods are rejected', () => {
  expect(Joi.object(querySchema).validate({ endDate: '2026-05-31' }).error).toBeUndefined();
  expect(periodFilter({ endDate: '2026-05-31' }).transactionDate.$gte).toBeUndefined();
  expect(() => resolvePeriod({ period: 'custom' })).toThrow('Isi dari atau sampai tanggal');
  expect(() => resolvePeriod({ startDate: '2026-06-01', endDate: '2026-05-31' })).toThrow('Rentang tanggal tidak valid');
  expect(() => resolvePeriod({ period: 'invalid' })).toThrow('Periode tidak valid');
});

test.each(['returns', 'expenses'])('%s export shows the chosen period and adds raw totals before rounding', (kind) => {
  const docs = [1, 2].map((n) => ({
    transactionNumber: `DOC-${n}`,
    transactionDate: '2025-06-12',
    amounts: { gross: 1.2345, remaining: 1.2345 },
    finalAmount: 1.2345,
    total: 1.2345,
    remainingAmount: 1.2345,
  }));
  const report = buildPurchaseList(kind, docs, { precision: 3, period: resolvePeriod({ period: 'last_year' }, now) });
  expect(report.period).toBe('2025-01-01 s.d. 2025-12-31');
  expect(report.precision).toBe(3);
  expect(report.foot[0].filter((cell) => typeof cell === 'number')).toContain(2.469);
});
