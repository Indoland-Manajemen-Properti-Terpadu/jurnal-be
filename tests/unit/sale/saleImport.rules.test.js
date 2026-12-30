const { inspectRows } = require('../../../src/modules/sale/saleImport.rules');

const context = {
  customers: [{ _id: 'c1', displayName: 'Pelanggan A', mappingAccount: { defaultPaymentTerm: 30 } }],
  products: [
    { _id: 'p1', name: 'Jasa A', sellingInfo: { unitPrice: 1000000 } },
    { _id: 'p2', name: 'Barang B', sellingInfo: { unitPrice: 250000 } },
  ],
  taxes: [
    { _id: 't1', name: 'PPN 11%', rate: 11, taxType: 'ppn' },
    { _id: 't2', name: 'PPh 23', rate: 2, taxType: 'other' },
  ],
  terms: [],
  existing: [],
  locked: [],
  precision: 2,
  defaultAr: 'ar1',
};

const line = (rowNumber, values) => ({ rowNumber, values, errors: [] });

describe('invoice import row inspection', () => {
  it('groups two products into one invoice with the form tax and discount calculation', () => {
    const rows = [
      line(6, {
        transactionNumber: 'INV-189-A',
        customer: 'Pelanggan A',
        transactionDate: '26/12/2026',
        product: 'Jasa A',
        quantity: 1,
        unitPrice: 1000000,
        tax: 'PPN 11% (11%)',
        secondTax: 'PPh 23 (2%)',
        discountType: 'Persentase',
        discountValue: 10,
      }),
      line(7, { transactionNumber: 'INV-189-A', product: 'Barang B', quantity: 2, unitPrice: 250000, tax: 'Tanpa Pajak' }),
    ];
    const result = inspectRows(rows, context);
    expect(result.rows.every((row) => row.errors.length === 0)).toBe(true);
    expect(result.invoices).toHaveLength(1);
    expect(result.invoices[0].total).toBe(1431000);
    expect(result.invoices[0].payload.dueDate).toBe('2027-01-25');
    expect(result.invoices[0].payload.items).toHaveLength(2);
  });

  it('ties a mixed-file validation failure to the source row', () => {
    const rows = [
      line(6, {
        transactionNumber: 'INV-189-A',
        customer: 'Pelanggan A',
        transactionDate: '26/12/2026',
        product: 'Jasa A',
        quantity: 1,
        unitPrice: 1000000,
      }),
      line(7, { transactionNumber: 'INV-189-A', product: 'Barang B', quantity: 0, unitPrice: 250000 }),
    ];
    const result = inspectRows(rows, context);
    expect(result.rows[0].errors).toHaveLength(0);
    expect(result.rows[1].errors).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'quantity' })]));
  });

  it('marks an invoice before published opening balance as legacy and keeps its initial payment', () => {
    const rows = [
      line(6, {
        transactionNumber: 'INV-OLD',
        customer: 'Pelanggan A',
        transactionDate: '01/01/2025',
        product: 'Jasa A',
        quantity: 1,
        unitPrice: 1000000,
        paidAmount: 250000,
        unitTower: 'Tower A',
        taxInvoiceSerial: '010.000-25.00000001',
      }),
    ];
    const result = inspectRows(rows, { ...context, opening: { period: new Date('2025-01-01') } });
    expect(rows[0].errors).toEqual([]);
    expect(result.invoices[0].payload).toEqual(
      expect.objectContaining({
        isLegacy: true,
        initialPaidAmount: 250000,
        unitTower: 'Tower A',
        taxInvoiceSerial: '010.000-25.00000001',
        status: 'SENT',
      })
    );
  });

  it('rejects initial payments on new invoices', () => {
    const rows = [
      line(6, {
        transactionNumber: 'INV-NEW',
        customer: 'Pelanggan A',
        transactionDate: '26/12/2026',
        product: 'Jasa A',
        quantity: 1,
        paidAmount: 100,
      }),
    ];
    inspectRows(rows, context);
    expect(rows[0].errors).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'paidAmount' })]));
  });
});

describe('PRO-189 numeric text retest', () => {
  const valid = {
    transactionNumber: 'INV-RETEST',
    customer: 'Pelanggan A',
    transactionDate: '26/12/2026',
    product: 'Jasa A',
    quantity: 1,
    unitPrice: 10000,
  };
  test.each([
    ['unitPrice', '10.000'],
    ['quantity', '1.000'],
    ['discountValue', '2.500'],
    ['paidAmount', '1.000'],
    ['quantity', '1,5'],
    ['quantity', '1.5'],
    ['quantity', 1.5],
  ])('rejects %s = %s in source row', (field, value) => {
    const result = inspectRows([line(6, { ...valid, [field]: value })], context);
    expect(result.rows[0].errors).toEqual(expect.arrayContaining([expect.objectContaining({ field })]));
  });
});
