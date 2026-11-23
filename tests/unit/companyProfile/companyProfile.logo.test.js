const { logoFileError, toDataUri, LOGO_MAX_BYTES } = require('../../../src/modules/companyProfile/companyProfile.logo');
const L = require('../../../src/modules/purchase/purchase.pdfLayout');

describe('company logo', () => {
  test('accepts a png, jpg or webp of at most 1MB', () => {
    expect(logoFileError({ mimetype: 'image/png', size: 2000 })).toBeNull();
    expect(logoFileError({ mimetype: 'image/jpeg', size: LOGO_MAX_BYTES })).toBeNull();
    expect(logoFileError({ mimetype: 'image/webp', size: 10 })).toBeNull();
  });

  test('refuses other types (svg too: it can hold scripts), larger files, and no file', () => {
    expect(logoFileError({ mimetype: 'image/svg+xml', size: 10 })).toBe('Logo harus berupa gambar PNG, JPG, atau WEBP');
    expect(logoFileError({ mimetype: 'application/pdf', size: 10 })).toMatch(/PNG, JPG, atau WEBP/);
    expect(logoFileError({ mimetype: 'image/png', size: LOGO_MAX_BYTES + 1 })).toBe('Ukuran logo maksimal 1MB');
    expect(logoFileError(undefined)).toBe('Pilih berkas logo');
  });

  test('is embedded in a PDF as a data URI', () => {
    expect(toDataUri(Buffer.from('abc'), 'image/png')).toBe('data:image/png;base64,YWJj');
    expect(toDataUri(Buffer.from(''), 'image/png')).toBeNull();
    expect(toDataUri(Buffer.from('abc'), 'image/svg+xml')).toBeNull();
  });

  test('the document head prints the logo instead of the initials when there is one', () => {
    const withLogo = L.head({ company: { name: 'Demo Site', logo: 'data:image/png;base64,YWJj' }, title: 'X', number: '1' });
    expect(withLogo).toContain('<img class="logo-img" src="data:image/png;base64,YWJj"');
    expect(withLogo).not.toContain('class="logo">DS<');
    const without = L.head({ company: { name: 'Demo Site' }, title: 'X', number: '1' });
    expect(without).toContain('<div class="logo">DS</div>');
  });
});
