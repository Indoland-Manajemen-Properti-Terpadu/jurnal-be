const { resolveRecipients, buildQuoteEmail } = require('../../../src/modules/saleQuote/saleQuote.email');

describe('resolveRecipients', () => {
  test('takes the first list that has an address', () => {
    expect(resolveRecipients(undefined, [], ['a@x.id'], ['b@x.id'])).toEqual(['a@x.id']);
  });

  test('trims, lowercases, drops blanks and duplicates', () => {
    expect(resolveRecipients([' A@X.id ', '', 'a@x.id', null, 'b@x.id'])).toEqual(['a@x.id', 'b@x.id']);
  });

  test('is empty when no list has an address', () => {
    expect(resolveRecipients(undefined, null, [], [''])).toEqual([]);
  });

  test('an explicit list wins over the saved one', () => {
    expect(resolveRecipients(['new@x.id'], ['old@x.id'])).toEqual(['new@x.id']);
  });
});

describe('buildQuoteEmail', () => {
  const quote = {
    transactionNumber: 'PNW-2026-00001',
    validUntil: new Date('2026-11-15T00:00:00Z'),
    total: 3600000.5,
  };

  test('subject carries the number', () => {
    expect(buildQuoteEmail({ quote, customerName: 'Budi', precision: 2 }).subject).toBe('Penawaran PNW-2026-00001');
  });

  test('text names the customer, the total with the given precision and the validity date', () => {
    const { text } = buildQuoteEmail({ quote, customerName: 'Budi', precision: 2 });
    expect(text).toContain('Yth. Budi');
    expect(text).toContain('Rp 3.600.000,50');
    expect(text).toContain('15/11/2026');
    expect(buildQuoteEmail({ quote, customerName: 'Budi', precision: 0 }).text).toContain('Rp 3.600.001');
  });

  test('includes the message only when there is one', () => {
    expect(
      buildQuoteEmail({ quote, customerName: 'Budi', precision: 2, message: 'Terima kasih atas minatnya' }).text
    ).toContain('Terima kasih atas minatnya');
    expect(buildQuoteEmail({ quote, customerName: 'Budi', precision: 2, message: '  ' }).text).not.toMatch(/\n\n\n/);
  });

  test('falls back to "Pelanggan" without a name', () => {
    expect(buildQuoteEmail({ quote, customerName: '', precision: 2 }).text).toContain('Yth. Pelanggan');
  });
});
