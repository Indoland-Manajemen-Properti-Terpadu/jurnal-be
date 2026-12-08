const XLSX = require('xlsx');
const { movementsFilterText, cardSheet, cardFileName, sheetName } = require('../../../src/modules/stock/stock.sheets');

describe('stock export sheets', () => {
  describe('movementsFilterText', () => {
    test('names the period, warehouse and types of the filter', () => {
      const text = movementsFilterText(
        { startDate: '2026-11-01', endDate: '2026-11-25', types: ['REVERSAL', 'OPNAME_LOSS'] },
        { warehouse: { code: 'GDG-004', name: 'Gudang Lama' } }
      );
      expect(text).toBe('Periode 01/11/2026 - 25/11/2026 · Gudang GDG-004 · Jenis Pembatalan, Penyesuaian opname (kurang)');
    });

    test('says "Semua" when no warehouse or type is chosen, and adds the other filters', () => {
      const text = movementsFilterText({ endDate: '2026-11-25', search: 'PDH' }, { product: { name: 'Elbow PVC' } });
      expect(text).toBe('Periode s.d. 25/11/2026 · Gudang Semua · Jenis Semua · Produk Elbow PVC · Cari "PDH"');
    });

    test('joins a single type and the type list without repeating', () => {
      expect(movementsFilterText({ type: 'REVERSAL', types: ['REVERSAL'] })).toBe(
        'Periode Semua tanggal · Gudang Semua · Jenis Pembatalan'
      );
    });
  });

  describe('cardSheet', () => {
    const card = {
      precision: 0,
      product: { name: 'Elbow PVC', sku: 'SKU-1', unit: 'pcs' },
      warehouse: { code: 'GDG-001', name: 'Gudang Utama' },
      from: '2026-11-01',
      to: '2026-11-25',
      transfersExcluded: false,
      opening: { quantity: 2, value: 2000 },
      totalIn: 3,
      totalOut: 1,
      closing: { quantity: 4, value: 4300 },
      rows: [
        {
          date: '2026-11-10T03:00:00.000Z',
          documentNumber: 'PNB/1',
          typeLabel: 'Penerimaan barang',
          warehouse: { code: 'GDG-001' },
          quantityIn: 3,
          quantityOut: 0,
          balanceQty: 5,
          unitCost: 1100,
          value: 3300,
          balanceValue: 5300,
          avgCost: 1060,
        },
        {
          date: '2026-11-20T03:00:00.000Z',
          documentNumber: 'SO/1',
          typeLabel: 'Penyesuaian opname (kurang)',
          warehouse: { code: 'GDG-001' },
          quantityIn: 0,
          quantityOut: 1,
          balanceQty: 4,
          unitCost: 1000,
          value: 1000,
          balanceValue: 4300,
          avgCost: 1075,
        },
      ],
    };
    const rows = XLSX.utils.sheet_to_json(cardSheet(card), { header: 1, defval: '' });

    test('has the title, the filter line, the opening, every movement and the closing', () => {
      expect(rows[0][0]).toBe('Kartu Stok - Elbow PVC');
      expect(rows[1][0]).toBe('SKU SKU-1 · Satuan pcs · Periode 01/11/2026 - 25/11/2026 · Gudang GDG-001');
      expect(rows[3][0]).toBe('Tanggal');
      expect(rows[4].slice(2, 11)).toEqual(['Saldo awal', '', '', '', 2, '', '', 2000, 1000]);
      expect(rows[5]).toEqual(['10/11/2026', 'PNB/1', 'Penerimaan barang', 'GDG-001', 3, 0, 5, 1100, 3300, 5300, 1060]);
      expect(rows[6].slice(4, 7)).toEqual([0, 1, 4]);
      expect(rows[7].slice(2, 11)).toEqual(['Saldo akhir', '', 3, 1, 4, '', '', 4300, 1075]);
    });

    test('notes that transfers are left out when the card covers every warehouse', () => {
      const all = XLSX.utils.sheet_to_json(cardSheet({ ...card, warehouse: null, transfersExcluded: true }), {
        header: 1,
        defval: '',
      });
      expect(all[1][0]).toContain('Gudang Semua');
      expect(all[all.length - 1][0]).toContain('Pindah barang antar gudang tidak dihitung');
    });

    test('uses the money format of the site precision on the money columns', () => {
      const ws = cardSheet({ ...card, precision: 3 });
      expect(ws.H6.z).toBe(ws.J6.z);
      expect(ws.H6.z).toContain('0.000');
      expect(ws.G6.z).toBeUndefined();
    });
  });

  test('file and sheet names are safe', () => {
    expect(cardFileName('Kabel NYM 2x1,5 / 50m', '20261125')).toBe('kartu-stok-kabel-nym-2x1-5-50m-20261125.xlsx');
    expect(cardFileName('', '20261125')).toBe('kartu-stok-produk-20261125.xlsx');
    expect(sheetName('Kartu Stok - Kabel [NYM]: 2x1,5 / gulungan panjang')).toHaveLength(31);
    expect(sheetName('Kartu Stok - A/B')).toBe('Kartu Stok - A B');
  });
});
