const ExcelJS = require('exceljs');
const XLSX = require('xlsx');
const { createContactExportWorkbook } = require('../../../src/modules/contact/contact.export');
const { buildContactFilter } = require('../../../src/modules/contact/contact.rules');
const validation = require('../../../src/modules/contact/contact.validations');
const { DEFINITIONS } = require('../../../src/modules/productImport/productImport.columns');
const { readRows } = require('../../../src/modules/productImport/productImport.file');
const { inspectRows } = require('../../../src/modules/productImport/productImport.rules');
const { context, id } = require('../product/import.fixtures');

const definition = DEFINITIONS.CONTACT;
const contact = {
  displayName: 'CV Mitra',
  contactType: ['Pelanggan', 'Supplier'],
  contactGroups: [id(11)],
  emails: ['Vendor@example.com', 'finance@example.com'],
  identity: { type: 'KTP', number: '0123456789012345' },
  phones: { mobile: '081234567890', telephone: '021234567', fax: '00123' },
  bankAccounts: [
    { bankName: 'Bank Central Asia (BCA)', accountNumber: '00123456', accountHolder: 'CV Mitra', branch: 'Pusat' },
  ],
  mappingAccount: { arAccount: id(9), apAccount: id(13), defaultPaymentTerm: 45 },
  addresses: {
    billing: { general: 'Jalan Satu', detail: { zipCode: '00123', province: 'Jawa Barat', city: 'Kota Bandung' } },
    shipping: {
      isSameAsBilling: false,
      general: 'Jalan Dua',
      detail: { zipCode: '00456', province: 'Bali', city: 'Kota Denpasar' },
    },
  },
  otherInfo: 'Catatan kontak',
  external_id: '001-EXT',
};

const preview = async (contacts, ctx = context) => {
  const workbook = createContactExportWorkbook(contacts, context);
  const bytes = await workbook.xlsx.writeBuffer();
  const rows = readRows(bytes, 'contacts-export.xlsx', definition);
  return { workbook, bytes, rows, inspected: inspectRows('CONTACT', definition, rows, ctx, 3) };
};

test('real export bytes preserve 45 days, both account references, emails and zero-prefixed text through the live importer', async () => {
  const { bytes, inspected } = await preview([contact]);
  const saved = new ExcelJS.Workbook();
  await saved.xlsx.load(bytes);
  const sheet = saved.getWorksheet('Template Kontak');
  const headers = sheet.getRow(5).values.slice(1);
  expect(headers).toEqual(expect.arrayContaining(['Nama Tampilan *', 'Akun Piutang', 'Akun Hutang', 'Termin (hari)']));
  expect(headers).not.toContain('Default Payment Term');
  expect(sheet.getCell(6, headers.indexOf('Nomor Identitas') + 1).numFmt).toBe('@');
  expect(inspected[0].errors).toEqual([]);
  expect(inspected[0].payload).toMatchObject(contact);
  expect(inspected[0].values).toMatchObject({
    termDays: 45,
    arAccount: '1-20001 · Piutang',
    apAccount: '2-10001 · Hutang',
    identityNumber: '0123456789012345',
    bankNumber: '00123456',
    mobile: '081234567890',
    billingZip: '00123',
  });
});

test.each([0, 45, 365])('export keeps the exact numeric term %i without depending on payment-term names', async (days) => {
  const { inspected } = await preview([
    { ...contact, mappingAccount: { ...contact.mappingAccount, defaultPaymentTerm: days } },
  ]);
  expect(inspected[0].errors).toEqual([]);
  expect(inspected[0].payload.mappingAccount.defaultPaymentTerm).toBe(days);
});

