const { createAssetTemplate } = require('../../../src/modules/asset/asset.import.template');
const { ASSET_CATEGORIES, accumulatedAccountNumber } = require('../../../src/modules/asset/asset.import.categories');
const { ASSET_IMPORT } = require('../../../src/modules/asset/asset.import.columns');
const { inspectRows } = require('../../../src/modules/asset/asset.import.rules');
const { readRows } = require('../../../src/modules/productImport/productImport.file');

const account = (number, name, categoryID) => ({
  id: number,
  accountNumber: number,
  name,
  category: { categoryID },
  debit: 0,
  credit: 0,
});

const context = () => ({
  accounts: [
    ...ASSET_CATEGORIES.flatMap((category) => [
      account(category.assetAccount, category.name, 'AT'),
      account(accumulatedAccountNumber(category), `Akumulasi ${category.name}`, 'DA'),
    ]),
    account('1-10001', 'Kas Kecil Badan Pengelola', 'KB'),
    account('2-10001', 'Hutang Vendor Lift', 'AP'),
    account('6-50000', 'Biaya Peny. Building Improvement', 'BOP'),
  ],
  vendors: [{ displayName: 'Vendor Site Uji' }],
  tags: [],
  assets: [],
  periods: [],
  openingEquityAccount: null,
});

const fillRow = (sheet, location = 'Ruang Mesin') => {
  const worksheet = sheet;
  worksheet.getCell('A6').value = 'Aset Uji Template PRO-191';
  worksheet.getCell('B6').value = 'Perolehan baru';
  worksheet.getCell('C6').value = 'Mesin & genset';
  worksheet.getCell('D6').value = '01/11/2026';
  worksheet.getCell('E6').value = 10000000;
  worksheet.getCell('K6').value = location;
  worksheet.getCell('P6').value = 'Tidak';
};

describe('PRO-191 asset import workbook', () => {
  it('matches the six-sheet QA reference and keeps site-specific choices', async () => {
    const workbook = createAssetTemplate(context(), 2);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      'Template Aset',
      'Petunjuk Pengisian',
      'Referensi Kategori',
      'Referensi Vendor',
      'Referensi Akun Bayar',
      'Referensi Akun Beban',
    ]);
    const sheet = workbook.getWorksheet('Template Aset');
    expect(sheet.getColumn('A').width).toBe(34);
    expect(sheet.getColumn('Q').width).toBe(38);
    expect(sheet.getRow(5).height).toBe(32);
    expect(sheet.getRow(5).values.slice(1)).toEqual([
      'Nama Aset *',
      'Jenis Pencatatan *',
      'Kategori *',
      'Tanggal Perolehan *',
      'Nilai Perolehan *',
      'Kondisi (Baru/Bekas)',
      'Merek',
      'Tipe / Model',
      'Nomor Seri',
      'Garansi Sampai',
      'Lokasi *',
      'Penanggung Jawab',
      'Vendor',
      'Tag',
      'Catatan',
      'Aktifkan (Ya/Tidak)',
      'Dibayar Dari / Terhutang Ke',
      'Beban Penyusutan',
      'Metode Penyusutan',
      'Masa Manfaat (tahun)',
      'Nilai Sisa',
      'Mulai Disusutkan (MM/YYYY)',
      'Akumulasi Penyusutan',
      'Tanggal Dicatat',
    ]);
    expect(sheet.getCell('A6').value).toBeNull();
    expect(sheet.dataValidations.model['C6:C5005'].formulae).toEqual(["'Referensi Kategori'!$A$2:$A$10"]);
    expect(workbook.getWorksheet('Petunjuk Pengisian').getCell('B7').value).toContain('DD/MM/YYYY');
    expect(workbook.getWorksheet('Petunjuk Pengisian').getCell('A9').value).toBe('Kondisi');
    expect(workbook.getWorksheet('Petunjuk Pengisian').getCell('B14').value).toBe('Wajib. Tempat aset berada.');
    expect(workbook.getWorksheet('Petunjuk Pengisian').getCell('A36').value).toBe('CONTOH SAJA — ganti sesuai data Anda');
    expect(workbook.getWorksheet('Petunjuk Pengisian').getColumn('B').width).toBe(96);
    expect(workbook.getWorksheet('Referensi Kategori').getCell('B2').value).toContain('1-20004');
    expect(workbook.getWorksheet('Referensi Vendor').getCell('A2').value).toBe('Vendor Site Uji');
    expect(workbook.getWorksheet('Referensi Akun Bayar').getCell('A2').value).toContain('Kas Kecil Badan Pengelola');
    expect(workbook.getWorksheet('Referensi Akun Beban').getCell('A2').value).toContain('6-50000');
  });

  it('parses the new sheet and rejects missing location during preview', async () => {
    const workbook = createAssetTemplate(context(), 2);
    fillRow(workbook.getWorksheet('Template Aset'), '');
    const bytes = await workbook.xlsx.writeBuffer();
    const rows = readRows(Buffer.from(bytes), 'template-impor-aset-tetap.xlsx', ASSET_IMPORT);
    expect(rows).toHaveLength(1);
    expect(rows[0].values.acquisitionDate).toBe('01/11/2026');
    const checked = inspectRows(rows, context(), 2, '2026-12-29');
    expect(checked[0].preview.errors).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'location' })]));
  });

  it('continues reading older two-sheet templates', async () => {
    const workbook = createAssetTemplate(context(), 2);
    const sheet = workbook.getWorksheet('Template Aset');
    sheet.name = 'Template Aset Tetap';
    sheet.getCell('H5').value = 'Tipe/Model';
    sheet.getCell('K5').value = 'Lokasi';
    fillRow(sheet);
    sheet.getCell('H6').value = 'Model Lama';
    const bytes = await workbook.xlsx.writeBuffer();
    const rows = readRows(Buffer.from(bytes), 'old-template.xlsx', ASSET_IMPORT);
    expect(rows[0].values.modelType).toBe('Model Lama');
    expect(rows[0].values.location).toBe('Ruang Mesin');
  });
});

