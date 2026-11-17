jest.mock('../../../src/models', () => ({ Site: {} }));
jest.mock('../../../src/modules/setting/setting.service', () => ({}));
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));

const { buildReportHtml } = require('../../../src/modules/assetReport/assetReport.print');

const report = {
  number: 'BA/ASET/2026/10/0002',
  type: 'sold',
  status: 'APPROVED',
  incidentDate: '2026-10-15T00:00:00.000Z',
  description: 'Dijual ke <b>CV Mitra</b> & rekan',
  attachments: [{ id: 'm1', fileName: 'foto <depan>.jpg', filePath: 'uploads/x.jpg', mimeType: 'image/jpeg' }],
  proceedsAmount: 8000000,
  proceedsAccount: { accountNumber: '1-10001', name: 'Kas' },
  snapshot: {
    code: 'DEMO-SOLD/001',
    name: 'Mesin Fotokopi Canon',
    acquisitionDate: '2026-02-01T00:00:00.000Z',
    acquisitionCost: 10000000,
    accumulatedDepreciation: 1666666.64,
    bookValue: 8333333.36,
    estimatedGainLoss: -333333.36,
  },
  result: { accumulatedDepreciation: 1666666.64, bookValue: 8333333.36, gainLoss: -333333.36 },
  createdBy: { name: 'Rina' },
  createdAt: '2026-10-14T03:00:00.000Z',
  approvalPlan: [{ name: 'Persetujuan', roles: [{ role: 'r1', name: 'Chief Finance' }] }],
  approvals: [{ level: 0, role: 'r1', by: { name: 'Budi' }, at: '2026-10-16T04:00:00.000Z' }],
};

describe('buildReportHtml', () => {
  const html = buildReportHtml(report, {
    siteName: 'PT Contoh',
    precision: 2,
    images: { m1: 'data:image/jpeg;base64,AAAA' },
  });

  test('has the title of the type, the number and the figures at the site precision', () => {
    expect(html).toContain('Berita Acara Penjualan Aset');
    expect(html).toContain('BA/ASET/2026/10/0002');
    expect(html).toContain('Rp 8.333.333,36');
    expect(html).toContain('Rugi yang dibukukan');
    expect(html).toContain('PT Contoh');
  });

  test('puts the maker and the approver in the signature blocks', () => {
    expect(html).toContain('Dibuat oleh');
    expect(html).toContain('Disetujui oleh');
    expect(html).toContain('Budi');
    expect(html).toContain('Ditandatangani elektronik');
  });

  test('escapes everything that comes from data', () => {
    expect(html).not.toContain('<b>CV Mitra</b>');
    expect(html).toContain('&lt;b&gt;CV Mitra&lt;/b&gt; &amp; rekan');
    expect(html).toContain('foto &lt;depan&gt;.jpg');
  });

  test('the evidence photos are embedded and the other files are only named', () => {
    expect(html).toContain('src="data:image/jpeg;base64,AAAA"');
    expect(buildReportHtml(report, { images: {} })).not.toContain('<img');
  });

  test('a report that waits shows the empty block of the approver', () => {
    const waiting = buildReportHtml({ ...report, status: 'PENDING_APPROVAL', approvals: [], result: undefined });

    expect(waiting).toContain('menunggu tanda tangan');
    expect(waiting).toContain('Perkiraan rugi');
  });

  test('an uploaded signature stands in the box, with the time of the signing under the name', () => {
    const signed = {
      ...report,
      approvalSignatures: [
        { level: 0, by: 'Budi', media: { id: 'sig1', filePath: 'uploads/s.png', mimeType: 'image/png' } },
      ],
      approvals: [{ level: 0, role: 'r1', by: { id: 'Budi', name: 'Budi' }, at: '2026-10-16T04:00:00.000Z' }],
    };
    const withImage = buildReportHtml(signed, { images: { sig1: 'data:image/png;base64,BBBB' } });

    expect(withImage).toContain('src="data:image/png;base64,BBBB"');
    expect(withImage).toContain('alt="Tanda tangan Budi"');
    expect(withImage).toContain('class="when"');
    // without the file the electronic stamp is shown instead
    expect(buildReportHtml(signed, { images: {} })).toContain('class="stamp');
  });
});
