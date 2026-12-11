const {
  parseEmails,
  invalidEmails,
  resolveOrderRecipients,
  buildOrderEmail,
} = require('../../../src/modules/purchaseOrder/purchaseOrder.email');

describe('recipients of the order email', () => {
  test('reads lists and comma or semicolon separated text, without blanks or duplicates', () => {
    expect(parseEmails(' A@x.co ; b@x.co,a@x.co, ')).toEqual(['a@x.co', 'b@x.co']);
    expect(parseEmails(['a@x.co', 'b@x.co, c@x.co'])).toEqual(['a@x.co', 'b@x.co', 'c@x.co']);
    expect(parseEmails(undefined)).toEqual([]);
  });

  test('goes to the vendor emails unless addresses are given; the CC skips them', () => {
    expect(resolveOrderRecipients({ vendorEmails: ['po@alfa.co.id'], cc: 'boss@me.co, po@alfa.co.id' })).toEqual({
      to: ['po@alfa.co.id'],
      cc: ['boss@me.co'],
    });
    expect(resolveOrderRecipients({ to: 'sales@alfa.co.id', vendorEmails: ['po@alfa.co.id'] }).to).toEqual([
      'sales@alfa.co.id',
    ]);
    expect(resolveOrderRecipients({ vendorEmails: [] }).to).toEqual([]);
  });

  test('finds addresses that are not emails', () => {
    expect(invalidEmails(['a@x.co', 'salah', 'b@x'])).toEqual(['salah', 'b@x']);
  });
});

describe('buildOrderEmail', () => {
  const order = {
    transactionNumber: 'PO/2026/11/0001',
    isService: false,
    total: 3108000,
    expectedDate: '2026-11-10T00:00:00+07:00',
    termSnapshot: { name: 'Net 30' },
  };

  test('names the document, amount, delivery date, term and the note', () => {
    const { subject, text } = buildOrderEmail({ order, vendorName: 'PT Alfa', precision: 0, message: 'Kirim ke gudang' });
    expect(subject).toBe('Purchase Order PO/2026/11/0001');
    expect(text).toContain('Yth. PT Alfa');
    expect(text).toContain('Purchase Order (PO) PO/2026/11/0001 sebesar Rp 3.108.000');
    expect(text).toContain('pengiriman yang diharapkan: 10/11/2026');
    expect(text).toContain('Termin pembayaran: Net 30.');
    expect(text).toContain('Kirim ke gudang');
  });

  test('a work order is an SPK', () => {
    const { subject, text } = buildOrderEmail({ order: { ...order, isService: true }, precision: 2 });
    expect(subject).toBe('SPK PO/2026/11/0001');
    expect(text).toContain('Surat Perintah Kerja (SPK)');
    expect(text).toContain('Yth. Bapak/Ibu');
  });
});
