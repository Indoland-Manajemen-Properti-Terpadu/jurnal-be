const Joi = require('joi');
const { newLateFee, bookedFineReduction, fingerprint } = require('../../../src/modules/salePayment/salePayment.recognition');
const validation = require('../../../src/modules/salePayment/salePayment.validations');
const { reconcile } = require('../../../src/modules/sale/saleFine.cutover');

describe('monthly fine recognition', () => {
  test.each([
    [0, 0, 50, 50],
    [100, 20, 50, 0],
    [100, 70, 50, 20],
    [50, 50, 0, 0],
    [50, 50, 10, 10],
  ])('recognizes only the unbooked portion: booked=%s paid=%s payment=%s', (booked, paid, amount, expected) => {
    expect(
      newLateFee({ lateFeeRecognitionMode: 'ON_PAYMENT', lateFeeAmount: booked, lateFeePaidAmount: paid }, amount)
    ).toBe(expected);
  });
  test('fine increases stay unrecognized and removal is capped at unpaid legacy AR', () => {
    const sale = { lateFeeAmount: 100, lateFeePaidAmount: 70 };
    expect(bookedFineReduction(sale, 50, 'DECREASE')).toBe(30);
    expect(bookedFineReduction(sale, 50, 'INCREASE')).toBe(0);
    expect(bookedFineReduction({ lateFeeAmount: 0 }, 50, 'DECREASE')).toBe(0);
  });
  test('keeps accrual invoices on the existing policy', () => {
    expect(newLateFee({ lateFeeRecognitionMode: 'ACCRUAL' }, 50)).toBe(0);
  });
  test('uses site precision', () => {
    expect(newLateFee({ lateFeeRecognitionMode: 'ON_PAYMENT' }, 1.2345, 3)).toBe(1.235);
  });
  test('fingerprints date strings and date objects identically and detects changes', () => {
    const input = { sale: '1', amount: 50, lateFeeAmount: 50, items: [], paymentDate: '2026-12-21' };
    expect(fingerprint(input)).toBe(fingerprint({ ...input, paymentDate: new Date(input.paymentDate) }));
    expect(fingerprint(input)).not.toBe(fingerprint({ ...input, amount: 51 }));
    expect(fingerprint(input)).not.toBe(fingerprint({ ...input, depositAccount: 'another-bank' }));
    expect(fingerprint(input)).not.toBe(fingerprint({ ...input, transactionNumber: 'another-receipt' }));
  });
  test('accepts explicit fine-only allocation and rejects duplicate sales or mixed formats', () => {
    const body = {
      paymentDate: '2026-12-21',
      amount: 50,
      idempotencyKey: 'event-1',
      allocations: [{ sale: '1', amount: 50, lateFeeAmount: 50, items: [] }],
    };
    const schema = Joi.compile(validation.createSaleAllocationPayment.body);
    expect(schema.validate(body).error).toBeUndefined();
    expect(schema.validate({ ...body, sales: ['1'] }).error).toBeDefined();
    expect(schema.validate({ ...body, allocations: [...body.allocations, ...body.allocations] }).error).toBeDefined();
  });
  test('cutover refuses unexplained principal differences and preserves legacy paid fines', () => {
    const row = { externalId: '1', components: { water: 100, late_fine: 20 }, finePaidRecorded: 10 };
    const sale = {
      items: [{ product: 'p', amount: 100, paidAmount: 0 }],
      remainingAmount: 110,
      lateFeeAmount: 20,
      lateFeePaidAmount: 10,
    };
    expect(reconcile(row, sale, { p: 'water_utility' }, 2).finePaidAdjustment).toBe(0);
    expect(() => reconcile(row, { ...sale, remainingAmount: 111 }, { p: 'water_utility' }, 2)).toThrow('Unreconciled');
  });
});
