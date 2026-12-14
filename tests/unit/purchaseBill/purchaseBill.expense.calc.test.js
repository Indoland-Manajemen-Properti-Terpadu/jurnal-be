const { calculateExpense } = require('../../../src/modules/purchaseBill/purchaseBill.expense');

describe('calculateExpense withholding policy', () => {
  test('calculates one PPh rate over the total DPP for the document', () => {
    const result = calculateExpense(
      {
        lines: [
          { description: 'Jasa', gross: 200000, ppn: false },
          { description: 'Barang', gross: 100000, ppn: false },
        ],
        pphType: 'pph21',
      },
      2
    );

    expect(result.subtotal).toBe(300000);
    expect(result.withholdingValue).toBe(2.5);
    expect(result.withholdingAmount).toBe(7500);
    expect(result.finalAmount).toBe(292500);
  });

  test('calculates configured PPN and PPh rates independently on each selected line', () => {
    const result = calculateExpense(
      {
        lines: [
          { gross: 112000, ppnRate: 12, pphRate: 2 },
          { gross: 100000, ppnRate: 0, pphRate: 2.5 },
        ],
      },
      2
    );

    expect(result.lines).toEqual([
      expect.objectContaining({ amount: 100000, taxAmount: 12000, withholdingAmount: 2000 }),
      expect.objectContaining({ amount: 100000, taxAmount: 0, withholdingAmount: 2500 }),
    ]);
    expect(result.subtotal).toBe(200000);
    expect(result.taxAmount).toBe(12000);
    expect(result.total).toBe(212000);
    expect(result.withholdingAmount).toBe(4500);
    expect(result.withholdingValue).toBeNull();
    expect(result.finalAmount).toBe(207500);
  });
});
