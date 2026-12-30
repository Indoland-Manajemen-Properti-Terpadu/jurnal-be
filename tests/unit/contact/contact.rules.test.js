const {
  CONTACT_ACCOUNT_RULES,
  getAccountsToCheck,
  getAccountCategoryError,
  findCategoryViolations,
  normalizeIdentityNumber,
  getIdentityError,
  getNpwpError,
  normalizeBankAccounts,
  resolvePaymentTermDays,
  findDuplicateDisplayNames,
  displayNameMatcher,
} = require('../../../src/modules/contact/contact.rules');
const contactValidation = require('../../../src/modules/contact/contact.validations');

const acc = (id, categoryID, name = `Akun ${id}`) => ({
  _id: id,
  accountNumber: id,
  name,
  category: { categoryID, name: categoryID },
});
const rule = (key) => CONTACT_ACCOUNT_RULES.find((item) => item.key === key);

describe('contact AR/AP account category rules', () => {
  test('accepts a receivable account as AR and a payable account as AP', () => {
    const checks = getAccountsToCheck({ arAccount: 'a1', apAccount: 'a2' });
    expect(findCategoryViolations(checks, [acc('a1', 'AR'), acc('a2', 'AP')])).toEqual([]);
  });

  test('rejects an expense account as AR (QA: 6-60007 imported as receivable)', () => {
    const error = getAccountCategoryError(rule('arAccount'), acc('6-60007', 'BOP', 'QA Akun Edit'));
    expect(error).toMatch(/Akun piutang 6-60007 - QA Akun Edit/);
    expect(error).toMatch(/harus Akun Piutang/);
  });

  test('rejects swapped categories and missing accounts', () => {
    const checks = getAccountsToCheck({ arAccount: 'a1', apAccount: 'a2' });
    expect(findCategoryViolations(checks, [acc('a1', 'AP')])).toEqual([
      expect.stringMatching(/Akun piutang/),
      'Akun hutang tidak ditemukan',
    ]);
  });

  test('skips empty and unchanged accounts', () => {
    expect(getAccountsToCheck({ arAccount: '', apAccount: null })).toEqual([]);
    expect(getAccountsToCheck(undefined)).toEqual([]);
    const checks = getAccountsToCheck({ arAccount: 'a1', apAccount: 'a3' }, { arAccount: { _id: 'a1' }, apAccount: 'a2' });
    expect(checks.map((check) => check.key)).toEqual(['apAccount']);
  });
});

describe('contact identity rules', () => {
  test('KTP number must be 16 digits', () => {
    expect(getIdentityError({ type: 'KTP', number: '123' })).toMatch(/16 digit/);
    expect(getIdentityError({ type: 'ktp', number: '32730123456700AB' })).toMatch(/16 digit/);
    expect(getIdentityError({ type: 'KTP', number: '3273012345670001' })).toBeNull();
  });

  test('other identity types and empty numbers are not checked', () => {
    expect(getIdentityError({ type: 'Passport', number: 'A123' })).toBeNull();
    expect(getIdentityError({ type: 'KTP', number: '' })).toBeNull();
    expect(getIdentityError(null)).toBeNull();
  });

  test('turns Excel numbers and hyperlink cells into text', () => {
    expect(normalizeIdentityNumber(3273012345670001)).toBe('3273012345670001');
    expect(normalizeIdentityNumber({ text: ' 123 ' })).toBe('123');
    expect(normalizeIdentityNumber(null)).toBe('');
  });
});

