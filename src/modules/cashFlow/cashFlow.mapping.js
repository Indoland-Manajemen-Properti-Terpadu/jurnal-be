const { accountFlags } = require('../account/account.hierarchy');
const { INCOME_TAX_ACCOUNT_NUMBERS } = require('../profitLoss/profitLoss.calc');

const CASH_ROLES = ['cash'];
const ACCOUNT_ROLES = [...CASH_ROLES, 'transit', 'clearing', 'regular'];
const INDIRECT_TYPES = [
  'auto',
  'depreciation',
  'amortization',
  'incomeTaxExpense',
  'incomeTaxPayable',
  'nonCash',
  'exchange',
];

// Stable keys are shared by mapping, statement, drill-down and every export.
const GROUPS = [
  [
    'operating',
    'customerReceipts',
    'Penerimaan dari pelanggan',
    [
      'ipl',
      'water',
      'electricity',
      'iplResidential',
      'iplCommercial',
      'electricityResidential',
      'electricityCommercial',
      'waterResidential',
      'waterCommercial',
      'fines',
      'settlement',
      'fitOut',
      'workOrder',
      'powerUpgrade',
      'parking',
      'activation',
      'accessCard',
    ],
  ],
  ['operating', 'sinkingFund', 'Penerimaan DC / sinking fund'],
  ['operating', 'depositReceipts', 'Penerimaan deposit dan dana tenant', ['overpayment', 'fitOutDeposits']],
  [
    'operating',
    'otherReceipts',
    'Penerimaan operasi lainnya',
    ['interestReceived', 'insurance', 'promotion', 'internet', 'delivery', 'rent', 'supplierRefunds'],
  ],
  [
    'operating',
    'supplierPayments',
    'Pembayaran kepada pemasok',
    [
      'electricityPayments',
      'waterPayments',
      'lift',
      'cleaningVendor',
      'tv',
      'managementVendor',
      'parkingVendor',
      'pump',
      'phone',
    ],
  ],
  ['operating', 'employeePayments', 'Pembayaran kepada karyawan', ['salary', 'overtime', 'benefits', 'bonus', 'training']],
  [
    'operating',
    'operatingPayments',
    'Pembayaran beban operasional',
    [
      'bankFees',
      'otherPayments',
      'maintenance',
      'office',
      'donation',
      'engineering',
      'cleaning',
      'security',
      'hygiene',
      'consulting',
      'events',
      'management',
      'parkingCosts',
      'buildingInsurance',
      'lease',
      'coordination',
    ],
  ],
  ['operating', 'taxPayments', 'Pembayaran pajak', ['incomeTaxPaid', 'otherTaxPaid', 'vat', 'propertyTax']],
  ['operating', 'interestPaid', 'Pembayaran bunga'],
  ['operating', 'depositRefunds', 'Pengembalian deposit'],
  ['operating', 'customerRefunds', 'Pengembalian kepada pelanggan'],
  ['operating', 'reviewReceipts', 'Penerimaan perlu ditinjau'],
  ['operating', 'reviewPayments', 'Pembayaran perlu ditinjau'],
  [
    'investing',
    'fixedAssetPayments',
    'Perolehan aset tetap',
    [
      'building',
      'vehicle',
      'machine',
      'equipment',
      'engineeringEquipment',
      'safetyEquipment',
      'garden',
      'media',
      'software',
    ],
  ],
  ['investing', 'otherAssetPayments', 'Perolehan aset lainnya'],
  ['investing', 'assetDisposal', 'Penjualan aset tetap'],
  ['investing', 'otherInvestmentReceipts', 'Penerimaan investasi lainnya'],
  ['financing', 'loanReceipts', 'Penerimaan pinjaman'],
  ['financing', 'capitalReceipts', 'Setoran modal'],
  ['financing', 'acquisitionReceipts', 'Penerimaan pembiayaan akuisisi'],
  ['financing', 'loanRepayments', 'Pembayaran pokok pinjaman'],
  ['financing', 'capitalRepayments', 'Distribusi kepada pemilik'],
  ['financing', 'acquisitionPayments', 'Pembayaran pembiayaan akuisisi'],
].map(([section, key, label, items = []]) => ({ section, key, label, items: [key, ...items] }));

