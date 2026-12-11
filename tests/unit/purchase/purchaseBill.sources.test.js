const { checkBillLines } = require('../../../src/modules/purchaseBill/purchaseBill.sources');

const receiptLine = (extra = {}) => ({
  label: 'Baris 1',
  vendor: 'v1',
  termKey: 'net30',
  fromReceipt: true,
  open: 10,
  quantity: 10,
  ...extra,
});

describe('checkBillLines', () => {
  test('several receipts of one vendor and one term can be billed together', () => {
    expect(checkBillLines('RECEIPT', [receiptLine(), receiptLine({ label: 'Baris 2', quantity: 4 })])).toEqual([]);
  });

  test('one vendor and one payment term per bill', () => {
    expect(checkBillLines('RECEIPT', [receiptLine(), receiptLine({ vendor: 'v2' })])).toContain(
      'Satu faktur hanya untuk satu vendor'
    );
    expect(checkBillLines('RECEIPT', [receiptLine(), receiptLine({ termKey: 'cbd' })])).toContain(
      'Dokumen yang digabung dalam satu faktur harus punya termin pembayaran yang sama'
    );
  });

  test('cannot bill more than is open', () => {
    expect(checkBillLines('RECEIPT', [receiptLine({ quantity: 11 })])).toEqual([
      'Baris 1: jumlah melebihi sisa yang belum difaktur (sisa 10)',
    ]);
  });

  test('a bill from receipts may add the bill-only lines of the order, not other order lines', () => {
    const shipping = {
      label: 'Ongkir',
      vendor: 'v1',
      termKey: 'net30',
      fromOrder: true,
      billOnly: true,
      open: 1,
      quantity: 1,
    };
    expect(checkBillLines('RECEIPT', [receiptLine(), shipping])).toEqual([]);
    expect(checkBillLines('RECEIPT', [receiptLine(), { ...shipping, billOnly: false }])).toHaveLength(1);
  });

  test('a bill from an order only takes orders without receipts (or bill-only lines)', () => {
    const order = { label: 'Baris 1', vendor: 'v1', termKey: 'cbd', fromOrder: true, open: 3, quantity: 3 };
    expect(checkBillLines('ORDER', [{ ...order, withReceipt: false }])).toEqual([]);
    expect(checkBillLines('ORDER', [{ ...order, withReceipt: true }])).toEqual([
      'Baris 1: PO/SPK ini memakai FPB/BAPP, catat fakturnya dari penerimaan',
    ]);
    expect(checkBillLines('ORDER', [receiptLine()])).toEqual(['Baris 1: faktur dari PO/SPK tidak memakai FPB/BAPP']);
  });

  test('while waiting for a billed DP, only its advance line may be invoiced', () => {
    const line = {
      label: 'Baris 1',
      vendor: 'v1',
      termKey: 'dp',
      fromOrder: true,
      withReceipt: false,
      open: 1,
      quantity: 1,
      waitingAdvance: true,
    };
    expect(checkBillLines('ORDER', [{ ...line, isAdvance: true }])).toEqual([]);
    expect(checkBillLines('ORDER', [{ ...line, isAdvance: false }])).toEqual([
      'Baris 1: faktur DP harus dibayar sebelum termin PO/SPK ditagih',
    ]);
    expect(checkBillLines('ORDER', [{ ...line, waitingAdvance: false }])).toEqual([]);
  });

  test('a bill without order needs a product or an account and a price per line, and no order', () => {
    expect(checkBillLines('MANUAL', [{ label: 'Listrik', quantity: 1, account: 'a1', unitPrice: 1800000 }])).toEqual([]);
    expect(checkBillLines('MANUAL', [{ label: 'Listrik', quantity: 1, unitPrice: 1800000 }])).toEqual([
      'Listrik: pilih produk atau akun',
    ]);
    expect(checkBillLines('MANUAL', [receiptLine({ account: 'a1', unitPrice: 1000 })])).toEqual([
      'Baris 1: faktur tanpa penerimaan tidak memakai PO/FPB',
    ]);
  });

  test('a typed line of a bill without order needs a price above 0, as the prototype asks', () => {
    expect(checkBillLines('MANUAL', [{ label: 'Listrik', quantity: 1, account: 'a1', unitPrice: 0 }])).toEqual([
      'Listrik: isi harga lebih dari 0',
    ]);
  });

  test('a bill needs lines and a valid source', () => {
    expect(checkBillLines('RECEIPT', [])).toEqual(['Faktur harus memiliki minimal satu baris']);
    expect(checkBillLines('X', [receiptLine()])).toEqual(['Sumber faktur tidak valid']);
  });
});

describe('sourceTermOf', () => {
  // eslint-disable-next-line global-require
  const { sourceTermOf } = require('../../../src/modules/purchaseBill/purchaseBill.sources');
  const receiptDate = new Date('2026-11-10T00:00:00.000Z');
  const snapshot = (extra = {}) => ({
    paymentTerm: 't1',
    name: 'Net 30',
    advanceType: 'none',
    billingSplit: 'single',
    hasDueTerm: true,
    dueDays: 30,
    dueBasis: 'receipt_date',
    ...extra,
  });

  test('a term counted from the receipt gives the due date of the receipt', () => {
    const { term, dueDate } = sourceTermOf(snapshot(), { receiptDate, description: 'Bayar 30 hari' });
    expect(dueDate.toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(term).toEqual({
      paymentTerm: 't1',
      name: 'Net 30',
      description: 'Bayar 30 hari',
      advanceType: 'none',
      billingSplit: 'single',
      hasDueTerm: true,
      dueDays: 30,
      dueBasis: 'receipt_date',
      dueBasisLabel: 'penerimaan',
      dueText: 'jatuh tempo 30 hari sejak penerimaan',
    });
  });

  test('due on receipt (no due term) is the receipt date itself', () => {
    const { term, dueDate } = sourceTermOf(snapshot({ name: 'CAD', hasDueTerm: false }), { receiptDate });
    expect(dueDate.toISOString()).toBe('2026-11-10T00:00:00.000Z');
    expect(term.dueDays).toBe(0);
    expect(term.dueText).toBe('jatuh tempo saat penerimaan');
  });

  test('a term counted from the vendor invoice, or an order without receipt, has no due date yet', () => {
    const invoice = sourceTermOf(snapshot({ dueBasis: 'vendor_invoice_date' }), { receiptDate });
    expect(invoice.dueDate).toBeNull();
    expect(invoice.term.dueText).toBe('jatuh tempo 30 hari sejak faktur vendor');
    expect(sourceTermOf(snapshot()).dueDate).toBeNull();
  });

  test('no term: the bill uses the vendor days', () => {
    expect(sourceTermOf(null, { receiptDate })).toEqual({ term: null, dueDate: null });
  });

  test('full advance reads as paid in advance', () => {
    expect(sourceTermOf(snapshot({ advanceType: 'full' })).term.dueText).toBe('dibayar di muka');
  });
});
