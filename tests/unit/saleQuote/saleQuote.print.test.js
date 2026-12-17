const { buildQuoteDocument } = require('../../../src/modules/saleQuote/saleQuote.print');

const quote = {
  transactionNumber: 'PNW-2026-00001',
  transactionDate: new Date('2026-11-01T03:00:00Z'),
  validUntil: new Date('2026-11-15T03:00:00Z'),
  status: 'SENT',
  customer: { displayName: 'Budi', companyName: 'PT Maju' },
  items: [
    { product: { name: 'Sewa Unit' }, description: 'ignored', quantity: 2, unitPrice: 500, taxAmount: 110, amount: 1000 },
    { product: null, description: 'Jasa pasang', quantity: 1, unitPrice: 0.5, taxAmount: 0, amount: 0.5 },
    { product: null, description: '', quantity: 1, unitPrice: 0, taxAmount: 0, amount: 0 },
  ],
  subtotal: 1000.5,
  discountAmount: 0,
  taxAmount: 110,
  total: 1110.5,
  unitTower: 'Tower A / Unit 12-03',
  terms: 'Pembayaran 14 hari',
  message: 'Terima kasih atas minatnya',
  memo: 'Catatan internal: diskon boleh sampai 10%',
};
const totalOf = (doc, label) => doc.totals.find(([l]) => l === label)[1];

describe('buildQuoteDocument', () => {
  test('uses the given precision for every amount', () => {
    const zero = buildQuoteDocument(quote, 0);
    const three = buildQuoteDocument(quote, 3);
    expect(totalOf(zero, 'Total')).toBe('1.111');
    expect(totalOf(three, 'Total')).toBe('1.110,500');
    expect(zero.rows[0][3]).toBe('500');
    expect(three.rows[0][3]).toBe('500,000');
  });

  test('the item name falls back from product to description to a dash', () => {
    const doc = buildQuoteDocument(quote, 2);
    expect(doc.rows.map((r) => r[1])).toEqual(['Sewa Unit', 'Jasa pasang', '-']);
  });

  test('shows the validity date, the customer and the number', () => {
    const doc = buildQuoteDocument(quote, 2);
    expect(doc.number).toBe('PNW-2026-00001');
    expect(doc.party).toEqual(['Pelanggan', 'PT Maju']);
    expect(doc.meta).toEqual(expect.arrayContaining([['Berlaku sampai', '15/11/2026']]));
  });

  test('puts the terms and the message in the notes, never the internal memo', () => {
    const doc = buildQuoteDocument(quote, 2);
    expect(doc.memo).toContain('Pembayaran 14 hari');
    expect(doc.memo).toContain('Terima kasih atas minatnya');
    expect(doc.memo).not.toContain('Catatan internal');
  });

  test('shows the unit / tower when there is one', () => {
    expect(buildQuoteDocument(quote, 2).meta).toEqual(expect.arrayContaining([['Unit / Tower', 'Tower A / Unit 12-03']]));
    expect(buildQuoteDocument({ ...quote, unitTower: '' }, 2).meta.map(([label]) => label)).not.toContain('Unit / Tower');
  });

  test('has no notes when terms and message are empty', () => {
    expect(buildQuoteDocument({ ...quote, terms: '', message: '' }, 2).memo).toBe('');
  });

  test('prints per-line tax corrections and the net quote amount', () => {
    const taxed = {
      ...quote,
      items: [
        {
          ...quote.items[0],
          taxBreakdown: [
            { name: 'PPN 11%', effect: 'add', amount: 110 },
            { name: 'PPh 23', effect: 'deduct', amount: 25 },
          ],
        },
      ],
      taxBreakdown: [
        { name: 'PPN 11%', effect: 'add', amount: 110 },
        { name: 'PPh 23', effect: 'deduct', amount: 25 },
      ],
      finalAmount: 1085,
    };
    const doc = buildQuoteDocument(taxed, 2);
    expect(doc.rows[0][1]).toContain('PPN 11%, PPh 23');
    expect(totalOf(doc, 'PPh 23')).toBe('-25,00');
    expect(totalOf(doc, 'Total')).toBe('1.085,00');
  });
});
