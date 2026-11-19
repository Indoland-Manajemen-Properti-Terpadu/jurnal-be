const { bucketOf } = require('../../../src/modules/purchaseBill/purchaseBill.aging');

// receivables use the same aging buckets as payables: days past the invoice due date
describe('receivables aging bucket', () => {
  test.each([
    [-5, 'current'],
    [0, 'current'],
    [1, 'days1to30'],
    [30, 'days1to30'],
    [31, 'days31to60'],
    [90, 'days61to90'],
    [91, 'over90'],
  ])('%i days past due is %s', (days, bucket) => {
    expect(bucketOf(days)).toBe(bucket);
  });
});
