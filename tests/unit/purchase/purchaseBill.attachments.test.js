const {
  attachmentKindError,
  addKindedAttachments,
  withAttachmentKinds,
} = require('../../../src/modules/purchaseBill/purchaseBill.attachments');

describe('attachmentKindError', () => {
  test('one vendor invoice or tax invoice per upload, any number of other files', () => {
    expect(attachmentKindError('VENDOR_INVOICE', 1)).toBeNull();
    expect(attachmentKindError('TAX_INVOICE', 2)).toBe('Faktur pajak hanya satu berkas per faktur');
    expect(attachmentKindError('OTHER', 5)).toBeNull();
    expect(attachmentKindError('KTP', 1)).toBe('Jenis lampiran tidak valid');
  });
});

describe('addKindedAttachments', () => {
  const current = {
    attachments: ['m1', 'm2', 'm3'],
    attachmentKinds: [
      { media: 'm1', kind: 'VENDOR_INVOICE' },
      { media: 'm2', kind: 'TAX_INVOICE' },
    ],
  };

  test('a new vendor invoice replaces the old one and keeps the rest', () => {
    expect(addKindedAttachments(current, ['m4'], 'VENDOR_INVOICE')).toEqual({
      attachments: ['m2', 'm3', 'm4'],
      attachmentKinds: [
        { media: 'm2', kind: 'TAX_INVOICE' },
        { media: 'm4', kind: 'VENDOR_INVOICE' },
      ],
      replaced: ['m1'],
    });
  });

  test('other files are only added', () => {
    const next = addKindedAttachments(current, ['m4', 'm5'], 'OTHER');
    expect(next.attachments).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    expect(next.replaced).toEqual([]);
  });

  test('a bill without kinds yet gets its first tax invoice', () => {
    expect(addKindedAttachments({ attachments: [{ _id: 'm1' }] }, ['m2'], 'TAX_INVOICE')).toEqual({
      attachments: ['m1', 'm2'],
      attachmentKinds: [{ media: 'm2', kind: 'TAX_INVOICE' }],
      replaced: [],
    });
  });
});

describe('withAttachmentKinds', () => {
  test('each media gets its kind; media without an entry is OTHER', () => {
    const view = withAttachmentKinds(
      [
        { id: 'm1', url: '/a.pdf' },
        { id: 'm2', url: '/b.pdf' },
      ],
      [{ media: 'm1', kind: 'VENDOR_INVOICE' }]
    );
    expect(view).toEqual([
      { id: 'm1', url: '/a.pdf', kind: 'VENDOR_INVOICE', kindLabel: 'Invoice vendor' },
      { id: 'm2', url: '/b.pdf', kind: 'OTHER', kindLabel: 'Lampiran lain' },
    ]);
  });
});
