const { referenceUpdatePath } = require('../../../src/modules/account/account.referencePaths');

test('single account references need no array filter', () => {
  expect(referenceUpdatePath({ path: 'advanceAccount' })).toBe('advanceAccount');
});

test('voucher lines and existing nested arrays retain their array filters', () => {
  expect(referenceUpdatePath({ arrayPath: 'lines', path: 'expenseAccount' })).toBe('lines.$[el].expenseAccount');
  expect(referenceUpdatePath({ arrayPath: 'history.lines', path: 'account' })).toBe('history.$[].lines.$[el].account');
});

test('settlement is an object: only its lines are updated as an array', () => {
  expect(
    referenceUpdatePath({
      arrayPath: 'settlement.lines',
      path: 'expenseAccount',
      updatePath: 'settlement.lines.$[el].expenseAccount',
    })
  ).toBe('settlement.lines.$[el].expenseAccount');
});
