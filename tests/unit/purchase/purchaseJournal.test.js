const { buildBillJournalLines } = require('../../../src/modules/purchaseBill/purchaseBill.journal');
const { buildReceiptJournalLines } = require('../../../src/modules/goodsReceipt/goodsReceipt.journal');
const { buildPaymentJournalLines } = require('../../../src/modules/purchasePayment/purchasePayment.journal');
const { proportionalAmount, calculatePurchaseTotals } = require('../../../src/modules/purchase/purchase.calc');

const sum = (lines, field) => Math.round(lines.reduce((total, l) => total + l[field], 0) * 100) / 100;
const line = (lines, account) => lines.find((l) => l.account === account);
/** balance of an account over several journals: debit - credit */
const balance = (journals, account) =>
  Math.round(
    journals
      .flat()
      .filter((l) => l.account === account)
      .reduce((total, l) => total + l.debit - l.credit, 0) * 100
  ) / 100;

const item = (overrides) => ({
  expenseAccount: 'EXP',
  taxAccount: 'VAT',
  amount: 0,
  discountAmount: 0,
  taxAmount: 0,
  capitalizeDiscount: false,
  accrualCleared: 0,
  ...overrides,
});

describe('bill journal', () => {
  const accounts = { payable: 'AP', discount: 'DISC', withholding: 'PPH', accrual: 'ACCR' };

  test('debits expense and input VAT, credits payable, discount and withholding, and balances', () => {
    const lines = buildBillJournalLines({
      items: [
        item({ amount: 100000, discountAmount: 10000, taxAmount: 9900 }),
        item({ amount: 100000, discountAmount: 10000, taxAmount: 0, taxAccount: null }),
      ],
      accounts,
      amounts: { withholdingAmount: 3600, finalAmount: 186300 },
      description: 'Tagihan',
    });
    // items of the same account are posted once, at the cost before discount
    expect(line(lines, 'EXP')).toMatchObject({ debit: 200000, credit: 0 });
    expect(line(lines, 'VAT')).toMatchObject({ debit: 9900, credit: 0 });
    expect(line(lines, 'AP')).toMatchObject({ debit: 0, credit: 186300 });
    expect(line(lines, 'DISC')).toMatchObject({ debit: 0, credit: 20000 });
    expect(line(lines, 'PPH')).toMatchObject({ debit: 0, credit: 3600 });
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'));
  });

  test('the discount of a stocked item lowers its cost instead of going to the discount account', () => {
    const lines = buildBillJournalLines({
      items: [
        item({ expenseAccount: 'INV', amount: 100000, discountAmount: 10000, taxAmount: 9900, capitalizeDiscount: true }),
        item({ amount: 100000, discountAmount: 10000, taxAmount: 0, taxAccount: null }),
      ],
      accounts,
      amounts: { withholdingAmount: 0, finalAmount: 189900 },
      description: 'Tagihan',
    });
    expect(line(lines, 'INV')).toMatchObject({ debit: 90000, credit: 0 });
    expect(line(lines, 'EXP')).toMatchObject({ debit: 100000, credit: 0 });
    // only the discount of the item that is not stocked
    expect(line(lines, 'DISC')).toMatchObject({ debit: 0, credit: 10000 });
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'));
  });

  test('has no line for a discount, withholding or accrual that is zero', () => {
    const lines = buildBillJournalLines({
      items: [item({ amount: 1000, taxAmount: 110 })],
      accounts: { payable: 'AP', discount: null, withholding: null, accrual: null },
      amounts: { withholdingAmount: 0, finalAmount: 1110 },
      description: 'Tagihan',
    });
    expect(lines.map((l) => l.account).sort()).toEqual(['AP', 'EXP', 'VAT']);
  });

  test('clears the accrual of the receipt and keeps only the price difference on the expense', () => {
    const lines = buildBillJournalLines({
      // billed 105.000 but the receipt accrued 100.000
      items: [item({ amount: 105000, taxAmount: 0, taxAccount: null, accrualCleared: 100000 })],
      accounts,
      amounts: { withholdingAmount: 0, finalAmount: 105000 },
      description: 'Tagihan',
    });
    expect(line(lines, 'ACCR')).toMatchObject({ debit: 100000, credit: 0 });
    expect(line(lines, 'EXP')).toMatchObject({ debit: 5000, credit: 0 });
    expect(line(lines, 'AP')).toMatchObject({ debit: 0, credit: 105000 });
  });

  test('a bill below the accrual credits the expense', () => {
    const lines = buildBillJournalLines({
      items: [item({ amount: 95000, taxAmount: 0, taxAccount: null, accrualCleared: 100000 })],
      accounts,
      amounts: { withholdingAmount: 0, finalAmount: 95000 },
      description: 'Tagihan',
    });
    expect(line(lines, 'EXP')).toMatchObject({ debit: 0, credit: 5000 });
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'));
  });

  test('a bill journal turned round is the journal of a return', () => {
    const bill = buildBillJournalLines({
      items: [item({ amount: 100000, discountAmount: 10000, taxAmount: 9900 })],
      accounts,
      amounts: { withholdingAmount: 1800, finalAmount: 98100 },
      description: 'Retur',
    });
    const turned = bill.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
    // the payable is debited: the vendor is owed less
    expect(line(turned, 'AP')).toMatchObject({ debit: 98100, credit: 0 });
    expect(line(turned, 'EXP')).toMatchObject({ debit: 0, credit: 100000 });
    expect(line(turned, 'VAT')).toMatchObject({ debit: 0, credit: 9900 });
    expect(sum(turned, 'debit')).toBe(sum(turned, 'credit'));
  });

  test('throws when the amounts do not balance', () => {
    expect(() =>
      buildBillJournalLines({
        items: [item({ amount: 1000, taxAccount: null })],
        accounts,
        // the payable is too small for the debit
        amounts: { withholdingAmount: 0, finalAmount: 900 },
        description: 'Tagihan',
      })
    ).toThrow('tidak seimbang');
  });

  test('throws when a needed account is missing', () => {
    expect(() =>
      buildBillJournalLines({
        items: [item({ amount: 1000, discountAmount: 100, taxAccount: null })],
        accounts: { payable: 'AP', discount: null, withholding: null, accrual: null },
        amounts: { withholdingAmount: 0, finalAmount: 900 },
        description: 'Tagihan',
      })
    ).toThrow('diskon pembelian');
  });
});