test('legacy English export columns retain terms, account codes and addresses instead of silently defaulting', () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      [
        'Display Name',
        'Contact Type',
        'Emails',
        'AR Account Code',
        'AP Account Code',
        'Default Payment Term',
        'Billing Address',
        'Billing Zip Code',
        'Billing Province',
        'Billing City',
        'Shipping Same As Billing',
        'Bank Name',
        'Bank Account Number',
        'Bank Account Holder',
      ],
      [
        'Legacy',
        'Supplier',
        'legacy@example.com',
        '1-20001',
        '2-10001',
        '45',
        'Jalan Satu',
        '00123',
        'Jawa Barat',
        'Kota Bandung',
        'TRUE',
        'BCA',
        '001234',
        'Legacy',
      ],
    ]),
    'Contacts Template'
  );
  const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  const rows = readRows(bytes, 'old-export.xlsx', definition);
  const [result] = inspectRows('CONTACT', definition, rows, context, 3);
  expect(result.errors).toEqual([]);
  expect(result.payload).toMatchObject({
    mappingAccount: contact.mappingAccount,
    bankAccounts: [{ accountNumber: '001234' }],
    addresses: { billing: contact.addresses.billing, shipping: { isSameAsBilling: true, general: 'Jalan Satu' } },
  });
  rows[0].values.termDays = 'Net 45';
  const [invalid] = inspectRows('CONTACT', definition, rows, context, 3);
  expect(invalid.errors).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'termDays' })]));
});

test('duplicate checks inspect every exported email, including secondary emails', async () => {
  const { inspected } = await preview([contact], {
    ...context,
    existing: [{ displayName: 'cv mitra', emails: ['FINANCE@example.com'] }],
  });
  expect(inspected[0].errors).toContainEqual({
    field: 'email',
    message: 'Kombinasi nama tampilan dan email sudah terdaftar.',
  });
});

test.each([
  { bankAccounts: [...contact.bankAccounts, contact.bankAccounts[0]] },
  { addresses: { ...contact.addresses, billing: { detail: { rt: '001' } } } },
])('export warns and import rejects data the simple template cannot represent', async (changes) => {
  const { inspected } = await preview([{ ...contact, ...changes }]);
  expect(inspected[0].errors).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ field: 'importError', message: expect.stringContaining('Gunakan form kontak') }),
    ])
  );
  expect(inspected[0].payload).not.toHaveProperty('importError');
});

test.each([{ arAccount: id(4) }, { arAccount: id(7) }, { apAccount: id(9) }, { arAccount: id(99) }])(
  'an invalid or unavailable exported mapping is rejected instead of being erased',
  async (mapping) => {
    const { inspected } = await preview([{ ...contact, mappingAccount: { ...contact.mappingAccount, ...mapping } }]);
    expect(inspected[0].errors.some(({ field }) => ['arAccount', 'apAccount'].includes(field))).toBe(true);
  }
);

test('list and export use the same site, literal search, type and archived conditions', () => {
  const filter = buildContactFilter('site-a', { search: '  A.B[1]  ', contactType: 'Pelanggan, Supplier', archived: true });
  expect(filter).toMatchObject({
    site: 'site-a',
    deleted: { $in: [true, false] },
    contactType: { $in: ['Pelanggan', 'Supplier'] },
  });
  expect(filter.$or[0].displayName.test('A.B[1]')).toBe(true);
  expect(filter.$or[0].displayName.test('AxB1')).toBe(false);
  expect(buildContactFilter('site-b')).toEqual({ site: 'site-b', deleted: false });
  const { error, value } = validation.exportContacts.query.validate({
    search: 'CV',
    contactType: 'Supplier',
    archived: 'true',
    page: '2',
    limit: '10',
  });
  expect(error).toBeUndefined();
  expect(value.archived).toBe(true);
});

test('form and import validation return Indonesian messages and the correct preview column keys', () => {
  const { error } = validation.createContact.body.validate(
    { displayName: 'Nama', contactType: [], emails: ['invalid'] },
    { abortEarly: false }
  );
  expect(error.message).toContain('Alamat email tidak valid.');
  expect(error.message).toContain('Tipe kontak');
  expect(error.message).not.toMatch(/must|emails\[0\]|contactType/);
  const [result] = inspectRows(
    'CONTACT',
    definition,
    [{ rowNumber: 6, values: { displayName: 'Nama', contactType: '', email: 'invalid' } }],
    context,
    3
  );
  expect(result.errors).toContainEqual({ field: 'email', message: 'Alamat email tidak valid.' });
  expect(result.errors.some(({ field }) => field === 'emails')).toBe(false);
  expect(result.errors.every(({ message }) => !message.includes('must'))).toBe(true);
});
