const { MAX_UNIT_PRICE } = require('../product/product.rules');
const { PRODUCT_ACCOUNT_RULES } = require('../product/product.accounts');
const { isHeadAccount } = require('../account/account.hierarchy');
const { BANK_NAMES } = require('../contact/contact.constant');
const { NPWP_ERROR } = require('../contact/contact.rules');
const REGIONS = require('../contact/data/indonesiaRegions.json');

const MAX_IMPORT_ROWS = 5000;
const HEADER_ROW = 5;
const text = (key, title, group, options = {}) => ({ key, path: key, title, group, ...options });
const flag = (key, title, group, path = key, defaultValue = false) =>
  text(key, title, group, { path, type: 'boolean', defaultValue, options: ['Ya', 'Tidak'], hint: 'Ya/Tidak' });
const reference = (key, title, group, path, source, sheet, label = title, extra = []) =>
  text(key, title, group, { path, source, ref: { sheet, label, extra } });
const unit = (key, title, group, path) =>
  reference(key, title, group, path, 'units', 'Referensi Satuan', 'Nama Satuan', [
    { label: 'Deskripsi', key: 'description' },
  ]);
const account = (key, title, group, path, source) => reference(key, title, group, path, source, 'Referensi Akun');
const tax = (key, title, group, path) => reference(key, title, group, path, 'taxes', 'Referensi Pajak');
const price = (key, title, group, path) => text(key, title, group, { path, type: 'money', max: MAX_UNIT_PRICE });
const address = (prefix, title, group) => {
  const suffix = prefix === 'billing' ? '' : ' Pengiriman';
  const base = `addresses.${prefix}`;
  return [
    text(`${prefix}Address`, `Alamat ${title}`, group, { path: `${base}.general`, aliases: [`${prefix} Address`] }),
    text(`${prefix}Province`, `Provinsi${suffix}`, group, {
      path: `${base}.detail.province`,
      source: 'provinces',
      aliases: [`${prefix} Province`],
    }),
    {
      ...reference(
        `${prefix}City`,
        `Kota / Kabupaten${suffix}`,
        group,
        `${base}.detail.city`,
        'cities',
        'Referensi Wilayah',
        'Kota / Kabupaten',
        [{ label: 'Provinsi', key: 'province' }]
      ),
      aliases: [`${prefix} City`],
    },
    text(`${prefix}Zip`, `Kode Pos${suffix}`, group, {
      path: `${base}.detail.zipCode`,
      digits: 5,
      aliases: [`${prefix} Zip Code`],
    }),
  ];
};

