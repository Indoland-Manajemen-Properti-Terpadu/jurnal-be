const required = require('../../../src/modules/purchase/purchase.required');

// 23 Nov 2026, 10:00 in Jakarta
const NOW = new Date('2026-11-23T03:00:00Z');
const fields = (errors) => errors.map((e) => e.field);

describe('dates in Jakarta', () => {
  test('today is not after today, tomorrow is', () => {
    expect(required.isAfterToday('2026-11-23', NOW)).toBe(false);
    expect(required.isAfterToday('2026-11-24', NOW)).toBe(true);
  });

  test('just after midnight in Jakarta the new day is already today', () => {
    // 24 Nov 00:30 in Jakarta is still 23 Nov in UTC
    const earlyMorning = new Date('2026-11-23T17:30:00Z');
    expect(required.isAfterToday('2026-11-24', earlyMorning)).toBe(false);
  });
});

describe('requestSubmitErrors (FPPBJ)', () => {
  const base = { transactionDate: '2026-11-20', requiredDate: '2026-12-01', iom: { date: '2026-11-19' } };

  test('a complete request has no error', () => {
    expect(required.requestSubmitErrors(base, NOW)).toEqual([]);
  });

  test('needs the needed-by date, not before the request date', () => {
    expect(fields(required.requestSubmitErrors({ ...base, requiredDate: null }, NOW))).toEqual(['requiredDate']);
    expect(fields(required.requestSubmitErrors({ ...base, requiredDate: '2026-11-19' }, NOW))).toEqual(['requiredDate']);
  });

  test('the request date may not be in the future nor before the IOM date', () => {
    expect(
      fields(required.requestSubmitErrors({ ...base, transactionDate: '2026-11-24', requiredDate: '2026-12-01' }, NOW))
    ).toEqual(['transactionDate']);
    expect(fields(required.requestSubmitErrors({ ...base, iom: { date: '2026-11-21' } }, NOW))).toEqual(['iom.date']);
  });
});

describe('quoteSubmitErrors (penawaran)', () => {
  const items = [{ _id: 'a' }, { _id: 'b' }];
  const complete = {
    vendor: 'v1',
    quotationNumber: 'QT-1',
    validUntil: '2026-12-31',
    leadDays: 0,
    paymentTerm: 't1',
    attachments: ['m1'],
    lines: [
      { requestItem: 'a', unitPrice: 1000, specification: 'A4 80gsm' },
      { requestItem: 'b', unitPrice: 2000, specification: 'Tinta hitam' },
    ],
  };

  test('a complete quotation passes; a lead time of 0 days counts as filled', () => {
    expect(required.quoteSubmitErrors(items, [complete])).toEqual([]);
  });

  test('names every missing field of the quotation, with the vendor name', () => {
    const errors = required.quoteSubmitErrors(items, [{ vendor: 'v1', lines: [] }], () => 'CV Maju');
    expect(fields(errors)).toEqual([
      'quotes[0].quotationNumber',
      'quotes[0].validUntil',
      'quotes[0].leadDays',
      'quotes[0].paymentTerm',
      'quotes[0].attachments',
      'quotes[0].lines.unitPrice',
      'quotes[0].lines.specification',
    ]);
    expect(errors[0].message).toBe('Penawaran CV Maju: isi no. penawaran');
  });

  test('every requested item needs a price above 0 and a specification', () => {
    const zero = { ...complete, lines: [{ ...complete.lines[0], unitPrice: 0 }, complete.lines[1]] };
    const noSpec = { ...complete, lines: [complete.lines[0], { ...complete.lines[1], specification: ' ' }] };
    const missingItem = { ...complete, lines: [complete.lines[0]] };
    expect(fields(required.quoteSubmitErrors(items, [zero]))).toEqual(['quotes[0].lines.unitPrice']);
    expect(fields(required.quoteSubmitErrors(items, [noSpec]))).toEqual(['quotes[0].lines.specification']);
    expect(fields(required.quoteSubmitErrors(items, [missingItem]))).toEqual([
      'quotes[0].lines.unitPrice',
      'quotes[0].lines.specification',
    ]);
  });
});

