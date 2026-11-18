const { isCustomerContact } = require('../../../src/modules/saleQuote/saleQuote.logic');

describe('isCustomerContact', () => {
  test.each([['Pelanggan'], ['Unit'], ['Lainnya']])('%s is a customer', (type) => {
    expect(isCustomerContact({ contactType: [type] })).toBe(true);
  });

  test.each([[['Supplier']], [['Karyawan']], [['Supplier', 'Karyawan']]])('%j alone is not a customer', (types) => {
    expect(isCustomerContact({ contactType: types })).toBe(false);
  });

  test('a supplier that is also a Pelanggan is a customer', () => {
    expect(isCustomerContact({ contactType: ['Supplier', 'Pelanggan'] })).toBe(true);
  });

  test('a contact with no type is not a customer', () => {
    expect(isCustomerContact({ contactType: [] })).toBe(false);
    expect(isCustomerContact({})).toBe(false);
  });
});
