const { buildActivities } = require('../../../src/modules/saleReturn/saleReturn.activity');
const { buildReturnDocument } = require('../../../src/modules/saleReturn/saleReturn.print');

const user = (id, name) => ({ _id: id, name });

describe('buildActivities', () => {
  const ret = {
    createdAt: new Date('2026-11-01T01:00:00Z'),
    createdBy: user('u1', 'Rina'),
    postedAt: new Date('2026-11-02T01:00:00Z'),
    postedBy: user('u2', 'Dewi'),
    applications: [
      {
        appliedAt: new Date('2026-11-05T00:00:00Z'),
        appliedBy: user('u2', 'Dewi'),
        amount: 500,
        saleNumber: 'INV-9',
        voided: true,
        voidedAt: new Date('2026-11-06T01:00:00Z'),
        voidedBy: user('u1', 'Rina'),
      },
    ],
    voidedAt: new Date('2026-11-09T01:00:00Z'),
    voidedBy: 'u3',
    voidReason: 'Salah faktur',
  };
  const events = buildActivities(ret);

  test('events are oldest first with the actor name', () => {
    expect(events.map((e) => e.type)).toEqual(['CREATED', 'POSTED', 'CREDIT_APPLIED', 'CREDIT_UNAPPLIED', 'VOIDED']);
    expect(events[0].by).toEqual({ id: 'u1', name: 'Rina' });
    expect(events[1].label).toBe('Diterbitkan');
  });

  test('a credit use that was undone is shown as applied and as undone, by who', () => {
    expect(events[2]).toMatchObject({ amount: 500, saleNumber: 'INV-9', voided: true });
    expect(events[3].by.name).toBe('Rina');
  });

  test('an actor that is only an id has no name; no actor at all is null', () => {
    expect(events[4].by).toEqual({ id: 'u3', name: null });
    expect(events[4].reason).toBe('Salah faktur');
    expect(buildActivities({ createdAt: new Date() })[0].by).toBeNull();
  });

  test('a draft has only its creation, and an undone credit without a record of who stays applied', () => {
    expect(buildActivities({ createdAt: new Date(), createdBy: user('u1', 'Rina') })).toHaveLength(1);
    const old = buildActivities({ applications: [{ appliedAt: new Date(), amount: 1, voided: true }] });
    expect(old.map((e) => e.type)).toEqual(['CREDIT_APPLIED']);
  });
});

describe('return PDF content', () => {
  const ret = {
    transactionNumber: 'PRO/RTR/202611/00001',
    transactionDate: new Date('2026-11-19T03:00:00Z'),
    customer: { displayName: 'Budi', companyName: 'PT Mitra' },
    saleNumber: 'INV-0012',
    reason: 'Salah tagih',
    settlement: 'REDUCE_INVOICE',
    items: [{ product: { name: 'Jasa AC' }, quantity: 1, amount: 1000, discountAmount: 100, taxAmount: 99 }],
    net: 900,
    taxAmount: 99,
    withholdingAmount: 0,
    finalAmount: 999,
    appliedToInvoice: 600,
    memo: 'koreksi',
  };
  const doc = buildReturnDocument(ret, 'ISSUED', 2);

  test('header', () => {
    expect(doc.title).toBe('Retur Penjualan');
    expect(doc.number).toBe('PRO/RTR/202611/00001');
    expect(doc.party).toEqual(['Pelanggan', 'PT Mitra']);
    expect(doc.meta).toContainEqual(['Faktur', 'INV-0012']);
    expect(doc.meta).toContainEqual(['Status', 'Terbit']);
    expect(doc.meta).toContainEqual(['Penyelesaian', 'Potong tagihan faktur']);
  });

  test('the total splits into what is taken off the invoice and what stays as customer credit', () => {
    const labels = doc.totals.map(([label]) => label);
    expect(labels).toContain('Total retur');
    expect(labels).not.toContain('PPh dipotong');
    expect(doc.totals.find(([label]) => label === 'Kredit pelanggan')[1]).toContain('399');
  });

  test('PPh shows only when there is one', () => {
    expect(buildReturnDocument({ ...ret, withholdingAmount: 20 }, 'ISSUED', 2).totals.map(([l]) => l)).toContain(
      'PPh dipotong'
    );
  });
});