describe('receiptErrors and BAPP approval', () => {
  test('a FPB needs the delivery note number, a BAPP its BAPP number', () => {
    expect(required.receiptErrors({ isService: false, transactionDate: '2026-11-23' }, NOW)[0].message).toBe(
      'Isi no. surat jalan'
    );
    expect(required.receiptErrors({ isService: true, transactionDate: '2026-11-23', fileCount: 1 }, NOW)[0].message).toBe(
      'Isi no. BAPP'
    );
  });

  test('the receipt date may not be in the future', () => {
    expect(fields(required.receiptErrors({ deliveryNote: 'SJ-1', transactionDate: '2026-11-24' }, NOW))).toEqual([
      'transactionDate',
    ]);
  });

  test('a BAPP is recorded only with its signed file, a FPB needs none', () => {
    const base = { deliveryNote: 'BAPP-1', transactionDate: '2026-11-23' };
    expect(fields(required.receiptErrors({ ...base, isService: true }, NOW))).toEqual(['attachments']);
    expect(required.receiptErrors({ ...base, isService: true }, NOW)[0].message).toBe('Unggah BAPP bertanda tangan');
    expect(required.receiptErrors({ ...base, isService: true, fileCount: 1 }, NOW)).toEqual([]);
    expect(required.receiptErrors({ ...base, isService: false }, NOW)).toEqual([]);
  });

  test('a BAPP is approved only with its signed file', () => {
    expect(fields(required.serviceAcceptanceApprovalErrors({ attachments: [] }))).toEqual(['attachments']);
    expect(required.serviceAcceptanceApprovalErrors({ attachments: ['m1'] })).toEqual([]);
  });
});

describe('bill, payment request and payment voucher', () => {
  test('a bill date may not be in the future', () => {
    expect(fields(required.billDateErrors({ transactionDate: '2026-11-24' }, NOW))).toEqual(['transactionDate']);
    expect(required.billDateErrors({ transactionDate: '2026-11-23' }, NOW)).toEqual([]);
  });

  test('a down payment request needs the proforma invoice; a settlement does not', () => {
    expect(fields(required.paymentRequestSubmitErrors({ attachments: [] }, { isAdvance: true }))).toEqual(['attachments']);
    expect(required.paymentRequestSubmitErrors({ attachments: [] }, { isAdvance: false })).toEqual([]);
  });

  test('a voucher is issued only when the vendor has a bank account', () => {
    const data = { transactionDate: '2026-11-23' };
    expect(fields(required.voucherIssueErrors(data, { bankAccounts: [] }, NOW))).toEqual(['vendor.bankAccounts']);
    expect(fields(required.vendorBankErrors({ bankAccounts: [] }))).toEqual(['vendor.bankAccounts']);
    expect(required.vendorBankErrors({ bankAccounts: [{ accountNumber: '123' }] })).toEqual([]);
    expect(fields(required.voucherIssueErrors(data, { bankAccounts: [{ accountNumber: '' }] }, NOW))).toEqual([
      'vendor.bankAccounts',
    ]);
    expect(required.voucherIssueErrors(data, { bankAccounts: [{ accountNumber: '123' }] }, NOW)).toEqual([]);
  });

  test('paying needs the transfer reference and proof, on a date from the voucher date to today', () => {
    const voucher = { transactionDate: '2026-11-20', attachments: [] };
    expect(fields(required.voucherPayErrors(voucher, {}, NOW))).toEqual(['referenceNumber', 'attachments']);
    const ready = { ...voucher, attachments: ['m1'] };
    expect(required.voucherPayErrors(ready, { referenceNumber: 'TRF-1', paidAt: '2026-11-22' }, NOW)).toEqual([]);
    expect(fields(required.voucherPayErrors(ready, { referenceNumber: 'TRF-1', paidAt: '2026-11-19' }, NOW))).toEqual([
      'paidAt',
    ]);
    expect(fields(required.voucherPayErrors(ready, { referenceNumber: 'TRF-1', paidAt: '2026-11-24' }, NOW))).toEqual([
      'paidAt',
    ]);
  });
});