const DEFINITIONS = [
  ['operating', 'ipl', 'Penerimaan IPL', 'in', ['1-10101']],
  ['operating', 'water', 'Penerimaan air', 'in', ['1-10103']],
  ['operating', 'electricity', 'Penerimaan listrik', 'in', ['1-10104']],
  ['operating', 'fines', 'Penerimaan denda', 'in', ['7-10002', '1-10105']],
  ['operating', 'settlement', 'Pencairan Midtrans', 'in', ['1-10005']],
  ['operating', 'supplierRefunds', 'Pengembalian dari pemasok', 'in', ['5-10004']],
  ['operating', 'fitOutDeposits', 'Penerimaan deposit fit out', 'in', ['2-30001']],
  ['operating', 'customerRefunds', 'Pengembalian kepada pelanggan', 'out', ['4-30001']],
  ['operating', 'reviewReceipts', 'Penerimaan perlu ditinjau', 'in'],
  ['operating', 'reviewPayments', 'Pembayaran perlu ditinjau', 'out'],
  ['operating', 'salary', 'Pembayaran gaji', 'out', ['6-10001', '2-40003']],
  ['operating', 'overtime', 'Pembayaran lembur', 'out', ['6-10002']],
  ['operating', 'benefits', 'Pembayaran tunjangan', 'out', ['6-10003', '6-10004', '6-10005', '6-10006']],
  ['operating', 'bonus', 'Pembayaran THR dan bonus', 'out', ['6-10007']],
  ['operating', 'training', 'Pelatihan karyawan', 'out', ['6-10008']],
  [
    'operating',
    'maintenance',
    'Perbaikan dan pemeliharaan',
    'out',
    Array.from({ length: 13 }, (_, i) => String(`6-${30000 + i}`)),
  ],
  ['operating', 'donation', 'Donasi dan sumbangan', 'out', ['6-20000']],
  [
    'operating',
    'office',
    'Operasional kantor dan ATK',
    'out',
    ['6-20001', '6-20002', '6-20003', '6-20004', '6-20005', '6-20006', '6-60003'],
  ],
  ['operating', 'engineering', 'Engineering', 'out', ['6-40000']],
  ['operating', 'cleaning', 'Kebersihan', 'out', ['6-40001']],
  ['operating', 'security', 'Keamanan', 'out', ['6-40002']],
  ['operating', 'hygiene', 'Sanitasi dan sampah', 'out', ['6-40003', '6-40004', '6-40005']],
  ['operating', 'consulting', 'Konsultan dan perizinan', 'out', ['6-40006']],
  ['operating', 'events', 'Acara dan komunikasi', 'out', ['6-40007', '6-40008']],
  ['operating', 'management', 'Jasa pengelolaan gedung', 'out', ['6-40009']],
  ['operating', 'parkingCosts', 'Operasional parkir dan P3SRS', 'out', ['6-40010', '6-40011']],
  ['operating', 'buildingInsurance', 'Asuransi gedung', 'out', ['6-40012', '6-40013']],
  ['operating', 'lease', 'Sewa peralatan dan perangkat lunak', 'out', ['6-60000', '6-60001']],
  ['operating', 'coordination', 'Koordinasi lingkungan', 'out', ['6-60002']],
  ['operating', 'vat', 'Pembayaran PPN', 'out', ['2-50006']],
  ['operating', 'propertyTax', 'Pembayaran PBB dan pajak reklame', 'out', ['2-50005', '2-50007']],
  ...[
    ['lift', 'lift', 1],
    ['cleaningVendor', 'kebersihan', 2],
    ['tv', 'TV kabel', 3],
    ['managementVendor', 'manajemen', 4],
    ['parkingVendor', 'parkir', 5],
    ['pump', 'pompa', 8],
    ['phone', 'HP', 9],
  ].map(([key, label, n]) => ['operating', key, `Pembayaran vendor ${label}`, 'out', [`2-1000${n}`]]),
  ...[
    ['building', 'perbaikan gedung'],
    ['vehicle', 'kendaraan'],
    ['machine', 'mesin'],
    ['equipment', 'peralatan kantor'],
    ['engineeringEquipment', 'peralatan engineering'],
    ['safetyEquipment', 'peralatan keselamatan'],
    ['garden', 'peralatan taman'],
    ['media', 'media promosi'],
    ['software', 'perangkat lunak'],
  ].map(([key, label, i]) => ['investing', key, `Perolehan ${label}`, 'out', [`1-2000${i + 1}`]]),
  ['financing', 'acquisitionReceipts', 'Penerimaan pembiayaan akuisisi', 'in', ['2-60002']],
  ['financing', 'acquisitionPayments', 'Pembayaran pembiayaan akuisisi', 'out', ['2-60002']],
  ['operating', 'customerReceipts', 'Penerimaan Pelanggan', 'in'],
  ['operating', 'iplResidential', 'Penerimaan IPL Hunian', 'in', ['4-10001']],
  ['operating', 'iplCommercial', 'Penerimaan IPL Komersial', 'in', ['4-10004']],
  ['operating', 'electricityResidential', 'Penerimaan Listrik Hunian', 'in', ['4-10002']],
  ['operating', 'electricityCommercial', 'Penerimaan Listrik Komersial', 'in', ['4-10005']],
  ['operating', 'waterResidential', 'Penerimaan Air Hunian', 'in', ['4-10003']],
  ['operating', 'waterCommercial', 'Penerimaan Air Komersial', 'in', ['4-10006']],
  ['operating', 'sinkingFund', 'Penerimaan DC / Sinking Fund', 'in', ['2-20000', '1-10102']],
  ['operating', 'fitOut', 'Penerimaan Fit Out', 'in', ['4-20001']],
  ['operating', 'insurance', 'Penerimaan Asuransi', 'in', ['4-20002']],
  ['operating', 'promotion', 'Penerimaan Media Promosi', 'in', ['4-20003']],
  ['operating', 'powerUpgrade', 'Penerimaan Tambah Daya', 'in', ['4-20004']],
  ['operating', 'workOrder', 'Penerimaan Work Order', 'in', ['4-20005']],
  ['operating', 'accessCard', 'Penerimaan Access Card', 'in', ['4-20006']],
  ['operating', 'parking', 'Penerimaan Parkir dan Kartu Parkir', 'in', ['4-20007', '4-20009']],
  ['operating', 'activation', 'Penerimaan Aktivasi', 'in', ['4-20008']],
  ['operating', 'internet', 'Penerimaan Kerja Sama Internet', 'in', ['4-20010']],
  ['operating', 'delivery', 'Penerimaan Kerja Sama Pengiriman', 'in', ['4-20011']],
  ['operating', 'rent', 'Penerimaan Sewa', 'in', ['4-20013', '2-20001']],
  ['operating', 'interestReceived', 'Penerimaan Jasa Giro / Bunga', 'in', ['7-10001']],
  ['operating', 'depositReceipts', 'Penerimaan Deposit Tenant', 'in', ['2-30002', '2-30003', '2-30004', '2-30008']],
  [
    'operating',
    'overpayment',
    'Penerimaan Lebih Bayar / Dana Belum Teridentifikasi',
    'in',
    ['2-30005', '2-30006', '2-30007'],
  ],
  ['operating', 'otherReceipts', 'Penerimaan Operasi Lainnya', 'in'],
  ['operating', 'supplierPayments', 'Pembayaran Pemasok', 'out'],
  ['operating', 'electricityPayments', 'Pembayaran Listrik', 'out', ['5-10001', '2-40001']],
  ['operating', 'waterPayments', 'Pembayaran Air', 'out', ['5-10002', '2-40002']],
  ['operating', 'employeePayments', 'Pembayaran Karyawan', 'out'],
  ['operating', 'operatingPayments', 'Pembayaran Beban Operasional', 'out'],
  ['operating', 'bankFees', 'Pembayaran Biaya Administrasi Bank / Midtrans', 'out', ['8-10002']],
  ['operating', 'interestPaid', 'Pembayaran Bunga', 'out', ['8-10001']],
  ['operating', 'incomeTaxPaid', 'Pembayaran Pajak Penghasilan', 'out', ['2-50001', '2-50002', '2-50003', '2-50004']],
  ['operating', 'otherTaxPaid', 'Pembayaran Pajak Lainnya', 'out', ['6-60005']],
  [
    'operating',
    'depositRefunds',
    'Pengembalian Deposit Tenant',
    'out',
    ['2-30001', '2-30002', '2-30003', '2-30004', '2-30005', '2-30008', '6-60004'],
  ],
  ['operating', 'otherPayments', 'Pembayaran Operasi Lainnya', 'out'],
  ['investing', 'assetDisposal', 'Hasil Pelepasan Aset Tetap', 'in'],
  ['investing', 'otherInvestmentReceipts', 'Penerimaan Investasi Lainnya', 'in'],
  ['investing', 'fixedAssetPayments', 'Pembayaran Perolehan Aset Tetap', 'out'],
  ['investing', 'otherAssetPayments', 'Pembayaran Perolehan Aset Lainnya', 'out'],
  ['financing', 'loanReceipts', 'Penerimaan Pinjaman', 'in'],
  ['financing', 'capitalReceipts', 'Setoran Modal', 'in'],
  ['financing', 'loanRepayments', 'Pembayaran Pokok Pinjaman', 'out'],
  ['financing', 'capitalRepayments', 'Distribusi / Pengembalian Modal', 'out'],
];
const LINES = DEFINITIONS.map(([section, key, label, direction, accountNumbers = []]) => ({
  section,
  key,
  label,
  direction,
  accountNumbers,
  group: GROUPS.find((group) => group.items.includes(key)).key,
}));
const categoryOf = (account) =>
  String(account.category?.categoryID || '')
    .trim()
    .toUpperCase();