describe('PRO-191 preview retest', () => {
  const row = (rowNumber, name, acquisitionCost = 12000000) => ({
    rowNumber,
    values: {
      name,
      recordType: 'Perolehan baru',
      categoryName: 'Mesin & genset',
      acquisitionDate: '05/11/2026',
      acquisitionCost,
      location: 'Ruang Mesin',
      activate: 'Ya',
      creditAccount: '1-10001',
    },
    errors: [],
  });
  it('compares the asset name before warning about a duplicate', () => {
    const ctx = context();
    ctx.assets = [
      {
        name: 'Aset Lama',
        categoryName: 'Mesin & genset',
        acquisitionDate: new Date('2026-11-05'),
        acquisitionCost: 12000000,
        location: 'Ruang Mesin',
      },
    ];
    const result = inspectRows([row(6, 'Nama Lain Sekali'), row(7, 'Nama Berbeda')], ctx, 2, '2026-12-29');
    expect(result.map((item) => item.preview.warnings)).toEqual([[], []]);
    expect(inspectRows([row(6, 'Aset Lama')], ctx, 2, '2026-12-29')[0].preview.warnings).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'name' })])
    );
  });
  it('rejects an unaffordable cash payment on the source row', () => {
    const ctx = context();
    const cash = ctx.accounts.find((item) => item.accountNumber === '1-10001');
    cash.isBankAndCash = true;
    cash.amount = 100000;
    const result = inspectRows([row(6, 'Aset Sangat Mahal', 999999999999)], ctx, 2, '2026-12-29');
    expect(result[0].preview.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'creditAccount', message: expect.stringContaining('tidak cukup') }),
      ])
    );
  });
  it('checks the remaining bank balance across rows', () => {
    const ctx = context();
    const cash = ctx.accounts.find((item) => item.accountNumber === '1-10001');
    cash.isBankAndCash = true;
    cash.amount = 100000;
    const first = row(6, 'Mesin A', 60000);
    const second = row(7, 'Mesin B', 60000);
    first.values.depreciationMethod = 'Tidak disusutkan';
    second.values.depreciationMethod = 'Tidak disusutkan';
    const result = inspectRows([first, second], ctx, 2, '2026-12-29');
    expect(result[0].preview.errors).toEqual([]);
    expect(result[1].preview.errors).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'creditAccount' })]));
  });
});

