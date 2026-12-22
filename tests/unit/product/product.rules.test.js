const Joi = require('joi');
const {
  preserveProductUnits,
  MAX_UNIT_PRICE,
  DUPLICATE_MESSAGES,
  exactTextMatcher,
  normalizeText,
  isSameText,
  needsUniqueCheck,
  inUseMessage,
} = require('../../../src/modules/product/product.rules');
const productValidation = require('../../../src/modules/product/product.validations');

describe('product master rules', () => {
  test('exactTextMatcher ignores case and surrounding spaces, but not partial matches', () => {
    const matcher = exactTextMatcher(' kwh ');
    expect(matcher.test('kWh')).toBe(true);
    expect(matcher.test('  KWH ')).toBe(true);
    expect(matcher.test('kWh2')).toBe(false);
    expect(matcher.test('m kWh')).toBe(false);
  });

  test('exactTextMatcher escapes regex characters', () => {
    const matcher = exactTextMatcher('QA.SKU(01)');
    expect(matcher.test('qa.sku(01)')).toBe(true);
    expect(matcher.test('QAxSKU(01)')).toBe(false);
  });

  test('normalizeText and isSameText', () => {
    expect(normalizeText('  ')).toBeNull();
    expect(normalizeText(null)).toBeNull();
    expect(normalizeText(' IPL ')).toBe('IPL');
    expect(isSameText('ipl', ' IPL')).toBe(true);
    expect(isSameText('IPL', 'Other')).toBe(false);
    expect(isSameText('', null)).toBe(true);
  });

  test('needsUniqueCheck only when filled and changed', () => {
    expect(needsUniqueCheck('QA-SKU-01')).toBe(true); // create
    expect(needsUniqueCheck('')).toBe(false); // empty -> auto generated
    expect(needsUniqueCheck('QA-SKU-01', 'qa-sku-01')).toBe(false); // unchanged on edit
    expect(needsUniqueCheck('QA-SKU-02', 'QA-SKU-01')).toBe(true); // changed on edit
    expect(needsUniqueCheck(undefined, 'QA-SKU-01')).toBe(false); // field not sent
  });

  test('messages are Indonesian and name the record', () => {
    expect(inUseMessage('Satuan', 'kWh', 3)).toContain('masih dipakai 3 produk');
    expect(DUPLICATE_MESSAGES.unit('kwh')).toBe('Satuan "kwh" sudah ada');
    expect(DUPLICATE_MESSAGES.sku('123', 'Subscription Netflix')).toContain('Subscription Netflix');
  });
});

describe('product unit price validation', () => {
  const validate = (unitPrice) =>
    Joi.compile(productValidation.createProduct)
      .prefs({ abortEarly: false })
      .validate({ body: { name: 'A', sellingInfo: { unitPrice } } });

  test('accepts the maximum price', () => {
    expect(validate(MAX_UNIT_PRICE).error).toBeUndefined();
  });

  test('rejects a price above the maximum with an Indonesian message', () => {
    const { error } = validate(MAX_UNIT_PRICE + 1);
    expect(error.details[0].message).toBe('Harga maksimal 999.999.999.999');
  });

  test('rejects an unsafe number with the same message instead of the technical one', () => {
    const { error } = validate(1e300);
    expect(error.details[0].message).toBe('Harga maksimal 999.999.999.999');
  });

  test('rejects negative prices', () => {
    expect(validate(-1).error.details[0].message).toBe('Harga tidak boleh negatif');
  });
});

test('partial edits from older forms preserve imported sale/purchase units and explicit unit changes still work', () => {
  const existing = { buyingInfo: { unit: 'box' }, sellingInfo: { unit: 'pcs' } };
  const input = { buyingInfo: { isPurchased: true }, sellingInfo: { isSold: true, unit: null } };
  expect(preserveProductUnits(input, existing)).toEqual({
    buyingInfo: { isPurchased: true, unit: 'box' },
    sellingInfo: { isSold: true, unit: null },
  });
  expect(input.buyingInfo.unit).toBeUndefined();
  expect(preserveProductUnits({ name: 'Rename' }, existing)).toEqual({ name: 'Rename' });
});