const idOf = (value) => (value ? String(value._id || value.id || value) : null);

/** Default classifications are explicit and may be overridden per site, separately for receipts and payments. */
const defaultMapping = (account, taxNumbers = INCOME_TAX_ACCOUNT_NUMBERS) => {
  // The bundled COA and older sites assign the 2-1/2/3/4xxxx series differently.
  let number = String(account.accountNumber || '');
  const category = categoryOf(account);
  if (category === 'AP' && number.startsWith('2-20')) number = number.replace('2-20', '2-10');
  if (category === 'KLL' && number.startsWith('2-100')) number = number.replace('2-100', '2-400');
  else if (/deposit|lebih bayar|unidentified|ditangguhkan/i.test(account.name) && number.startsWith('2-400'))
    number = number.replace('2-400', '2-300');
  else if (/sewa|sinking/i.test(account.name) && number.startsWith('2-300')) number = number.replace('2-300', '2-200');
  if (number === '8-10001' && /persediaan/i.test(account.name)) number = '';
  let role = category === 'KB' ? 'cash' : 'regular';
  if (number === '1-10005') role = 'clearing'; // Midtrans: recognize when bank receives settlement.
  if (number === '1-10099') role = 'transit'; // Separate internal transfers from external flows.
  const fallback = {
    AR: ['customerReceipts', 'customerRefunds'],
    AP: ['supplierRefunds', 'supplierPayments'],
    AT: ['assetDisposal', 'fixedAssetPayments'],
    ALN: ['otherInvestmentReceipts', 'otherAssetPayments'],
    KJP: ['loanReceipts', 'loanRepayments'],
    EKU: ['capitalReceipts', 'capitalRepayments'],
    PDP: ['customerReceipts', 'operatingPayments'],
    BOP: ['otherReceipts', 'operatingPayments'],
    HPP: ['otherReceipts', 'supplierPayments'],
  }[category] || ['otherReceipts', 'otherPayments'];
  const key = (direction, index) =>
    LINES.find((line) => line.direction === direction && line.accountNumbers.includes(number))?.key || fallback[index];
  let indirect = 'auto';
  if (number.startsWith('6-5000')) indirect = number === '6-50006' ? 'amortization' : 'depreciation';
  if (taxNumbers.includes(number)) indirect = 'incomeTaxExpense';
  return {
    account: idOf(account),
    role,
    inflow: key('in', 0),
    outflow: key('out', 1),
    indirect,
  };
};

/** Resolve saved overrides without changing defaults or materializing settings during a read. */
const resolveMappings = (accounts, overrides = [], taxNumbers) => {
  const saved = new Map(overrides.map((entry) => [idOf(entry.account), entry]));
  return new Map(
    accounts.map((account) => [
      idOf(account),
      {
        ...defaultMapping(account, taxNumbers),
        ...Object.fromEntries(Object.entries(saved.get(idOf(account)) || {}).filter(([, value]) => !!value)),
        account: idOf(account),
      },
    ])
  );
};

const mappingAccount = (account, mapping) => ({
  id: idOf(account),
  accountNumber: account.accountNumber,
  name: account.name,
  isArchived: !!account.isArchived,
  category: account.category,
  ...accountFlags(account),
  ...mapping,
});

module.exports = {
  CASH_ROLES,
  ACCOUNT_ROLES,
  INDIRECT_TYPES,
  LINES,
  GROUPS,
  categoryOf,
  idOf,
  defaultMapping,
  resolveMappings,
  mappingAccount,
};
