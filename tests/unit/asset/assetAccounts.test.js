const { accountTypeIssues, startDateProblem } = require('../../../src/modules/asset/asset.accounts');

const acc = (categoryID, accountNumber = '1-1', name = 'Akun') => ({ accountNumber, name, category: { categoryID } });

describe('asset.accounts', () => {
  test('accepts accounts of the category their role needs', () => {
    expect(accountTypeIssues({ assetAccount: acc('AT'), accumDeprAccount: acc('DA'), deprExpenseAccount: acc('BOP') })).toEqual([]);
    expect(accountTypeIssues({ assetAccount: acc('AT'), deprExpenseAccount: acc('BLN') })).toEqual([]);
  });

  test('reports every account of the wrong category (the Kas Kecil / Biaya Air PAM case)', () => {
    const issues = accountTypeIssues({
      assetAccount: acc('KB', '1-10001', 'Kas Kecil'),
      accumDeprAccount: acc('BOP', '5-10002', 'Biaya Air PAM'),
      deprExpenseAccount: acc('KB', '1-10002', 'Kas Kecil Kasir'),
    });
    expect(issues.map((i) => i.field)).toEqual(['assetAccount', 'accumDeprAccount', 'deprExpenseAccount']);
    expect(issues[0].message).toContain('Aktiva Tetap');
  });

  test('flags an account without a category', () => {
    expect(accountTypeIssues({ assetAccount: { accountNumber: '1', name: 'x' } })).toHaveLength(1);
  });

  test('depreciation cannot start before the acquisition date', () => {
    expect(startDateProblem('2026-10-01', '2026-11-18')).not.toBeNull();
    expect(startDateProblem('2026-11-18', new Date('2026-11-18T00:00:00Z'))).toBeNull();
    expect(startDateProblem(null, '2026-11-18')).toBeNull();
  });
});
