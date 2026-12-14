const { buildOrderDocument } = require('../../../src/modules/saleOrder/saleOrder.print');
const { buildOrderEmail } = require('../../../src/modules/saleOrder/saleOrder.email');
const { assertTransition, getDisplayStatus } = require('../../../src/modules/saleOrder/saleOrder.logic');
const { attachRefs } = require('../../../src/modules/sale/saleDocument.refs');
const validation = require('../../../src/modules/saleOrder/saleOrder.validations');

const order = {
  transactionNumber: 'SO/2026/11/0002',
  transactionDate: new Date('2026-11-19T03:00:00Z'),
  targetDate: new Date('2026-12-01T03:00:00Z'),
  status: 'CONFIRMED',
  customer: { displayName: 'Budi', companyName: 'PT Mitra' },
  deliveryAddress: 'Tower A lt 3',
  items: [{ product: { name: 'Jasa AC' }, quantity: 2, unitPrice: 500000, taxAmount: 110000, amount: 1000000 }],
  subtotal: 1000000,
  discountAmount: 0,
  taxAmount: 110000,
  total: 1110000,
  terms: 'Bayar 30 hari',
  message: 'Terima kasih',
  memo: 'catatan internal',
};

describe('order PDF content', () => {
  const doc = buildOrderDocument(order, 2);

  test('title, number, customer and status label', () => {
    expect(doc.title).toBe('Pesanan Penjualan');
    expect(doc.number).toBe('SO/2026/11/0002');
    expect(doc.party).toEqual(['Pelanggan', 'PT Mitra']);
    expect(doc.meta).toContainEqual(['Status', 'Dikonfirmasi']);
    expect(doc.meta).toContainEqual(['Target selesai', '01/12/2026']);
    expect(doc.meta).toContainEqual(['Alamat pengiriman', 'Tower A lt 3']);
  });

  test('the internal memo is never printed', () => {
    expect(doc.memo).toContain('Bayar 30 hari');
    expect(doc.memo).not.toContain('catatan internal');
  });

  test('amounts follow the precision', () => {
    expect(buildOrderDocument(order, 0).totals.find(([label]) => label === 'Total')[1]).not.toContain(',00');
  });

  test('shows both taxes and the net order amount', () => {
    const taxed = {
      ...order,
      finalAmount: 1085000,
      taxBreakdown: [
        { name: 'PPN 11%', effect: 'add', amount: 110000 },
        { name: 'PPh 23', effect: 'deduct', amount: 25000 },
      ],
    };
    const printed = buildOrderDocument(taxed, 2);
    expect(printed.totals).toContainEqual(['PPh 23', '-25.000,00']);
    expect(printed.totals).toContainEqual(['Total', '1.085.000,00']);
  });
});

describe('order email', () => {
  test('subject holds the number, text holds the total and the note', () => {
    const mail = buildOrderEmail({ order, customerName: 'Budi', precision: 2, message: 'Mohon konfirmasi' });
    expect(mail.subject).toBe('Pesanan SO/2026/11/0002');
    expect(mail.text).toContain('Yth. Budi');
    expect(mail.text).toContain('Mohon konfirmasi');
    expect(mail.text).toContain('01/12/2026');
  });
});

describe('order status', () => {
  test('displayStatus is the stored status', () => {
    expect(getDisplayStatus({ status: 'WAITING_CONFIRMATION' })).toBe('WAITING_CONFIRMATION');
  });

  test('resend is allowed once the order was sent, not on a draft or a cancelled order', () => {
    ['WAITING_CONFIRMATION', 'CONFIRMED', 'COMPLETED'].forEach((status) =>
      expect(() => assertTransition({ status }, 'resend')).not.toThrow()
    );
    ['DRAFT', 'CANCELLED'].forEach((status) => expect(() => assertTransition({ status }, 'resend')).toThrow());
  });
});

describe('attachRefs', () => {
  test('quote and sale become { id, transactionNumber }', () => {
    const [row] = attachRefs([{ quote: 'q1', sale: null }], 'quote', [{ _id: 'q1', transactionNumber: 'PNW/2026/11/0001' }]);
    expect(row.quote).toEqual({ id: 'q1', transactionNumber: 'PNW/2026/11/0001' });
    expect(row.sale).toBeNull();
  });
});

describe('send and resend body', () => {
  const check = (schema, body) => schema.body.validate(body);

  test.each(['sendSaleOrder', 'resendSaleOrder'])('%s accepts empty, emails and a message', (name) => {
    expect(check(validation[name], {}).error).toBeUndefined();
    expect(check(validation[name], { emails: ['a@b.id'], message: 'halo' }).error).toBeUndefined();
  });

  test.each(['sendSaleOrder', 'resendSaleOrder'])('%s rejects a bad email and unknown fields', (name) => {
    expect(check(validation[name], { emails: ['bukan-email'] }).error).toBeDefined();
    expect(check(validation[name], { status: 'CONFIRMED' }).error).toBeDefined();
  });
});
