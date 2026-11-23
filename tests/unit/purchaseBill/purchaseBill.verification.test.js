const { verificationErrors } = require('../../../src/modules/purchaseBill/purchaseBill.verification');

const complete = {
  source: 'RECEIPT',
  vendorInvoiceNumber: 'INV-001',
  vendorInvoiceTotal: 1110000,
  taxAmount: 110000,
  attachmentKinds: [
    { media: 'm1', kind: 'VENDOR_INVOICE' },
    { media: 'm2', kind: 'TAX_INVOICE' },
  ],
};

const fields = (bill) => verificationErrors(bill).map((e) => e.field);

describe('verificationErrors', () => {
  test('a complete bill has no error', () => {
    expect(verificationErrors(complete)).toEqual([]);
  });

  test('an empty draft names every missing item, each with its field and message', () => {
    const errors = verificationErrors({
      source: 'RECEIPT',
      vendorInvoiceNumber: '',
      vendorInvoiceTotal: null,
      taxAmount: 5,
      attachmentKinds: [],
    });
    expect(errors.map((e) => e.field)).toEqual([
      'vendorInvoiceNumber',
      'vendorInvoiceFile',
      'vendorInvoiceTotal',
      'taxInvoiceFile',
    ]);
    expect(errors.every((e) => typeof e.message === 'string' && e.message.length > 0)).toBe(true);
  });

  test('the vendor invoice total is required only for a bill made from receipts', () => {
    expect(fields({ ...complete, vendorInvoiceTotal: null })).toEqual(['vendorInvoiceTotal']);
    expect(fields({ ...complete, source: 'ORDER', vendorInvoiceTotal: null })).toEqual([]);
    expect(fields({ ...complete, source: 'MANUAL', vendorInvoiceTotal: null })).toEqual([]);
  });

  test('a total of zero is a total', () => {
    expect(fields({ ...complete, vendorInvoiceTotal: 0 })).toEqual([]);
  });

  test('the tax invoice file is required only when the bill has VAT', () => {
    const noTaxFile = { ...complete, attachmentKinds: [{ media: 'm1', kind: 'VENDOR_INVOICE' }] };
    expect(fields(noTaxFile)).toEqual(['taxInvoiceFile']);
    expect(fields({ ...noTaxFile, taxAmount: 0 })).toEqual([]);
  });

  test('a file of another kind is not the vendor invoice, and a blank number does not count', () => {
    expect(
      fields({
        ...complete,
        vendorInvoiceNumber: '   ',
        attachmentKinds: [
          { media: 'm1', kind: 'OTHER' },
          { media: 'm2', kind: 'TAX_INVOICE' },
        ],
      })
    ).toEqual(['vendorInvoiceNumber', 'vendorInvoiceFile']);
  });
});
