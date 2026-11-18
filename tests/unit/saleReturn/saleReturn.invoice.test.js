const { invoiceAfterReturn } = require('../../../src/modules/saleReturn/saleReturn.logic');

const sale = (extra = {}) => ({ finalAmount: 1000, paidAmount: 0, returnedAmount: 0, ...extra });

describe('invoiceAfterReturn', () => {
  test('posting takes the applied amount off the invoice and the remaining follows', () => {
    expect(invoiceAfterReturn(sale(), 400, 'post')).toEqual({
      finalAmount: 600,
      remainingAmount: 600,
      returnedAmount: 400,
      status: 'SENT',
    });
  });

  test('an invoice that was partly paid stays partly paid', () => {
    expect(invoiceAfterReturn(sale({ paidAmount: 300 }), 200, 'post')).toEqual({
      finalAmount: 800,
      remainingAmount: 500,
      returnedAmount: 200,
      status: 'PARTIAL_PAID',
    });
  });

  test('taking off all that is still owed makes the invoice paid', () => {
    expect(invoiceAfterReturn(sale({ paidAmount: 300 }), 700, 'post')).toEqual({
      finalAmount: 300,
      remainingAmount: 0,
      returnedAmount: 700,
      status: 'PAID',
    });
  });

  test('applying nothing leaves the invoice as it is', () => {
    expect(invoiceAfterReturn(sale({ paidAmount: 1000 }), 0, 'post')).toEqual({
      finalAmount: 1000,
      remainingAmount: 0,
      returnedAmount: 0,
      status: 'PAID',
    });
  });

  test('voiding gives the amount back and the status follows', () => {
    const posted = sale({ finalAmount: 300, paidAmount: 300, returnedAmount: 700 });
    expect(invoiceAfterReturn(posted, 700, 'void')).toEqual({
      finalAmount: 1000,
      remainingAmount: 700,
      returnedAmount: 0,
      status: 'PARTIAL_PAID',
    });
    const unpaid = sale({ finalAmount: 600, returnedAmount: 400 });
    expect(invoiceAfterReturn(unpaid, 400, 'void')).toEqual({
      finalAmount: 1000,
      remainingAmount: 1000,
      returnedAmount: 0,
      status: 'SENT',
    });
  });

  test('voiding never takes the returned amount below zero', () => {
    expect(invoiceAfterReturn(sale({ returnedAmount: 100 }), 250, 'void').returnedAmount).toBe(0);
  });

  test('works with cents and the precision of the site', () => {
    const r = invoiceAfterReturn(sale({ finalAmount: 100.1, paidAmount: 0.1 }), 33.33, 'post', 2);
    expect(r.finalAmount).toBe(66.77);
    expect(r.remainingAmount).toBe(66.67);
  });
});
