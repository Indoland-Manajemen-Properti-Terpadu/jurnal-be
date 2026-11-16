/* eslint-disable no-script-url */
const {
  proappsOrigin,
  photoUrl,
  normalizeDetails,
  buildAssetInfo,
  contactToVendor,
  vendorToContactPayload,
  billingAddress,
} = require('../../../src/modules/asset/asset.info');

const origin = proappsOrigin('https://proapps.id/api/v1');

describe('photoUrl', () => {
  test('a proapps path gets the proapps host', () => {
    expect(origin).toBe('https://proapps.id');
    expect(photoUrl('/storage/assets/photos/a.jpg', origin)).toBe('https://proapps.id/storage/assets/photos/a.jpg');
  });

  test('absolute http(s) links stay as they are', () => {
    expect(photoUrl('https://cdn.example.com/a.jpg', origin)).toBe('https://cdn.example.com/a.jpg');
  });

  test.each(['javascript:alert(1)', 'data:image/png;base64,AAAA', '//evil.example/a.jpg', 'a.jpg', '', '-', null])(
    'rejects %s',
    (value) => {
      expect(photoUrl(value, origin)).toBeNull();
    }
  );

  test('a path cannot be resolved without a known proapps host', () => {
    expect(photoUrl('/storage/a.jpg', null)).toBeNull();
    expect(proappsOrigin('')).toBeNull();
    expect(proappsOrigin('not a url')).toBeNull();
  });
});

describe('normalizeDetails', () => {
  test('returns only the fields that were sent', () => {
    expect(normalizeDetails({ name: 'x', location: 'Tower A' }, origin)).toEqual({ location: 'Tower A' });
    expect(normalizeDetails({}, origin)).toEqual({});
  });

  test('a dash from proapps means empty', () => {
    const out = normalizeDetails({ brand: '-', serialNumber: ' SN1 ', vendor: { name: '-', phone: '-' } }, origin);
    expect(out).toEqual({ brand: null, serialNumber: 'SN1', vendor: null });
  });

  test('vendor keeps what is filled', () => {
    const { vendor } = normalizeDetails({ vendor: { name: 'PT Maju', phone: '0812', email: '-', address: 'Jl. A' } });
    expect(vendor).toEqual({ name: 'PT Maju', phone: '0812', email: null, address: 'Jl. A' });
  });

  test('photos are made absolute, deduplicated, filtered and capped at 5', () => {
    const photos = [
      '/storage/a.jpg',
      '/storage/a.jpg',
      'javascript:x',
      ...Array.from({ length: 8 }, (_, i) => `https://x.io/${i}.jpg`),
    ];
    const out = normalizeDetails({ photos }, origin).photos;
    expect(out).toHaveLength(5);
    expect(out[0]).toBe('https://proapps.id/storage/a.jpg');
    expect(out).not.toContain('javascript:x');
  });

  test('an unknown condition is read as empty, and null clears a field', () => {
    expect(normalizeDetails({ condition: 'New' }, origin).condition).toBeNull();
    expect(normalizeDetails({ condition: 'new' }, origin).condition).toBe('new');
    expect(normalizeDetails({ warrantyUntil: '' }, origin).warrantyUntil).toBeNull();
    expect(normalizeDetails({ photos: null }, origin).photos).toEqual([]);
  });
});

describe('buildAssetInfo', () => {
  test('summarises the asset for a journal', () => {
    const info = buildAssetInfo({
      _id: 'a1',
      notes: 'RAM 16 GB, SSD 512 GB',
      code: 'AST-1',
      name: 'Genset',
      vendor: { name: 'PT Maju' },
      photos: ['https://x.io/a.jpg'],
    });
    expect(info).toMatchObject({
      id: 'a1',
      code: 'AST-1',
      name: 'Genset',
      notes: 'RAM 16 GB, SSD 512 GB',
      location: null,
      vendor: { name: 'PT Maju' },
    });
    expect(info.photos).toEqual(['https://x.io/a.jpg']);
    expect(buildAssetInfo({ _id: 'a2', code: 'c', name: 'n' }).photos).toEqual([]);
  });
});

describe('contactToVendor', () => {
  test('copies name, phone, email and billing address from a contact', () => {
    expect(
      contactToVendor({
        displayName: 'PT Maju',
        phones: { mobile: '0812', telephone: '021' },
        emails: ['a@maju.id', 'b@maju.id'],
        addresses: { billing: { general: 'Jl. Merdeka 1' } },
      })
    ).toEqual({ name: 'PT Maju', phone: '0812', email: 'a@maju.id', address: 'Jl. Merdeka 1' });
  });

  test('falls back to the landline and survives a contact with only a name', () => {
    expect(contactToVendor({ displayName: 'CV Satu', phones: { telephone: '021' } })).toEqual({
      name: 'CV Satu',
      phone: '021',
      email: null,
      address: null,
    });
    expect(contactToVendor({ displayName: 'CV Dua', emails: [] }).email).toBeNull();
  });
});

describe('vendorToContactPayload', () => {
  test('makes a supplier contact from vendor text', () => {
    expect(
      vendorToContactPayload({ name: 'PT Maju', phone: '0812', email: 'a@maju.id', address: 'Jl. Merdeka 1' })
    ).toMatchObject({
      displayName: 'PT Maju',
      companyName: 'PT Maju',
      contactType: ['Supplier'],
      emails: ['a@maju.id'],
      phones: { mobile: '0812' },
      addresses: { billing: { general: 'Jl. Merdeka 1' } },
      needsReview: true,
      createdFrom: 'proapps',
    });
  });

  test('leaves out an email that is not valid and empty fields', () => {
    const payload = vendorToContactPayload({ name: 'PT Maju', phone: null, email: 'bukan email', address: null });
    expect(payload.emails).toEqual([]);
    expect(payload.phones).toEqual({});
    expect(payload.addresses).toEqual({});
  });
});

describe('billingAddress', () => {
  test('joins street, city, province and postal code', () => {
    expect(
      billingAddress({
        general: 'Jl. Merdeka 1',
        detail: { city: 'Jakarta Pusat', province: 'DKI Jakarta', zipCode: '10110' },
      })
    ).toBe('Jl. Merdeka 1, Jakarta Pusat, DKI Jakarta, 10110');
  });

  test('skips empty parts and is null without any', () => {
    expect(billingAddress({ general: '', detail: { city: 'Bandung', province: '' } })).toBe('Bandung');
    expect(billingAddress({ general: '', detail: {} })).toBeNull();
    expect(billingAddress(undefined)).toBeNull();
  });
});
