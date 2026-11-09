const { renumberLiabilityAccount } = require('../../../src/modules/account/account.renumber');

describe('renumberLiabilityAccount', () => {
  test.each([
    ['2-40000', '2-10000'],
    ['2-40003', '2-10003'],
    ['2-10000', '2-20000'],
    ['2-20001', '2-30001'],
    ['2-30099', '2-40099'],
  ])('%s -> %s', (from, to) => expect(renumberLiabilityAccount(from)).toBe(to));

  test('leaves other accounts alone', () => {
    ['2-50000', '2-60001', '1-10000', '4-10001', null].forEach((n) => expect(renumberLiabilityAccount(n)).toBe(n));
  });
});