describe('receipt journal', () => {
  test('debits expense or inventory and credits the unbilled payable', () => {
    const lines = buildReceiptJournalLines({
      items: [
        { account: 'EXP', amount: 60000 },
        { account: 'EXP', amount: 40000 },
        { account: 'INV', amount: 25000 },
      ],
      accrualAccount: 'ACCR',
      description: 'Terima',
    });
    expect(line(lines, 'EXP')).toMatchObject({ debit: 100000, credit: 0 });
    expect(line(lines, 'INV')).toMatchObject({ debit: 25000, credit: 0 });
    expect(line(lines, 'ACCR')).toMatchObject({ debit: 0, credit: 125000 });
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'));
  });

  test('moves the share of the faktur DP from Uang Muka Pembelian to the cost', () => {
    const lines = buildReceiptJournalLines({
      items: [{ account: 'EXP', amount: 17500000 + 7500000 }],
      accrualAccount: 'ACCR',
      advance: { account: 'ADV', amount: 7500000 },
      description: 'BAPP',
    });
    expect(line(lines, 'EXP')).toMatchObject({ debit: 25000000, credit: 0 });
    expect(line(lines, 'ACCR')).toMatchObject({ debit: 0, credit: 17500000 });
    expect(line(lines, 'ADV')).toMatchObject({ debit: 0, credit: 7500000 });
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'));
  });

  test('a fully prepaid receipt recognizes cost without an unbilled payable', () => {
    const lines = buildReceiptJournalLines({
      items: [{ account: 'INV', amount: 100000 }],
      accrualAccount: null,
      advance: { account: 'ADV', amount: 100000 },
      description: 'FPB',
    });
    expect(line(lines, 'INV')).toMatchObject({ debit: 100000, credit: 0 });
    expect(line(lines, 'ADV')).toMatchObject({ debit: 0, credit: 100000 });
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'));
    expect(lines).toHaveLength(2);
  });

  test('a DP share needs its account and cannot exceed what is debited', () => {
    const items = [{ account: 'EXP', amount: 100 }];
    expect(() =>
      buildReceiptJournalLines({ items, accrualAccount: 'ACCR', advance: { account: null, amount: 10 }, description: 'x' })
    ).toThrow('uang muka');
    expect(() =>
      buildReceiptJournalLines({ items, accrualAccount: 'ACCR', advance: { account: 'ADV', amount: 101 }, description: 'x' })
    ).toThrow('melebihi');
  });

  test('makes no journal when nothing is accrued', () => {
    expect(
      buildReceiptJournalLines({ items: [{ account: 'EXP', amount: 0 }], accrualAccount: null, description: 'x' })
    ).toEqual([]);
  });
});

