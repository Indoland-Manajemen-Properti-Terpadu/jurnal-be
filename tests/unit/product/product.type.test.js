const { PRODUCT_TYPES, productTypeFilter, productTypeViolation } = require('../../../src/modules/product/product.rules');
const productValidation = require('../../../src/modules/product/product.validations');

describe('product type (barang / jasa)', () => {
  describe('productTypeFilter', () => {
    test('goods also matches products saved before the field existed', () => {
      expect(productTypeFilter('goods')).toEqual({ $in: ['goods', null] });
    });

    test('service matches exactly', () => {
      expect(productTypeFilter('service')).toBe('service');
    });
  });

  describe('productTypeViolation', () => {
    test('service with tracked stock is rejected on create', () => {
      expect(productTypeViolation({ productType: 'service', inventoryInfo: { isTracked: true } })).toMatch(/jasa/);
    });

    test('service without stock tracking and goods with tracking are allowed', () => {
      expect(productTypeViolation({ productType: 'service', inventoryInfo: { isTracked: false } })).toBeNull();
      expect(productTypeViolation({ productType: 'goods', inventoryInfo: { isTracked: true } })).toBeNull();
      expect(productTypeViolation({ inventoryInfo: { isTracked: true } })).toBeNull();
    });

    test('changing a tracked product to service without turning tracking off is rejected', () => {
      const existing = { productType: 'goods', inventoryInfo: { isTracked: true } };
      expect(productTypeViolation({ productType: 'service' }, existing)).toMatch(/jasa/);
      expect(productTypeViolation({ productType: 'service', inventoryInfo: { isTracked: false } }, existing)).toBeNull();
    });

    test('turning tracking on for an existing service is rejected', () => {
      const existing = { productType: 'service', inventoryInfo: { isTracked: false } };
      expect(productTypeViolation({ inventoryInfo: { isTracked: true } }, existing)).toMatch(/jasa/);
      expect(productTypeViolation({ name: 'Konsultasi' }, existing)).toBeNull();
    });

    test('a product without a type counts as goods', () => {
      expect(productTypeViolation({ name: 'x' }, { inventoryInfo: { isTracked: true } })).toBeNull();
    });
  });

  describe('validation', () => {
    test('accepts goods and service, rejects other values', () => {
      const { body } = productValidation.createProduct;
      Object.values(PRODUCT_TYPES).forEach((productType) => {
        expect(body.validate({ name: 'A', productType }).error).toBeUndefined();
      });
      const { error } = body.validate({ name: 'A', productType: 'barang' });
      expect(error.details[0].message).toBe('Jenis produk harus barang (goods) atau jasa (service)');
    });

    test('get products accepts a productType filter', () => {
      const { query } = productValidation.getProducts;
      expect(query.validate({ productType: 'service' }).error).toBeUndefined();
      expect(query.validate({ productType: 'other' }).error).toBeDefined();
    });
  });
});