const DEFINITIONS = {
  PRODUCT: {
    title: 'PRODUK & JASA',
    label: 'Produk & Jasa',
    sheet: 'Template Produk',
    legacySheets: ['Product Template'],
    filename: 'template-impor-produk-jasa.xlsx',
    examples: [
      [
        'Lampu LED 12 W | Barang',
        'Dijual Ya | 45000 | pcs, Dibeli Ya | 30000 | pcs, Lacak Stok Ya',
        'Barang dijual, dibeli, dan distok',
      ],
      ['Jasa cat dinding | Jasa', 'Dijual Ya | 150000 | m2; pembelian dan persediaan kosong', 'Jasa yang hanya dijual'],
    ],
    columns: [
      text('name', 'Nama Produk', 'INFORMASI PRODUK', { required: true, maxLength: 255, aliases: ['Product Name'] }),
      text('sku', 'SKU', 'INFORMASI PRODUK', { maxLength: 100 }),
      {
        ...reference(
          'productCategory',
          'Kategori',
          'INFORMASI PRODUK',
          'productCategory',
          'categories',
          'Referensi Kategori',
          'Nama Kategori',
          [{ label: 'Deskripsi', key: 'description' }]
        ),
        required: true,
        aliases: ['Product Category'],
      },
      text('productType', 'Jenis', 'INFORMASI PRODUK', {
        required: true,
        type: 'productType',
        hint: 'Barang/Jasa',
        options: ['Barang', 'Jasa'],
        aliases: ['Product Type'],
      }),
      text('description', 'Deskripsi', 'INFORMASI PRODUK', { maxLength: 500, aliases: ['Description'] }),
      text('external_code', 'Kode Eksternal', 'INFORMASI PRODUK', { maxLength: 100, aliases: ['External Code'] }),
      // Nama tag, dipisah koma. Tag yang belum ada dibuat saat commit, sama seperti form produk (PRO-208).
      {
        ...reference('tags', 'Tag', 'INFORMASI PRODUK', 'tags', 'tags', 'Referensi Tag', 'Nama Tag'),
        type: 'tagNames',
        multi: true,
        aliases: ['Tags'],
      },
      { ...flag('isSold', 'Dijual', 'PENJUALAN', 'sellingInfo.isSold'), aliases: ['Is Sold'] },
      { ...price('salesPrice', 'Harga Jual', 'PENJUALAN', 'sellingInfo.unitPrice'), aliases: ['Sales Price'] },
      unit('salesUnit', 'Satuan Jual', 'PENJUALAN', 'sellingInfo.unit'),
      { ...tax('salesTax', 'Pajak Penjualan', 'PENJUALAN', 'sellingInfo.salesTax'), aliases: ['Sales Tax'] },
      {
        ...account('salesAccount', 'Akun Penjualan', 'PENJUALAN', 'sellingInfo.salesAccount', 'sales'),
        aliases: ['Sales Account'],
      },
      {
        ...account('accountReceivable', 'Akun Piutang', 'PENJUALAN', 'sellingInfo.accountReceivable', 'receivable'),
        aliases: ['Account Receivable'],
      },
      { ...flag('isPurchased', 'Dibeli', 'PEMBELIAN', 'buyingInfo.isPurchased'), aliases: ['Is Purchased'] },
      { ...price('purchasePrice', 'Harga Beli', 'PEMBELIAN', 'buyingInfo.unitPrice'), aliases: ['Purchase Price'] },
      unit('purchaseUnit', 'Satuan Beli', 'PEMBELIAN', 'buyingInfo.unit'),
      { ...tax('purchaseTax', 'Pajak Pembelian', 'PEMBELIAN', 'buyingInfo.purchaseTax'), aliases: ['Purchase Tax'] },
      {
        ...account('purchaseAccount', 'Akun Pembelian', 'PEMBELIAN', 'buyingInfo.purchaseAccount', 'purchase'),
        aliases: ['Purchase Account'],
      },
      {
        ...flag('isTracked', 'Lacak Stok', 'PERSEDIAAN', 'inventoryInfo.isTracked'),
        aliases: ['Track Inventory'],
        defaultValue: undefined,
      },
      { ...unit('unit', 'Satuan Dasar', 'PERSEDIAAN', 'unit'), aliases: ['Unit'] },
      {
        ...account('inventoryAccount', 'Akun Persediaan', 'PERSEDIAAN', 'inventoryInfo.inventoryAccount', 'inventory'),
        aliases: ['Inventory Account'],
      },
    ],
    legacyColumns: [
      account('accountPayable', 'Account Payable', 'PEMBELIAN', 'buyingInfo.accountPayable', 'payable'),
      text('minStock', 'Minimum Stock', 'PERSEDIAAN', { path: 'inventoryInfo.minStock', type: 'number', defaultValue: 0 }),
    ],
  },
  PRODUCT_CATEGORY: {
    title: 'KATEGORI PRODUK',
    label: 'Kategori Produk',
    sheet: 'Template Kategori',
    legacySheets: ['Product Category Template'],
    filename: 'template-impor-kategori-produk.xlsx',
    examples: [
      ['Material Teknik', 'Material plumbing, elektrikal, dan sipil', 'Kategori baru'],
      ['Home Service', 'Pekerjaan perbaikan di dalam unit', 'Kategori baru'],
    ],
    columns: [
      text('name', 'Nama Kategori', 'KATEGORI PRODUK', { required: true, maxLength: 100, aliases: ['Category Name'] }),
      text('description', 'Deskripsi', 'KETERANGAN', { maxLength: 255, aliases: ['Description', 'Keterangan'] }),
    ],
    legacyColumns: [flag('isActive', 'Is Active', 'KETERANGAN', 'isActive', true)],
  },
  UNIT: {
    title: 'SATUAN',
    label: 'Satuan',
    sheet: 'Template Satuan',
    legacySheets: ['Unit Template'],
    filename: 'template-impor-satuan.xlsx',
    examples: [
      ['roll', 'Satu gulungan', 'Satuan baru'],
      ['m2', 'Meter persegi', 'Satuan baru'],
    ],
    columns: [
      text('name', 'Nama Satuan', 'SATUAN', { required: true, maxLength: 100, aliases: ['Unit Name'] }),
      text('description', 'Deskripsi', 'KETERANGAN', { maxLength: 255, aliases: ['Description', 'Keterangan'] }),
    ],
  },
  WAREHOUSE: {
    title: 'GUDANG',
    label: 'Gudang',
    sheet: 'Template Gudang',
    filename: 'template-impor-gudang.xlsx',
    examples: [
      ['GDG-010 | Gudang Lt. 4', 'Jl. Jenderal Sudirman, Lantai 4 | Jakarta | 12190', 'Kode ditentukan sendiri'],
      ['(kode kosong) | Gudang Proyek', 'Jl. Raya Narogong No. 20 | Bekasi | 17116', 'Kode dibuat otomatis'],
    ],
    columns: [
      text('code', 'Kode Gudang', 'IDENTITAS', { maxLength: 20, aliases: ['Warehouse Code'] }),
      text('name', 'Nama Gudang', 'IDENTITAS', { required: true, maxLength: 100, aliases: ['Warehouse Name'] }),
      text('address', 'Alamat', 'LOKASI', { maxLength: 300 }),
      text('city', 'Kota', 'LOKASI', { maxLength: 100 }),
      text('postalCode', 'Kode Pos', 'LOKASI', { maxLength: 10 }),
      reference('picUserId', 'Penanggung Jawab', 'KONTAK', 'picUserId', 'users', 'Referensi Pengguna', 'Nama Pengguna', [
        { label: 'Email', key: 'email' },
      ]),
      text('phone', 'Telepon', 'KONTAK', { maxLength: 30 }),
      text('notes', 'Catatan', 'CATATAN & GUDANG UTAMA', { maxLength: 500 }),
      flag('isDefault', 'Gudang Utama', 'CATATAN & GUDANG UTAMA'),
    ],
  },
  CONTACT: {
    title: 'KONTAK',
    label: 'Kontak',
    sheet: 'Template Kontak',
    legacySheets: ['Contacts Template'],
    filename: 'template-impor-kontak.xlsx',
    examples: [
      ['CV Mitra Teknik | Pemasok / Vendor', 'admin@contoh.co.id | BCA 001234567890 | Termin 15', 'Pemasok dengan rekening'],
      ['AAG1201 | Unit', 'penghuni@contoh.co.id | Kota Semarang', 'Unit penghuni'],
    ],
    columns: [
      text('displayName', 'Nama Tampilan', 'INFORMASI UTAMA', { required: true, aliases: ['Display Name'] }),
      {
        ...reference(
          'contactType',
          'Tipe Kontak',
          'INFORMASI UTAMA',
          'contactType',
          'contactTypes',
          'Referensi Tipe',
          'Tipe Kontak',
          [{ label: 'Keterangan', key: 'description' }]
        ),
        required: true,
        multi: true,
        aliases: ['Contact Type'],
      },
      text('email', 'Email Utama', 'INFORMASI UTAMA', {
        path: 'emails',
        type: 'email',
        required: true,
        aliases: ['Emails'],
      }),
      text('companyName', 'Nama Perusahaan', 'INFORMASI UTAMA', { aliases: ['Company Name'] }),
      {
        ...reference('contactGroups', 'Grup Kontak', 'INFORMASI UTAMA', 'contactGroups', 'contactGroups', 'Referensi Grup'),
        multi: true,
        aliases: ['Contact Groups'],
      },
      text('mobile', 'No. Handphone', 'INFORMASI UTAMA', { path: 'phones.mobile', digits: 15, aliases: ['Mobile Phone'] }),
      text('telephone', 'No. Telepon Kantor', 'INFORMASI UTAMA', {
        path: 'phones.telephone',
        digits: 15,
        aliases: ['Telephone'],
      }),
      text('identityType', 'Jenis Identitas', 'INFORMASI UTAMA', {
        path: 'identity.type',
        options: ['KTP', 'SIM', 'Paspor'],
        defaultValue: 'KTP',
        aliases: ['Identity Type'],
      }),
      text('identityNumber', 'Nomor Identitas', 'INFORMASI UTAMA', {
        path: 'identity.number',
        digits: 16,
        aliases: ['Identity Number'],
      }),
      text('npwp', 'NPWP', 'INFORMASI UTAMA', { digits: 16, digitsMessage: NPWP_ERROR }),
      text('otherInfo', 'Catatan', 'INFORMASI UTAMA'),
      text('prefix', 'Sapaan', 'KONTAK PERSON / PIC', {
        path: 'fullName.prefix',
        options: ['Bapak', 'Ibu', 'Saudara', 'Saudari'],
        aliases: ['Prefix'],
      }),
      text('firstName', 'Nama Depan', 'KONTAK PERSON / PIC', { path: 'fullName.firstName', aliases: ['First Name'] }),
      text('middleName', 'Nama Tengah', 'KONTAK PERSON / PIC', { path: 'fullName.middleName', aliases: ['Middle Name'] }),
      text('lastName', 'Nama Belakang', 'KONTAK PERSON / PIC', { path: 'fullName.lastName', aliases: ['Last Name'] }),
      ...address('billing', 'Penagihan', 'ALAMAT PENAGIHAN'),
      ...address('shipping', 'Pengiriman', 'ALAMAT PENGIRIMAN'),
      {
        ...reference('bankName', 'Nama Bank', 'REKENING BANK', 'bankAccounts.0.bankName', 'banks', 'Referensi Bank'),
        aliases: ['Bank Name'],
      },
      text('bankNumber', 'Nomor Rekening', 'REKENING BANK', {
        path: 'bankAccounts.0.accountNumber',
        digits: Infinity,
        aliases: ['Bank Account Number'],
      }),
      text('bankHolder', 'Atas Nama', 'REKENING BANK', {
        path: 'bankAccounts.0.accountHolder',
        aliases: ['Bank Account Holder'],
      }),
      text('bankBranch', 'Kantor Cabang', 'REKENING BANK', { path: 'bankAccounts.0.branch', aliases: ['Bank Branch'] }),
      {
        ...account('arAccount', 'Akun Piutang', 'PEMETAAN AKUN & TERMIN', 'mappingAccount.arAccount', 'receivable'),
        aliases: ['AR Account Code'],
      },
      {
        ...account('apAccount', 'Akun Hutang', 'PEMETAAN AKUN & TERMIN', 'mappingAccount.apAccount', 'payable'),
        aliases: ['AP Account Code'],
      },
      text('termDays', 'Termin', 'PEMETAAN AKUN & TERMIN', {
        path: 'mappingAccount.defaultPaymentTerm',
        type: 'number',
        integer: true,
        max: 365,
        defaultValue: 30,
        hint: 'hari',
        aliases: ['Default Payment Term'],
      }),
    ],
    legacyColumns: [
      text('fax', 'Faks', 'INFORMASI UTAMA', { path: 'phones.fax', aliases: ['Fax'] }),
      {
        ...flag(
          'shippingSameAsBilling',
          'Pengiriman Sama Dengan Penagihan',
          'ALAMAT PENGIRIMAN',
          'addresses.shipping.isSameAsBilling'
        ),
        aliases: ['Shipping Same As Billing'],
      },
      text('external_id', 'Kode Eksternal', 'INFORMASI UTAMA'),
      text('importError', 'Pembatasan Impor', 'INFORMASI IMPOR', {
        ignorePayload: true,
        rule: 'Jika terisi, baris ditolak agar data yang belum didukung template tidak hilang. Gunakan form kontak.',
      }),
    ],
  },
};

