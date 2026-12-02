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
});
