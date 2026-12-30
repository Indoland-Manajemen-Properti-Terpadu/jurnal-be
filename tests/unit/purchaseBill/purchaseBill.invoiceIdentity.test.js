const {
  normalizeInvoiceNumber,
  invoiceIdentityChanged,
  invoiceNumberPattern,
  isVendorInvoice,
} = require('../../../src/modules/purchaseBill/purchaseBill.invoiceIdentity');

const bill = { site: 'site-a', vendor: 'vendor-a', vendorInvoiceNumber: 'RETEST-VND-1' };

test.each([undefined, null, '', ' \t\n '])('an empty draft number %p is not an invoice identity', (value) => {
  expect(normalizeInvoiceNumber(value)).toBe('');
});

test('case and repeated whitespace are ignored, but separators remain meaningful', () => {
  expect(normalizeInvoiceNumber('  retest-vnd-1\t a  ')).toBe('RETEST-VND-1 A');
  expect(invoiceNumberPattern('RETEST VND-1').test('\tReTest \t VND-1  ')).toBe(true);
  expect(invoiceNumberPattern('RETEST VND-1').test('RETESTVND-1')).toBe(false);
  expect(invoiceNumberPattern('RETEST-VND-1').test('RETEST/VND/1')).toBe(false);
});

test('regex characters in invoice numbers are literal and cannot match unrelated numbers', () => {
  const pattern = invoiceNumberPattern(' INV.*(1)[A]+?/$^\\ ');
  expect(pattern.test('inv.*(1)[a]+?/$^\\')).toBe(true);
  expect(pattern.test('INV-anything-1A')).toBe(false);
});

test('ordinary legacy edits and resending the same normalized number do not change the identity', () => {
  expect(invoiceIdentityChanged(bill, { ...bill, memo: 'New memo' })).toBe(false);
  expect(invoiceIdentityChanged(bill, { ...bill, vendorInvoiceNumber: ' retest-vnd-1 ' })).toBe(false);
  expect(invoiceIdentityChanged(bill, { ...bill, vendor: { _id: bill.vendor } })).toBe(false);
  expect(invoiceIdentityChanged(bill, { ...bill, transactionDate: '2026-12-28' })).toBe(false);
});

test.each(['site', 'vendor', 'vendorInvoiceNumber'])('changing %s requires a new uniqueness check', (field) => {
  expect(invoiceIdentityChanged(bill, { ...bill, [field]: 'changed' })).toBe(true);
});

test('legacy faktur records are included; Biaya recurring numbers and retention releases keep their own rules', () => {
  expect(isVendorInvoice(bill)).toBe(true);
  expect(isVendorInvoice({ ...bill, type: 'faktur', kind: 'BILL' })).toBe(true);
  expect(isVendorInvoice({ ...bill, type: 'biaya' })).toBe(false);
  expect(isVendorInvoice({ ...bill, kind: 'RETENTION_RELEASE' })).toBe(false);
});
