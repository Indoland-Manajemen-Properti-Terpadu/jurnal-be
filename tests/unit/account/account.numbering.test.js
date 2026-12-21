const {
  CATEGORY_NUMBER_PREFIX,
  accountNumberCategoryError,
  categoryImportLabel,
  resolveImportColumns,
  cellOf,
} = require('../../../src/modules/account/account.numbering');
const accountList = require('../../../src/models/migrations/account_migrations_data.json');

const BOP = { categoryID: 'BOP', name: 'Beban' };

describe('categoryImportLabel', () => {
  test.each([
    ['KB', 'Kas & Bank', '1-XXXX Kas & Bank'],
    ['AT', 'Aktiva Tetap', '1-XXXX Aktiva Tetap'],
    ['AP', 'Akun Hutang', '2-XXXX Akun Hutang'],
    ['EKU', 'Ekuitas', '3-XXXX Ekuitas'],
    ['BOP', 'Beban', '6-XXXX Beban'],
  ])('shows the account-number prefix for %s', (categoryID, name, label) => {
    expect(categoryImportLabel({ categoryID, name })).toBe(label);
  });
});

describe('accountNumberCategoryError', () => {
  test('rejects a number whose first digit is not the class of the category', () => {
    expect(accountNumberCategoryError('1-99901', BOP)).toMatch(/harus diawali angka 6/);
    expect(accountNumberCategoryError('1-99990', BOP)).not.toBeNull();
  });

  test('accepts a matching number, with or without the dash', () => {
    expect(accountNumberCategoryError('6-99901', BOP)).toBeNull();
    expect(accountNumberCategoryError(' 6100 ', BOP)).toBeNull();
    expect(accountNumberCategoryError('1-10001', { categoryID: 'KB' })).toBeNull();
    expect(accountNumberCategoryError('2-10001', { categoryID: 'AP' })).toBeNull();
  });

  test('does not check an unknown category or an empty number', () => {
    expect(accountNumberCategoryError('9-10000', { categoryID: 'CUSTOM' })).toBeNull();
    expect(accountNumberCategoryError('', BOP)).toBeNull();
    expect(accountNumberCategoryError('1-10000', null)).toBeNull();
  });

  test('every account of the default COA matches its category', () => {
    const wrong = accountList.filter((a) => accountNumberCategoryError(a.accountNumber, { categoryID: a.categoryId }));
    expect(wrong.map((a) => a.accountNumber)).toEqual([]);
    expect(new Set(accountList.map((a) => a.categoryId))).toEqual(new Set(Object.keys(CATEGORY_NUMBER_PREFIX)));
  });
});

describe('resolveImportColumns', () => {
  const TEMPLATE = [
    'Category',
    'Account Number',
    'Account Name',
    'Is Contra (Ya/Tidak)',
    'Default Tax (nama/kode pajak)',
    'Description',
    'Head Account Number',
  ];

  test('maps the template header', () => {
    const { columns, error } = resolveImportColumns(TEMPLATE);
    expect(error).toBeNull();
    expect(columns).toEqual({
      categoryID: 0,
      accountNumber: 1,
      name: 2,
      isContraText: 3,
      defaultTaxText: 4,
      desc: 5,
      headAccountNumber: 6,
    });
  });

  test('reads columns by name, not position, and ignores unknown columns', () => {
    const header = ['Nama Akun', 'Kode Akun', 'Kategori ID', 'Saldo Awal', 'deskripsi'];
    const { columns, error } = resolveImportColumns(header);
    expect(error).toBeNull();
    expect(columns).toEqual({ name: 0, accountNumber: 1, categoryID: 2, desc: 4 });

    const row = ['Kas', '1-10001', 'KB', 5000000, 'kas kecil'];
    expect(cellOf(row, columns, 'accountNumber')).toBe('1-10001');
    // no Is Contra column: empty (= Tidak), the Saldo Awal value is not read as Is Contra
    expect(cellOf(row, columns, 'isContraText')).toBe('');
  });

  test('rejects a file without the required columns', () => {
    const { error } = resolveImportColumns(['Kode', 'Nama', 'Saldo Awal']);
    expect(error).toMatch(/Category, Account Number, Account Name/);
    expect(resolveImportColumns(undefined).error).not.toBeNull();
  });

  test('rejects a column that appears twice', () => {
    const { error } = resolveImportColumns([...TEMPLATE, 'Nomor Akun']);
    expect(error).toMatch(/Kolom ganda: Nomor Akun/);
  });

  test('accepts the export header (template columns followed by information columns)', () => {
    const { error } = resolveImportColumns([...TEMPLATE, 'Category Name', 'Account Type', 'Balance']);
    expect(error).toBeNull();
  });

  test('distinguishes category names in new headers from codes in legacy headers', () => {
    expect(resolveImportColumns(TEMPLATE).categoryByName).toBe(true);
    expect(resolveImportColumns(['Nama Akun', 'Kategori *', 'Nomor Akun']).categoryByName).toBe(true);
    const legacy = resolveImportColumns(['Account Number', 'Account Name', 'Category ID']);
    expect(legacy.error).toBeNull();
    expect(legacy.categoryByName).toBe(false);
  });
});
