const { parseProductTags, tagKey } = require('../../../../src/modules/product/product.tags');

describe('product tags', () => {
  test('accepts multiple names and multipart JSON', () => {
    expect(parseProductTags([' Listrik ', 'Air'])).toEqual(['Listrik', 'Air']);
    expect(parseProductTags('[]')).toEqual([]);
  });

  test('rejects duplicates regardless of case and surrounding spaces', () => {
    expect(() => parseProductTags(['Listrik', ' listrik '])).toThrow('sama');
    expect(tagKey(' Listrik ')).toBe('listrik');
  });

  test('rejects empty, long, comma-separated and malformed names', () => {
    ['', 'a'.repeat(41), 'Satu,Dua'].forEach((name) => {
      expect(() => parseProductTags([name])).toThrow();
    });
    expect(() => parseProductTags('{}')).toThrow();
  });
});
