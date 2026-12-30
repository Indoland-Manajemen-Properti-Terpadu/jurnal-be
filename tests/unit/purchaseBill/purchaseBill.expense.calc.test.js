const { calculateExpense, expensePphType } = require('../../../src/modules/purchaseBill/purchaseBill.expense');

describe('calculateExpense withholding policy', () => {
  test('two additive tax snapshots keep journals balanced even when rounding consumes a full tax component', () => {
    const totals = calculateExpense(
      {
        lines: [
          {
            gross: 0.01,
            taxRules: [
              { tax: 'a', rate: 50, impact: 'add' },
              { tax: 'b', rate: 50, impact: 'add' },
            ],
          },
        ],
      },
      2
    );
    expect(totals.lines[0].taxDetails.every((tax) => tax.amount >= 0)).toBe(true);
    expect(totals.lines[0].taxDetails.reduce((sum, tax) => sum + tax.amount, 0)).toBe(totals.taxAmount);
    expect(totals.subtotal + totals.taxAmount).toBe(totals.total);
  });
  test('PRO-202 verification never spreads configured PPh 23 onto an untaxed second line', () => {
    const pphType = expensePphType({
      withholdingTaxCode: 'PPh 23',
      items: [{ tax: 'ppn', expenseWithholdingTax: 'pph23' }, {}],
    });
    const totals = calculateExpense({
      pphType,
      lines: [
        { gross: 1110000, ppnRate: 11, pphRate: 2 },
        { gross: 500000, ppnRate: 0 },
      ],
    });
    expect(pphType).toBe('none');
    expect(totals).toMatchObject({ total: 1610000, withholdingAmount: 20000, finalAmount: 1590000 });
    expect(totals.subtotal + totals.taxAmount).toBe(totals.finalAmount + totals.withholdingAmount);
    expect(expensePphType({ withholdingTaxCode: 'PPh 23', items: [{}] })).toBe('pph23');
  });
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
