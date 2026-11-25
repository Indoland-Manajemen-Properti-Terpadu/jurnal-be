const XLSX = require('xlsx');
const {
  normalizePrecision,
  roundMoney,
  roundAll,
  formatMoney,
  excelMoneyFormat,
  formatSheetMoney,
  normalizeNegativeFormat,
  formatSignedMoney,
  excelSignedMoneyFormat,
} = require('../../../src/utils/money');

describe('normalizePrecision', () => {
  test.each([
    [0, 0],
    [2, 2],
    [3, 3],
    [4, 4],
    ['4', 4],
    [undefined, 2],
    [null, 2],
    ['', 2],
    [5, 2],
    [-1, 2],
    [2.5, 2],
    ['abc', 2],
  ])('%p → %p', (input, expected) => {
    expect(normalizePrecision(input)).toBe(expected);
  });
});

describe('roundMoney', () => {
  test('rounds half away from zero without float noise', () => {
    expect(roundMoney(1.005, 2)).toBe(1.01);
    expect(roundMoney(-1.005, 2)).toBe(-1.01);
    expect(roundMoney(0.1 + 0.2, 2)).toBe(0.3);
    expect(roundMoney(2.5, 0)).toBe(3);
    expect(roundMoney(-2.5, 0)).toBe(-3);
  });

  test('uses the given precision (0, 2, 3, 4) and 2 by default', () => {
    const value = 1459200.5678;
    expect(roundMoney(value, 0)).toBe(1459201);
    expect(roundMoney(value, 2)).toBe(1459200.57);
    expect(roundMoney(value, 3)).toBe(1459200.568);
    expect(roundMoney(value, 4)).toBe(1459200.5678);
    expect(roundMoney(value)).toBe(1459200.57);
  });

  test('treats empty values as 0 and never returns -0', () => {
    expect(roundMoney(null, 2)).toBe(0);
    expect(roundMoney(undefined, 2)).toBe(0);
    expect(Object.is(roundMoney(-0.001, 2), 0)).toBe(true);
  });
});

test('roundAll rounds every value of a flat object', () => {
  expect(roundAll({ a: 1.23456, b: -0.004 }, 3)).toEqual({ a: 1.235, b: -0.004 });
  expect(roundAll({ a: 1.23456 }, 0)).toEqual({ a: 1 });
});

describe('formatMoney', () => {
  test('shows exactly the precision of the site, Indonesian separators', () => {
    expect(formatMoney(1459200.5678, 0)).toBe('1.459.201');
    expect(formatMoney(1459200.5678, 2)).toBe('1.459.200,57');
    expect(formatMoney(1459200.5678, 3)).toBe('1.459.200,568');
    expect(formatMoney(1459200.5678, 4)).toBe('1.459.200,5678');
    expect(formatMoney(1000, 4)).toBe('1.000,0000');
    expect(formatMoney(null, 2)).toBe('0,00');
  });
});

test('excelMoneyFormat follows the precision', () => {
  expect(excelMoneyFormat(0)).toBe('#,##0');
  expect(excelMoneyFormat(2)).toBe('#,##0.00');
  expect(excelMoneyFormat(4)).toBe('#,##0.0000');
});

test('formatSheetMoney formats only the number cells of a sheet', () => {
  const ws = formatSheetMoney(XLSX.utils.aoa_to_sheet([['1-10001', 'Kas', 1234.5]]), 3);
  expect(ws.C1.z).toBe('#,##0.000');
  expect(ws.A1.z).toBeUndefined();
  // the format survives writing and reading the file
  const read = XLSX.read(XLSX.write({ SheetNames: ['S'], Sheets: { S: ws } }, { type: 'buffer', bookType: 'xlsx' }), {
    type: 'buffer',
    cellNF: true,
  });
  expect(read.Sheets.S.C1.z).toBe('#,##0.000');
});

describe('negative number format', () => {
  test('anything but `minus` is parentheses', () => {
    expect(normalizeNegativeFormat('minus')).toBe('minus');
    expect(normalizeNegativeFormat('parentheses')).toBe('parentheses');
    expect([undefined, null, '', 'x', 1].map(normalizeNegativeFormat)).toEqual(Array(5).fill('parentheses'));
  });

  test('a negative amount is shown with parentheses or a minus sign, positive and zero plain', () => {
    expect(formatSignedMoney(-1459200.5678, 2, 'parentheses')).toBe('(1.459.200,57)');
    expect(formatSignedMoney(-1459200.5678, 2, 'minus')).toBe('-1.459.200,57');
    expect(formatSignedMoney(-1459200.5678, 0, 'minus')).toBe('-1.459.201');
    expect(formatSignedMoney(1459200.5678, 2, 'minus')).toBe('1.459.200,57');
    // -0.001 rounds to zero at 2 digits: no "-0,00" and no "(0,00)"
    expect(formatSignedMoney(-0.001, 2, 'minus')).toBe('0,00');
    expect(formatSignedMoney(-0.001, 2, 'parentheses')).toBe('0,00');
  });

  test('the Excel format has the sign of the site, negative in red, zero as a dash', () => {
    expect(excelSignedMoneyFormat(2, 'parentheses')).toBe('#,##0.00;[Red](#,##0.00);"-"');
    expect(excelSignedMoneyFormat(2, 'minus')).toBe('#,##0.00;[Red]-#,##0.00;"-"');
    expect(excelSignedMoneyFormat(0, 'minus')).toBe('#,##0;[Red]-#,##0;"-"');
  });
});