const contactTypes = [
  { value: 'Pelanggan', id: 'Pelanggan', description: 'Pelanggan yang membeli produk atau jasa.' },
  {
    value: 'Pemasok / Vendor',
    id: 'Supplier',
    aliases: ['Supplier', 'Pemasok', 'Vendor'],
    description: 'Pemasok barang atau jasa.',
  },
  { value: 'Karyawan', id: 'Karyawan', description: 'Karyawan perusahaan.' },
  { value: 'Unit', id: 'Unit', description: 'Unit penghuni.' },
  { value: 'Lainnya', id: 'Lainnya', description: 'Kontak lainnya.' },
];
const cities = Object.entries(REGIONS).flatMap(([province, names]) =>
  names.map((name) => ({ value: name, id: name, province }))
);

/** Options always come from current site references supplied by the caller; codes and old labels remain readable. */
const referenceOptions = (column, context) => {
  if (column.source === 'contactTypes') return contactTypes;
  if (column.source === 'provinces') return Object.keys(REGIONS).map((name) => ({ value: name, id: name }));
  if (column.source === 'cities') return cities;
  if (column.source === 'banks')
    return BANK_NAMES.map((name) => ({ value: name, id: name, aliases: [name.match(/\(([^)]+)\)/)?.[1]].filter(Boolean) }));
  if (column.source === 'users')
    return (context.users || []).map((user) => ({
      ...user,
      value: `${user.name}${user.email ? ` · ${user.email}` : ''}`,
      id: String(user._id),
      aliases: [user.name, user.email].filter(Boolean),
    }));
  if (
    ['categories', 'units', 'taxes', 'tags', 'contactGroups', 'openingWarehouses', 'openingProducts'].includes(column.source)
  )
    return (context[column.source] || [])
      .filter((item) => !item.deleted && item.isActive !== false)
      .map((item) => ({ ...item, value: item.name, id: String(item._id) }));
  const categories = column.source === 'payable' ? ['AP'] : PRODUCT_ACCOUNT_RULES[column.source]?.categories;
  return (context.accounts || [])
    .filter(
      (item) => !item.deleted && !item.isArchived && !isHeadAccount(item) && categories?.includes(item.category?.categoryID)
    )
    .map((item) => ({ value: `${item.accountNumber} · ${item.name}`, id: String(item._id), aliases: [item.accountNumber] }));
};
const widths = {
  PRODUCT: [34, 22, 24, 18, 36, 18, 30, 18, 18, 16, 18, 40, 40, 20, 18, 16, 18, 40, 19, 16, 40],
  PRODUCT_CATEGORY: [40, 60],
  UNIT: [40, 60],
  WAREHOUSE: [20, 34, 46, 20, 14, 28, 20, 40, 20],
  CONTACT: [
    34, 28, 30, 34, 24, 20, 20, 18, 22, 22, 36, 18, 20, 20, 20, 44, 22, 26, 16, 44, 22, 26, 16, 28, 24, 28, 24, 38, 38, 16,
  ],
};
Object.entries(DEFINITIONS).forEach(([kind, definition]) =>
  definition.columns.forEach((column, index) => {
    Object.assign(column, { width: widths[kind][index] });
  })
);
const columnsOf = (definition) => [...definition.columns, ...(definition.legacyColumns || [])];
module.exports = { DEFINITIONS, MAX_IMPORT_ROWS, HEADER_ROW, referenceOptions, columnsOf, REGIONS };
