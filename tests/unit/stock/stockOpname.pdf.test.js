const { buildOpnameReportHtml } = require('../../../src/modules/stock/stockOpname.pdf');

const opname = (extra = {}) => ({
  number: 'SO/2026/11/0003',
  status: 'posted',
  date: '2026-11-20',
  postedAt: '2026-11-21',
  warehouse: { name: 'Gudang Lt. 2', code: 'GDG-002' },
  scope: { type: 'all' },
  notes: 'Hitung <b>akhir</b> bulan',
  counterUser: { name: 'Rudi' },
  createdBy: { name: 'Sari' },
  summary: {
    counted: 2,
    total: 3,
    withDiff: 1,
    gainQty: 0,
    lossQty: 1,
    gainValue: 0,
    lossValue: 1234.567,
    netValue: -1234.567,
  },
  lines: [
    {
      name: 'Kertas A4',
      unit: 'rim',
      bookQty: 10,
      countedQty: 9,
      diffQty: -1,
      diffValue: -1234.567,
      reason: 'hilang',
      note: '',
    },
    { name: 'Pulpen', unit: 'pcs', bookQty: 5, countedQty: 5, diffQty: 0, diffValue: 0 },
  ],
  ...extra,
});

describe('buildOpnameReportHtml', () => {
  it('lists only products with a difference, with reason and value at the precision of the site', () => {
    const html = buildOpnameReportHtml({
      opname: opname(),
      submittedBy: { name: 'Sari' },
      approvedBy: { name: 'Budi' },
      precision: 0,
    });
    expect(html).toContain('Kertas A4');
    expect(html).not.toContain('Pulpen');
    expect(html).toContain('Hilang');
    expect(html).toContain('-Rp 1.235');
    expect(html).toContain('Budi');
  });

  it('escapes what comes from data', () => {
    const html = buildOpnameReportHtml({ opname: opname(), precision: 2 });
    expect(html).not.toContain('<b>akhir</b>');
    expect(html).toContain('&lt;b&gt;akhir&lt;/b&gt;');
  });

  it('says so when nothing differs and leaves the approver empty until it is posted', () => {
    const html = buildOpnameReportHtml({
      opname: opname({
        status: 'pending_approval',
        lines: [],
        summary: { counted: 3, total: 3, withDiff: 0, gainQty: 0, lossQty: 0, gainValue: 0, lossValue: 0, netValue: 0 },
      }),
      approvedBy: { name: 'Budi' },
      precision: 2,
    });
    expect(html).toContain('Tidak ada selisih');
    expect(html).toContain('Belum diposting');
    expect(html).not.toContain('Budi');
  });
});