describe('PRO-191 row messages', () => {
  const inspect = (values) =>
    inspectRows(
      [
        {
          rowNumber: 6,
          values: {
            name: 'Mesin',
            recordType: 'Perolehan baru',
            categoryName: 'Mesin & genset',
            acquisitionDate: '20/11/2026',
            acquisitionCost: 12000000,
            location: 'Ruang Mesin',
            creditAccount: '2-10001',
            ...values,
          },
          errors: [],
        },
      ],
      context(),
      2,
      '2026-12-29'
    )[0].preview.errors;
  const messages = (values, field) =>
    inspect(values)
      .filter((error) => error.field === field)
      .map((error) => error.message);

  it('names the column that must stay empty', () => {
    expect(messages({ activate: 'Tidak' }, 'creditAccount')).toEqual([
      'Kolom "Dibayar Dari / Terhutang Ke" harus kosong saat Aktifkan diisi Tidak.',
    ]);
  });

  it('tells an unusable account apart from an empty one', () => {
    expect(messages({ creditAccount: '' }, 'creditAccount')[0]).toContain('wajib dipilih');
    expect(messages({ creditAccount: '9-99999' }, 'creditAccount')).toEqual([expect.stringContaining('akun induk')]);
    expect(messages({ deprExpenseAccount: '9-99999' }, 'deprExpenseAccount')).toEqual([
      expect.stringContaining('akun induk'),
    ]);
  });

  it('warns when the asset account already has an opening balance, without blocking the row', () => {
    const ctx = context();
    ctx.accounts.find((item) => item.accountNumber === '1-20003').debit = 5000000;
    const [result] = inspectRows(
      [
        {
          rowNumber: 6,
          values: {
            name: 'Mesin',
            recordType: 'Perolehan baru',
            categoryName: 'Mesin & genset',
            acquisitionDate: '20/11/2026',
            acquisitionCost: 12000000,
            location: 'Ruang Mesin',
            creditAccount: '2-10001',
            deprExpenseAccount: '6-50000',
          },
          errors: [],
        },
      ],
      ctx,
      2,
      '2026-12-29'
    );
    expect(result.preview.errors).toEqual([]);
    expect(result.preview.catchUp).toBe(0);
    expect(result.preview.warnings).toEqual([expect.objectContaining({ field: 'assetAccount' })]);
  });

  it('gives one reason per mistake', () => {
    const all = (values) => inspect({ deprExpenseAccount: '6-50000', ...values }).map((error) => error.field);
    expect(all({ categoryName: 'Tidak ada' })).toEqual(['categoryName']);
    expect(all({ deprExpenseAccount: '1-10001' })).toEqual(['deprExpenseAccount']);
    expect(all({ creditAccount: '1-20003' })).toEqual(['creditAccount']);
    expect(all({ usefulLifeYears: 'abc' })).toEqual(['usefulLifeYears']);
    expect(all({ activate: 'x' })).toEqual(['activate']);
    expect(messages({ depreciationMethod: 'Tidak disusutkan', usefulLifeYears: 41 }, 'usefulLifeYears')).toEqual([
      expect.stringContaining('tidak berlaku'),
    ]);
    expect(messages({ tags: 'A, B' }, 'tags')).toHaveLength(2);
  });

  it('reports an invalid useful life once', () => {
    expect(messages({ usefulLifeYears: 41 }, 'usefulLifeYears')).toHaveLength(1);
  });
});

describe('PRO-191 opening balance depreciation', () => {
  const opening = (values, today = '2026-12-30') => {
    const ctx = context();
    ctx.accounts.push(account('6-50001', 'Biaya Peny. Mesin', 'BOP'));
    ctx.openingEquityAccount = account('3-10000', 'Ekuitas Saldo Awal', 'EKU');
    const row = {
      name: 'Mesin lama',
      recordType: 'Saldo awal',
      categoryName: 'Mesin & genset',
      acquisitionDate: '10/11/2025',
      acquisitionCost: 96000000,
      usefulLifeYears: 8,
      accumulatedDepreciation: 0,
      recordedDate: '30/11/2026',
      location: 'Ruang Mesin',
      ...values,
    };
    return inspectRows([{ rowNumber: 6, values: row, errors: [] }], ctx, 2, today)[0];
  };

  it('books every missed month when the asset was never depreciated', () => {
    const { payload, preview } = opening({});
    expect(preview.errors).toEqual([]);
    expect(preview.catchUp).toBe(13000000);
    expect(preview.bookValue).toBe(83000000);
    expect(payload.depreciationRemainderMonths).toBeNull();
    expect(payload.depreciationRemainderStartDate).toBeNull();
  });

  it('still continues over the remaining life when depreciation was booked before', () => {
    const { payload, preview } = opening({
      acquisitionDate: '12/09/2021',
      acquisitionCost: 540000000,
      accumulatedDepreciation: 340000000,
    });
    expect(payload.depreciationRemainderMonths).toBe(34);
    expect(preview.catchUp).toBe(5882352);
  });
});

describe('PRO-191 legacy string acquisition date', () => {
  it('still inspects rows when a stored asset keeps its date as text (lean read on commit)', () => {
    const ctx = context();
    ctx.assets = [
      {
        name: 'Aset Lama',
        categoryName: 'Mesin & genset',
        acquisitionDate: '2026-11-05',
        acquisitionCost: 12000000,
        location: 'Ruang Mesin',
      },
    ];
    const rows = [
      {
        rowNumber: 6,
        values: {
          name: 'Aset Lama',
          recordType: 'Perolehan baru',
          categoryName: 'Mesin & genset',
          acquisitionDate: '05/11/2026',
          acquisitionCost: 12000000,
          location: 'Ruang Mesin',
          activate: 'Tidak',
        },
        errors: [],
      },
    ];
    const [result] = inspectRows(rows, ctx, 2, '2026-12-29');
    expect(result.preview.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'name' })]));
  });
});