describe('contact bank accounts', () => {
  const full = { bankName: 'BCA', accountNumber: '123456789', accountHolder: 'PT Contoh', branch: '' };
  const base = { displayName: 'Vendor', contactType: ['Supplier'], emails: ['vendor@example.com'] };

  test('accepts a complete account and removes fully blank form rows', () => {
    expect(normalizeBankAccounts([{}, { bankName: ' ', accountNumber: '', accountHolder: null }, full])).toEqual([full]);
    const { error, value } = contactValidation.createContact.body.validate({ ...base, bankAccounts: [full, {}] });
    expect(error).toBeUndefined();
    expect(value.bankAccounts).toEqual([full]);
  });

  test.each([
    [{ accountNumber: '123', accountHolder: 'PT Contoh' }, 'Nama bank'],
    [{ bankName: 'BCA', accountHolder: 'PT Contoh' }, 'Nomor rekening'],
    [{ bankName: 'BCA', accountNumber: '123' }, 'Nama pemilik rekening'],
    [{ branch: 'Jakarta' }, 'Nama bank'],
  ])('rejects a partially entered account', (bank, missing) => {
    expect(() => normalizeBankAccounts([bank])).toThrow(missing);
    const { error } = contactValidation.updateContact.body.validate({ bankAccounts: [bank] });
    expect(error.message).toContain(missing);
  });
});

describe('default payment term on import', () => {
  const terms = [
    { name: 'Net 30', days: 30 },
    { name: 'Net 60', days: 60 },
  ];

  test('resolves a payment term name or a number of days', () => {
    expect(resolvePaymentTermDays('net 60', terms)).toBe(60);
    expect(resolvePaymentTermDays('45', terms)).toBe(45);
    expect(resolvePaymentTermDays(45, terms)).toBe(45);
    expect(resolvePaymentTermDays('45 hari', terms)).toBe(45);
    expect(resolvePaymentTermDays('', terms)).toBe(30);
  });

  test('rejects unknown text with the column name', () => {
    expect(() => resolvePaymentTermDays('Bulanan', terms)).toThrow(
      expect.objectContaining({ field: 'Default Payment Term', message: expect.stringMatching(/tidak ditemukan/) })
    );
  });
});

describe('display name uniqueness', () => {
  test('finds names used by several rows of the file', () => {
    const duplicates = findDuplicateDisplayNames([
      { rowNumber: 6, displayName: 'PT Maju' },
      { rowNumber: 7, displayName: ' pt maju ' },
      { rowNumber: 8, displayName: 'CV Lain' },
    ]);
    expect([...duplicates]).toEqual([['pt maju', [6, 7]]]);
  });

  test('matcher ignores case and surrounding spaces and escapes regex characters', () => {
    expect(displayNameMatcher('PT Maju (Jaya)').test('  pt maju (jaya) ')).toBe(true);
    expect(displayNameMatcher('PT Maju (Jaya)').test('PT Maju (Jaya) 2')).toBe(false);
    expect(displayNameMatcher('A.B').test('AxB')).toBe(false);
  });
});

describe('getNpwpError (PRO-72)', () => {
  test('accepts empty, 15 and 16 digits; rejects other lengths and formatting', () => {
    expect(getNpwpError('')).toBeNull();
    expect(getNpwpError(null)).toBeNull();
    expect(getNpwpError('012345678901234')).toBeNull();
    expect(getNpwpError('0123456789012345')).toBeNull();
    expect(getNpwpError('1234567890')).toBe('NPWP harus 15 atau 16 digit angka.');
    expect(getNpwpError('01.234.567.8-901.000')).toBe('NPWP harus 15 atau 16 digit angka.');
  });

  test('form create/update enforce it, API token (ProApps) and sync keep the loose rule', () => {
    const body = { displayName: 'A', contactType: ['Pelanggan'], emails: ['a@b.co'], npwp: '1234567890' };
    expect(contactValidation.createContact.body.validate(body).error.message).toBe('NPWP harus 15 atau 16 digit angka.');
    expect(contactValidation.updateContact.body.validate({ npwp: '123' }).error).toBeDefined();
    expect(contactValidation.createContact.body.validate(body, { context: { isApiToken: true } }).error).toBeUndefined();
    expect(contactValidation.syncContact.body.validate({ ...body, external_id: 'x' }).error).toBeUndefined();
  });

  test('schema messages use Indonesian labels instead of API paths', () => {
    const { error } = contactValidation.createContact.body.validate(
      { displayName: 'A', contactType: ['Pelanggan'], emails: ['a@b.co'], mappingAccount: { defaultPaymentTerm: 'x' } },
      { errors: { label: 'key' } }
    );
    expect(error.message).toBe('Termin harus berupa angka.');
  });
});
