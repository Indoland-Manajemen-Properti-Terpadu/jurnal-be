const mongoose = require('mongoose');
const { approvalSlots, withSignatureQrs } = require('../../../src/modules/purchase/purchase.signatures');
const L = require('../../../src/modules/purchase/purchase.pdfLayout');
const { readProof } = require('../../../src/modules/purchase/purchase.signatureProof');
const { statusOf, signatureDocumentStatus } = require('../../../src/modules/purchase/purchase.signatureStatus');
const config = require('../../../src/config/config');

describe('purchase PDF electronic signatures', () => {
  test('uses the verifier role instead of a generic approval step as the QR job title', () => {
    const users = new Map([['u1', { name: 'Raga', title: 'Staff Procurement' }]]);
    const slots = approvalSlots(
      { approvalPlan: [{ name: 'Persetujuan' }], approvals: [{ level: 0, by: 'u1', at: new Date() }] },
      users,
      'Diverifikasi oleh',
      'Diverifikasi'
    );
    expect(slots[0]).toMatchObject({ title: 'Staff Procurement', action: 'Diverifikasi' });
  });

  test('uses the saved approval levels and only signs recorded actions', async () => {
    const users = new Map([['u1', { name: 'Raga', title: 'Accounting' }]]);
    const doc = {
      approvalPlan: [{ name: 'Chief Finance' }, { name: 'Building Manager' }],
      approvals: [{ level: 0, by: 'u1', at: '2026-12-08T10:00:00.000Z' }],
    };
    const logo = 'data:image/png;base64,YWJj';
    const people = await withSignatureQrs('FPPBJ/2026/12/0001', approvalSlots(doc, users), {
      baseUrl: 'https://acc.proapps.id',
      logo,
      document: { model: 'PurchaseRequest', id: '6b17d84b42a2470c0b9ceda8' },
    });
    expect(people).toHaveLength(2);
    expect(people[0]).toMatchObject({ name: 'Raga', title: 'Chief Finance', action: 'Disetujui' });
    expect(people[0].qr).toMatch(/^data:image\/png;base64,/);
    expect(people[0].qrLogo).toBe(logo);
    expect(people[0].verificationUrl).toMatch(/^https:\/\/acc\.proapps\.id\/verify\/purchase-signature\/v1\./);
    expect(people[0].verificationUrl).not.toContain('Raga');
    const token = people[0].verificationUrl.split('/').pop();
    expect(readProof(token, config.jwt.secret)).toMatchObject({
      number: 'FPPBJ/2026/12/0001',
      action: 'Disetujui',
      name: 'Raga',
      title: 'Chief Finance',
      at: '8 Des 2026, 17:00 WIB',
      document: { model: 'PurchaseRequest', id: '6b17d84b42a2470c0b9ceda8' },
    });
    expect(readProof(`${token.slice(0, -1)}x`, config.jwt.secret)).toBeNull();
    expect(people[1]).toMatchObject({ title: 'Building Manager' });
    expect(people[1].qr).toBeUndefined();
    const html = L.signatures(people);
    expect(html).toContain('secara elektronik');
    expect(html).toContain('href="https://acc.proapps.id/verify/purchase-signature/');
    expect(html).toContain('class="sign-qr-logo" src="data:image/png;base64,YWJj"');
    expect(html).toContain('8 Des 2026, 17:00 WIB');
    expect(html).toContain('Building Manager');
  });

  test('a valid historical signature remains valid while cancellation is reported separately', () => {
    expect(statusOf('PurchaseRequest', { status: 'CANCELLED' })).toEqual({
      documentStatus: 'CANCELLED',
      documentStatusLabel: 'Dibatalkan',
      documentWarning: 'Dokumen ini telah dibatalkan',
    });
    expect(statusOf('PurchaseRequest', { status: 'IN_PROCUREMENT', procurement: { status: 'REJECTED' } })).toEqual({
      documentStatus: 'REJECTED',
      documentStatusLabel: 'Pengadaan ditolak',
      documentWarning: 'Pengadaan pada dokumen ini ditolak',
    });
    expect(statusOf('PurchasePayment', { status: 'VOID' })).toMatchObject({
      documentStatus: 'VOID',
      documentWarning: 'Voucher ini telah dibatalkan',
    });
  });

  test('an older QR without a document id resolves status only for one matching document', async () => {
    const original = mongoose.models.PurchaseRequest;
    const find = jest.fn();
    mongoose.models.PurchaseRequest = { find };
    const query = (rows) => ({
      setOptions() {
        return this;
      },
      select() {
        return this;
      },
      limit() {
        return this;
      },
      lean: async () => rows,
    });
    try {
      find.mockReturnValueOnce(query([{ status: 'CANCELLED' }]));
      expect(await signatureDocumentStatus(null, 'FPPBJ/2026/11/0053')).toMatchObject({
        documentStatus: 'CANCELLED',
      });
      find.mockReturnValueOnce(query([{ status: 'CANCELLED' }, { status: 'VERIFIED' }]));
      expect(await signatureDocumentStatus(null, 'FPPBJ/2026/11/0053')).toBeNull();
    } finally {
      if (original) mongoose.models.PurchaseRequest = original;
      else delete mongoose.models.PurchaseRequest;
    }
  });

  test('document header omits status and places document below company', () => {
    const html = L.head({
      company: { name: 'Demo Site' },
      title: 'PAYMENT REQUEST',
      number: 'PR/1',
      status: { label: 'Draf' },
    });
    expect(html).toContain('PAYMENT REQUEST');
    expect(html).not.toContain('Draf');
    expect(html.indexOf('Demo Site')).toBeLessThan(html.indexOf('PAYMENT REQUEST'));
  });
});
