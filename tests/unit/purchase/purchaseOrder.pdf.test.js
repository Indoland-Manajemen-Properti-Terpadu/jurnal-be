const {
  buildPurchaseOrderHtml,
  buildPurchaseOrderFooter,
  termText,
  termDetail,
  initialsOf,
} = require('../../../src/modules/purchaseOrder/purchaseOrder.pdf');

const order = {
  transactionNumber: 'PO/2026/11/0011',
  transactionDate: '2026-11-03',
  expectedDate: '2026-12-15',
  items: [{ description: 'Kertas <A4>', specification: '80 gsm', quantity: 50, unit: { name: 'rim' }, unitPrice: 56000 }],
  subtotal: 2800000,
  discountAmount: 0,
  taxAmount: 308000,
  total: 3108000,
};

describe('termDetail and termText', () => {
  test('says what the term means under its name, as the prototype prints it', () => {
    const cad = { name: 'CAD', dueBasis: 'receipt_date', dueDays: 0, advanceType: 'none', billingSplit: 'single' };
    expect(termDetail(cad)).toBe('bayar setelah diterima - jatuh tempo saat penerimaan');
    expect(termDetail({ dueBasis: 'receipt_date', dueDays: 30, billingSplit: 'milestone', installments: 3 })).toBe(
      '3 termin - tempo 30 hari sejak penerimaan'
    );
    expect(termDetail({ dueBasis: 'vendor_invoice_date', dueDays: 14, advanceType: 'partial', advancePercent: 30 })).toBe(
      'DP 30% - tempo 14 hari sejak faktur'
    );
    expect(termDetail({ advanceType: 'full' })).toBe('dibayar di muka');
    expect(termText(cad)).toBe('CAD · bayar setelah diterima - jatuh tempo saat penerimaan');
    expect(termText(null)).toBe('-');
  });
});

describe('initialsOf', () => {
  test('two first letters of the company name for the logo', () => {
    expect(initialsOf('Demo Site')).toBe('DS');
    expect(initialsOf('indoland group jakarta')).toBe('IG');
    expect(initialsOf('')).toBe('-');
  });
});

describe('buildPurchaseOrderHtml', () => {
  test('a CBD PO prints the physical item once at its contracted unit price', () => {
    const html = buildPurchaseOrderHtml({
      order: {
        ...order,
        termSnapshot: { name: 'CBD', advanceType: 'full' },
        items: [
          {
            id: 'advance-1',
            requestItem: 'request-1',
            description: 'Kertas — Uang muka 100%',
            quantity: 1,
            unitPrice: 805000,
            amount: 805000,
            billOnly: true,
            schedule: { kind: 'ADVANCE' },
          },
          {
            id: 'physical-1',
            requestItem: 'request-1',
            description: 'Kertas',
            quantity: 35,
            unit: { name: 'pack' },
            unitPrice: 0,
            amount: 0,
            schedule: { kind: 'FULL' },
          },
        ],
      },
      precision: 0,
    });
    expect(html).not.toContain('Uang muka 100%');
    expect(html).toContain('>35<');
    expect(html).toContain('Rp 23.000');
    expect(html).toContain('Rp 805.000');
  });

  test('CBD line total uses the stored amount when the displayed unit price is rounded', () => {
    const html = buildPurchaseOrderHtml({
      order: {
        ...order,
        termSnapshot: { name: 'CBD', advanceType: 'full' },
        items: [
          { id: 'a', requestItem: 'r', quantity: 1, unitPrice: 100, amount: 100, schedule: { kind: 'ADVANCE' } },
          { id: 'p', requestItem: 'r', description: 'Barang', quantity: 3, unitPrice: 0, amount: 0 },
        ],
      },
      precision: 2,
    });
    expect(html).toContain('Rp 33,33');
    expect(html).toContain('<td class="r strong">Rp 100,00</td>');
  });

  test('a PO shows the company, the vendor, the warehouse it goes to, the lines, the total in words and escapes data', () => {
    const html = buildPurchaseOrderHtml({
      order,
      company: { name: 'Demo Site', npwp: '00.000.000.0-000.000', phone: '(021) 000-0000' },
      vendor: { name: 'PT Alfa', pic: 'Rina', email: 'rina@alfa.co.id' },
      shipTo: { name: 'Gudang Utama', code: 'GDG-001', pic: 'Rudi' },
      requestNumber: 'FPPBJ/2026/11/0011',
      createdBy: { name: 'Maya Sari', title: 'Staff Accounting' },
      approverTitle: 'Building Manager',
      taxRates: [11],
      precision: 0,
    });
    expect(html).toContain('PURCHASE ORDER');
    expect(html).toContain('>DS<');
    expect(html).toContain('NPWP 00.000.000.0-000.000 - Telp (021) 000-0000');
    expect(html).toContain('Kirim ke');
    expect(html).toContain('GDG-001');
    expect(html).toContain('rina@alfa.co.id');
    expect(html).toContain('Kertas &lt;A4&gt;');
    expect(html).toContain('PPN 11%');
    expect(html).toContain('Rp 3.108.000');
    expect(html).toContain('Total PO');
    expect(html).toContain('Tiga juta seratus delapan ribu rupiah');
    expect(html).toContain('Faktur pajak atas nama dan NPWP Demo Site.');
    expect(html).toContain('Building Manager');
  });

  test('a work order is an SPK with the scope of work instead of a warehouse', () => {
    const lines = [1, 2, 3].map((n) => ({
      description: `Renovasi - Termin ${n} dari 3`,
      quantity: 1,
      schedule: { kind: 'TERM' },
      unitPrice: 1000,
    }));
    const html = buildPurchaseOrderHtml({ order: { ...order, items: lines, isService: true }, precision: 2 });
    expect(html).toContain('SURAT PERINTAH KERJA');
    expect(html).toContain('3 lingkup pekerjaan');
    expect(html).toContain('Target selesai');
    expect(html).toContain('>termin<');
    expect(html).not.toContain('Kirim ke');
    expect(html).toContain('Total SPK');
  });

  test('an SPK prints the retention amount, maintenance period and approver name', () => {
    const html = buildPurchaseOrderHtml({
      order: {
        ...order,
        isService: true,
        retention: { totalAmount: 7500000, maintenanceDuration: 6, maintenanceUnit: 'month' },
        termSnapshot: {
          name: 'Termin',
          hasRetention: true,
          retentionPercent: 5,
          maintenanceDuration: 6,
          maintenanceUnit: 'month',
        },
      },
      approvedBy: { name: 'Budi', title: 'Building Manager' },
      precision: 0,
    });
    expect(html).toContain('Total retensi');
    expect(html).toContain('Rp 7.500.000');
    expect(html).toContain('Masa pemeliharaan');
    expect(html).toContain('6 bulan');
    expect(html).toContain('Budi');
    expect(html).toContain('Building Manager');
    expect(html).toContain('signs compact');
  });

  test('the footer numbers the pages and names the order', () => {
    const footer = buildPurchaseOrderFooter(order, new Date('2026-11-04T03:00:00Z'));
    expect(footer).toContain('Dicetak 4 Nov 2026 dari Jurnal Accounting');
    expect(footer).toContain('PO/2026/11/0011 - Halaman <span class="pageNumber"></span>');
  });
});