describe('receipt and bill together', () => {
  // a PO line of 3 x 33.333 = 100.00, received and billed one unit at a time
  const poItem = { amount: 100, quantity: 3 };
  const unit = 1;
  const accounts = { payable: 'AP', discount: 'DISC', withholding: 'PPH', accrual: 'ACCR' };

  test('the unbilled payable is back to zero after the last bill, even with rounding', () => {
    const journals = [];
    let accrued = 0;
    for (let received = 1; received <= 3; received += 1) {
      const target = proportionalAmount(poItem.amount, poItem.quantity, received * unit);
      const delta = Math.round((target - accrued) * 100) / 100;
      accrued = target;
      journals.push(
        buildReceiptJournalLines({ items: [{ account: 'EXP', amount: delta }], accrualAccount: 'ACCR', description: 'r' })
      );
    }
    expect(accrued).toBe(100);

    let cleared = 0;
    for (let billed = 1; billed <= 3; billed += 1) {
      const target = Math.min(accrued, proportionalAmount(poItem.amount, poItem.quantity, billed * unit));
      const clear = Math.round((target - cleared) * 100) / 100;
      cleared = target;
      const totals = calculatePurchaseTotals({ items: [{ quantity: 1, unitPrice: 33.333, taxRate: 0 }] });
      journals.push(
        buildBillJournalLines({
          items: [item({ amount: totals.items[0].amount, taxAccount: null, accrualCleared: clear })],
          accounts,
          amounts: { withholdingAmount: 0, finalAmount: totals.finalAmount },
          description: 'b',
        })
      );
    }
    expect(balance(journals, 'ACCR')).toBe(0);
    // the price difference of rounding stays on the expense: 3 x 33.33 billed against 100.00 accrued
    expect(balance(journals, 'EXP')).toBe(99.99);
    expect(balance(journals, 'AP')).toBe(-99.99);
  });
});

describe('payment journal', () => {
  test('debits payable per account and credits the bank', () => {
    const lines = buildPaymentJournalLines({
      payables: [
        { account: 'AP', amount: 60000 },
        { account: 'AP', amount: 40000 },
        { account: 'AP2', amount: 25000 },
      ],
      depositAccount: 'BANK',
      description: 'Bayar',
    });
    expect(line(lines, 'AP')).toMatchObject({ debit: 100000, credit: 0 });
    expect(line(lines, 'AP2')).toMatchObject({ debit: 25000, credit: 0 });
    expect(line(lines, 'BANK')).toMatchObject({ debit: 0, credit: 125000 });
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'));
  });

  test('debits mapped bank fee expense and credits bank for vendor amount plus fee', () => {
    const lines = buildPaymentJournalLines({
      payables: [{ account: 'AP', amount: 100000 }],
      depositAccount: 'BANK',
      feeAccount: 'FEE',
      feeAmount: 2500,
      description: 'Bayar',
    });
    expect(line(lines, 'FEE')).toMatchObject({ debit: 2500, credit: 0 });
    expect(line(lines, 'BANK')).toMatchObject({ debit: 0, credit: 102500 });
    expect(sum(lines, 'debit')).toBe(sum(lines, 'credit'));
  });

  test('keeps the fee entered on Pay PV and does not accept it on a PR', () => {
    // eslint-disable-next-line global-require
    const { payPurchasePayment } = require('../../../src/modules/purchasePayment/purchasePayment.validations');
    const { error, value } = payPurchasePayment.body.validate({ adminFee: 2500 });
    expect(error).toBeUndefined();
    expect(value.adminFee).toBe(2500);
    // eslint-disable-next-line global-require
    const { createPaymentRequest } = require('../../../src/modules/purchasePayment/paymentRequest.validations');
    expect(createPaymentRequest.body.describe().keys).not.toHaveProperty('adminFee');
  });
});

describe('payment voucher of a down payment and a bill settlement together', () => {
  // eslint-disable-next-line global-require
  const { buildPaymentJournalLines: build } = require('../../../src/modules/purchasePayment/purchasePayment.journal');

  test('debits the advance account and the payable, credits cash once', () => {
    const lines = build({
      payables: [
        { account: 'advance', amount: 3750000 },
        { account: 'ap', amount: 4551000 },
        { account: 'ap', amount: 1000 },
      ],
      depositAccount: 'bank',
      description: 'PV',
    });
    expect(lines).toEqual([
      { account: 'advance', description: 'PV', debit: 3750000, credit: 0 },
      { account: 'ap', description: 'PV', debit: 4552000, credit: 0 },
      { account: 'bank', description: 'PV', debit: 0, credit: 8302000 },
    ]);
  });
});
