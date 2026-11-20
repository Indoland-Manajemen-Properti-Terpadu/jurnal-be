const { formatDefaultNumber } = require('../../../src/modules/purchase/purchaseNumber');

describe('formatDefaultNumber', () => {
  test('a quote number holds year and month and has 4 digits: PNW/2026/11/0001', () => {
    expect(formatDefaultNumber('saleQuote', '2026', '11', 1)).toBe('PNW/2026/11/0001');
    expect(formatDefaultNumber('saleQuote', '2026', '01', 245)).toBe('PNW/2026/01/0245');
  });

  test('a quote past 9999 in a month still gets a unique, longer number', () => {
    expect(formatDefaultNumber('saleQuote', '2026', '11', 10000)).toBe('PNW/2026/11/10000');
  });

  test('an order number is monthly like the quote: SO/2026/11/0002', () => {
    expect(formatDefaultNumber('saleOrder', '2026', '11', 2)).toBe('SO/2026/11/0002');
  });

  test('a sale return number is PRO/RTR/202611/00001: year and month together, 5 digits', () => {
    expect(formatDefaultNumber('saleReturn', '2026', '11', 1)).toBe('PRO/RTR/202611/00001');
  });

  test('purchase documents are numbered per month: FPPBJ/2026/11/0001, PO/2026/11/0042', () => {
    expect(formatDefaultNumber('purchaseRequest', '2026', '11', 1)).toBe('FPPBJ/2026/11/0001');
    expect(formatDefaultNumber('purchaseOrder', '2026', '11', 42)).toBe('PO/2026/11/0042');
    expect(formatDefaultNumber('purchaseReturn', '2026', '11', 1)).toBe('RB/2026/11/0001');
  });
});
