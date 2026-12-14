const { applyTaxRates } = require('../../../src/modules/purchase/purchase.references');
const { calculatePurchaseTotals } = require('../../../src/modules/purchase/purchase.calc');
const { buildBillJournalLines } = require('../../../src/modules/purchaseBill/purchaseBill.journal');
const { calculateReturn } = require('../../../src/modules/purchaseReturn/purchaseReturn.calc');
const rules = require('../../../src/modules/purchaseRequest/procurement.rules');

const settings = [
  { _id: 'vat', rate: 11, dppNumerator: 11, dppDenominator: 12, purchaseImpact: 'add', purchaseAccount: 'VAT' },
  { _id: 'withheld', rate: 2, dppNumerator: 1, dppDenominator: 1, purchaseImpact: 'deduct', purchaseAccount: 'PPH' },
];

describe('multiple quotation taxes through bill and return', () => {
  test('quote totals and bill totals use DPP and signed purchase impact', () => {
    const taxOf = (id) => {
      const setting = settings.find((tax) => tax._id === id);
      return {
        tax: id,
        rate: setting.rate,
        dppNumerator: setting.dppNumerator,
        dppDenominator: setting.dppDenominator,
        impact: setting.purchaseImpact,
      };
    };
    const quote = { lines: [{ requestItem: 'item', unitPrice: 1200000, taxes: ['vat', 'withheld'] }] };
    expect(rules.quoteTotals([{ _id: 'item', quantity: 1 }], quote, taxOf)).toMatchObject({
      subtotal: 1200000,
      taxAmount: 97000,
      total: 1297000,
    });

    const [line] = applyTaxRates([{ quantity: 1, unitPrice: 1200000, taxes: ['vat', 'withheld'] }], settings);
    const priced = calculatePurchaseTotals({ items: [line] });
    expect(priced.items[0].taxDetails.map((tax) => tax.amount)).toEqual([121000, -24000]);
    expect(priced.total).toBe(1297000);

    const journal = buildBillJournalLines({
      items: [
        {
          expenseAccount: 'EXP',
          amount: priced.items[0].amount,
          discountAmount: 0,
          taxAmount: priced.items[0].taxAmount,
          taxAccounts: [
            { account: 'VAT', amount: 121000 },
            { account: 'PPH', amount: -24000 },
          ],
        },
      ],
      accounts: { payable: 'AP' },
      amounts: { finalAmount: priced.finalAmount },
      description: 'Faktur',
    });
    expect(journal.find((entry) => entry.account === 'PPH')).toMatchObject({ debit: 0, credit: 24000 });
    expect(journal.find((entry) => entry.account === 'VAT')).toMatchObject({ debit: 121000, credit: 0 });
    expect(journal.reduce((sum, entry) => sum + entry.debit - entry.credit, 0)).toBe(0);

    const returned = calculateReturn(
      {
        items: [{ _id: 'line', quantity: 1, ...priced.items[0] }],
        subtotal: priced.subtotal,
        discountAmount: 0,
        withholdingAmount: 0,
      },
      [{ billItem: 'line', quantity: 1 }]
    );
    expect(returned.taxAmount).toBe(97000);
    expect(returned.items[0].taxDetails.map((tax) => tax.amount)).toEqual([121000, -24000]);
  });

  test('inclusive price extracts the base with both tax effects', () => {
    const [line] = applyTaxRates([{ quantity: 1, unitPrice: 1297000, taxes: ['vat', 'withheld'] }], settings);
    const priced = calculatePurchaseTotals({ items: [line], isPriceIncludeTax: true });
    expect(priced.subtotal).toBe(1200000);
    expect(priced.taxAmount).toBe(97000);
    expect(priced.total).toBe(1297000);
  });
});
