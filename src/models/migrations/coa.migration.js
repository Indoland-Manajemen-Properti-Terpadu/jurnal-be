/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const config = require('../../config/config');
const { CategoryAccount } = require('../../modules/categoryAccount/categoryAccount.model');
const { Account } = require('../../modules/account/account.model');

// =============================================================================
// Category Account data berdasarkan NamaKategori di COA.csv
// =============================================================================
const dataCategoryAccount = [
  { categoryID: 'KB', name: 'Kas & Bank', isDebit: true },
  { categoryID: 'AP', name: 'Akun Piutang', isDebit: true },
  { categoryID: 'PSD', name: 'Persediaan', isDebit: true },
  { categoryID: 'ALL', name: 'Aktiva Lancar Lainnya', isDebit: true },
  { categoryID: 'AT', name: 'Aktiva Tetap', isDebit: true },
  { categoryID: 'DA', name: 'Depresiasi & Amortisasi', isDebit: false },
  { categoryID: 'ALN', name: 'Aktiva Lainnya', isDebit: true },
  { categoryID: 'AH', name: 'Akun Hutang', isDebit: false },
  { categoryID: 'KLL', name: 'Kewajiban Lancar Lainnya', isDebit: false },
  { categoryID: 'KJP', name: 'Kewajiban Jangka Panjang', isDebit: false },
  { categoryID: 'EKU', name: 'Ekuitas', isDebit: false },
  { categoryID: 'PEN', name: 'Pendapatan', isDebit: false },
  { categoryID: 'HPP', name: 'Harga Pokok Penjualan', isDebit: true },
  { categoryID: 'BEB', name: 'Beban', isDebit: true },
  { categoryID: 'PLN', name: 'Pendapatan Lainnya', isDebit: false },
  { categoryID: 'BLN', name: 'Beban Lainnya', isDebit: true },
];

// Mapping NamaKategori (dari CSV) -> categoryID
const categoryMap = {
  'Kas & Bank': 'KB',
  'Akun Piutang': 'AP',
  'Persediaan': 'PSD',
  'Aktiva Lancar Lainnya': 'ALL',
  'Aktiva Tetap': 'AT',
  'Depresiasi & Amortisasi': 'DA',
  'Aktiva Lainnya': 'ALN',
  'Akun Hutang': 'AH',
  'Kewajiban Lancar Lainnya': 'KLL',
  'Kewajiban Jangka Panjang': 'KJP',
  'Ekuitas': 'EKU',
  'Pendapatan': 'PEN',
  'Harga Pokok Penjualan': 'HPP',
  'Beban': 'BEB',
  'Pendapatan Lainnya': 'PLN',
  'Beban Lainnya': 'BLN',
};

// =============================================================================
// Account data berdasarkan COA.csv
// =============================================================================
const dataAccount = [
  // ---- Kas & Bank ----
  { accountNumber: '1-10000', name: 'Kas dan Setara Kas', Desc: 'Kas dan Setara Kas', categoryID: 'KB', level: 'master', isBankAndCash: true },
  { accountNumber: '1-10001', name: 'Kas Kecil Badan Pengelola', Desc: 'Kas dan Setara Kas', categoryID: 'KB', level: 'sub', parentAccountNumber: '1-10000', isBankAndCash: true },
  { accountNumber: '1-10002', name: 'Kas Kecil Kasir', Desc: 'Kas dan Setara Kas', categoryID: 'KB', level: 'sub', parentAccountNumber: '1-10000', isBankAndCash: true },
  { accountNumber: '1-10003', name: 'Bank Mandiri A/C …....', Desc: 'Kas dan Setara Kas', categoryID: 'KB', level: 'sub', parentAccountNumber: '1-10000', isBankAndCash: true },
  { accountNumber: '1-10004', name: 'BCA A/C ….....', Desc: 'Kas dan Setara Kas', categoryID: 'KB', level: 'sub', parentAccountNumber: '1-10000', isBankAndCash: true },
  { accountNumber: '1-10005', name: 'Midtrans …..', Desc: 'Kas dan Setara Kas', categoryID: 'KB', level: 'sub', parentAccountNumber: '1-10000', isBankAndCash: true },
  { accountNumber: '1-10099', name: 'Ayat Silang Bank', Desc: 'Kas dan Setara Kas', categoryID: 'KB', level: 'sub', parentAccountNumber: '1-10000', isBankAndCash: true },

  // ---- Akun Piutang ----
  { accountNumber: '1-10100', name: 'Accounts Receivable (A/R)', Desc: 'Piutang', categoryID: 'AP', level: 'master', isBankAndCash: false },
  { accountNumber: '1-10101', name: 'Piutang IPL (Service Charge)', Desc: 'Piutang', categoryID: 'AP', level: 'sub', parentAccountNumber: '1-10100', isBankAndCash: false },
  { accountNumber: '1-10102', name: 'Piutang DC (sinking Fund)', Desc: 'Piutang', categoryID: 'AP', level: 'sub', parentAccountNumber: '1-10100', isBankAndCash: false },
  { accountNumber: '1-10103', name: 'Piutang Air', Desc: 'Piutang', categoryID: 'AP', level: 'sub', parentAccountNumber: '1-10100', isBankAndCash: false },
  { accountNumber: '1-10104', name: 'Piutang Listrik', Desc: 'Piutang', categoryID: 'AP', level: 'sub', parentAccountNumber: '1-10100', isBankAndCash: false },
  { accountNumber: '1-10105', name: 'Piutang Denda', Desc: 'Piutang', categoryID: 'AP', level: 'sub', parentAccountNumber: '1-10100', isBankAndCash: false },
  { accountNumber: '1-10106', name: 'Piutang Parkir', Desc: 'Piutang', categoryID: 'AP', level: 'sub', parentAccountNumber: '1-10100', isBankAndCash: false },
  { accountNumber: '1-10107', name: 'Piutang Acces Card', Desc: 'Piutang', categoryID: 'AP', level: 'sub', parentAccountNumber: '1-10100', isBankAndCash: false },
  { accountNumber: '1-10108', name: 'Piutang Lainnya', Desc: 'Piutang', categoryID: 'AP', level: 'sub', parentAccountNumber: '1-10100', isBankAndCash: false },
  { accountNumber: '1-10109', name: 'Piutang Periode Sebelumnya', Desc: 'Piutang', categoryID: 'AP', level: 'sub', parentAccountNumber: '1-10100', isBankAndCash: false },
  { accountNumber: '1-10110', name: 'Piutang Lainnya (Cash Advance)', Desc: 'Piutang', categoryID: 'AP', level: 'sub', parentAccountNumber: '1-10100', isBankAndCash: false },
  { accountNumber: '1-10200', name: 'Piutang Belum Ditagih', Desc: 'Piutang', categoryID: 'AP', level: 'master', isBankAndCash: false },
  { accountNumber: '1-10201', name: 'Cadangan Kerugian Piutang', Desc: 'Piutang', categoryID: 'AP', level: 'master', isBankAndCash: false, isContra: true },
  { accountNumber: '1-10205', name: 'Piutang Karyawan', Desc: 'Piutang', categoryID: 'AP', level: 'master', isBankAndCash: false },

  // ---- Persediaan ----
  { accountNumber: '1-10300', name: 'Persediaan', Desc: 'Persediaan', categoryID: 'PSD', level: 'master', isBankAndCash: false },

  // ---- Aktiva Lancar Lainnya ----
  { accountNumber: '1-10400', name: 'Biaya Dibayar Di Muka', Desc: 'Aktiva Lancar Lainnya', categoryID: 'ALL', level: 'master', isBankAndCash: false },
  { accountNumber: '1-10401', name: 'Asuransi DBM Gedung', Desc: 'Aktiva Lancar Lainnya', categoryID: 'ALL', level: 'sub', parentAccountNumber: '1-10400', isBankAndCash: false },
  { accountNumber: '1-10402', name: 'Sewa DBM Software', Desc: 'Aktiva Lancar Lainnya', categoryID: 'ALL', level: 'sub', parentAccountNumber: '1-10400', isBankAndCash: false },
  { accountNumber: '1-10403', name: 'Uang Muka Pembelian', Desc: 'Aktiva Lancar Lainnya', categoryID: 'ALL', level: 'sub', parentAccountNumber: '1-10400', isBankAndCash: false },
  { accountNumber: '1-10404', name: 'Pajak Dibayar Di Muka - PPh 22', Desc: 'Aktiva Lancar Lainnya', categoryID: 'ALL', level: 'sub', parentAccountNumber: '1-10400', isBankAndCash: false },
  { accountNumber: '1-10405', name: 'Pajak Dibayar Di Muka - PPh 23', Desc: 'Aktiva Lancar Lainnya', categoryID: 'ALL', level: 'sub', parentAccountNumber: '1-10400', isBankAndCash: false },
  { accountNumber: '1-10406', name: 'Pajak Dibayar Di Muka - PPh 25', Desc: 'Aktiva Lancar Lainnya', categoryID: 'ALL', level: 'sub', parentAccountNumber: '1-10400', isBankAndCash: false },
  { accountNumber: '1-10407', name: 'PPN Masukan', Desc: 'Aktiva Lancar Lainnya', categoryID: 'ALL', level: 'sub', parentAccountNumber: '1-10400', isBankAndCash: false },
  { accountNumber: '1-10408', name: 'Pajak Bumi dan Bangunan', Desc: 'Aktiva Lancar Lainnya', categoryID: 'ALL', level: 'sub', parentAccountNumber: '1-10400', isBankAndCash: false },
  { accountNumber: '1-10409', name: 'Iuran P3SRSD ibayar Dimuka', Desc: 'Aset Lancar Lainnya', categoryID: 'ALL', level: 'sub', parentAccountNumber: '1-10400', isBankAndCash: false },

  // ---- Aktiva Tetap ----
  { accountNumber: '1-20000', name: 'Aktiva Tetap', Desc: 'Aktiva Tetap', categoryID: 'AT', level: 'master', isBankAndCash: false },
  { accountNumber: '1-20001', name: 'Building Improvement', Desc: 'Aktiva Tetap', categoryID: 'AT', level: 'sub', parentAccountNumber: '1-20000', isBankAndCash: false },
  { accountNumber: '1-20002', name: 'Kendaraan', Desc: 'Aktiva Tetap', categoryID: 'AT', level: 'sub', parentAccountNumber: '1-20000', isBankAndCash: false },
  { accountNumber: '1-20003', name: 'Mesin', Desc: 'Aktiva Tetap', categoryID: 'AT', level: 'sub', parentAccountNumber: '1-20000', isBankAndCash: false },
  { accountNumber: '1-20004', name: 'Inventaris & Peralatan Kantor', Desc: 'Aktiva Tetap', categoryID: 'AT', level: 'sub', parentAccountNumber: '1-20000', isBankAndCash: false },
  { accountNumber: '1-20005', name: 'Peralatan Engineering', Desc: 'Aktiva Tetap', categoryID: 'AT', level: 'sub', parentAccountNumber: '1-20000', isBankAndCash: false },
  { accountNumber: '1-20006', name: 'Peralatan Safety', Desc: 'Aktiva Tetap', categoryID: 'AT', level: 'sub', parentAccountNumber: '1-20000', isBankAndCash: false },
  { accountNumber: '1-20007', name: 'Peralatan Taman', Desc: 'Aktiva Tetap', categoryID: 'AT', level: 'sub', parentAccountNumber: '1-20000', isBankAndCash: false },
  { accountNumber: '1-20008', name: 'Media Promosi', Desc: 'Aktiva Tetap', categoryID: 'AT', level: 'sub', parentAccountNumber: '1-20000', isBankAndCash: false },
  { accountNumber: '1-20009', name: 'Software', Desc: 'Aktiva Tetap', categoryID: 'AT', level: 'sub', parentAccountNumber: '1-20000', isBankAndCash: false },

  // ---- Depresiasi & Amortisasi ----
  { accountNumber: '1-20100', name: 'Akumulasi Penyusutan & Amortisasi', Desc: 'Depresiasi dan Amortisasi', categoryID: 'DA', level: 'master', isBankAndCash: false },
  { accountNumber: '1-20101', name: 'Akum. Peny. Building Improvement', Desc: 'Depresiasi dan Amortisasi', categoryID: 'DA', level: 'sub', parentAccountNumber: '1-20100', isBankAndCash: false },
  { accountNumber: '1-20102', name: 'Akum. Peny. Kendaraan', Desc: 'Depresiasi dan Amortisasi', categoryID: 'DA', level: 'sub', parentAccountNumber: '1-20100', isBankAndCash: false },
  { accountNumber: '1-20103', name: 'Akum. Peny. Mesin', Desc: 'Depresiasi dan Amortisasi', categoryID: 'DA', level: 'sub', parentAccountNumber: '1-20100', isBankAndCash: false },
  { accountNumber: '1-20104', name: 'Akum. Peny. Inventaris & Peralatan Kantor', Desc: 'Depresiasi dan Amortisasi', categoryID: 'DA', level: 'sub', parentAccountNumber: '1-20100', isBankAndCash: false },
  { accountNumber: '1-20105', name: 'Akum. Peny. Peralatan Engineering', Desc: 'Depresiasi dan Amortisasi', categoryID: 'DA', level: 'sub', parentAccountNumber: '1-20100', isBankAndCash: false },
  { accountNumber: '1-20106', name: 'Akum. Peny. Peralatan Safety', Desc: 'Depresiasi dan Amortisasi', categoryID: 'DA', level: 'sub', parentAccountNumber: '1-20100', isBankAndCash: false },
  { accountNumber: '1-20107', name: 'Akum Peny, Peralatan Taman', Desc: 'Depresiasi dan Amortisasi', categoryID: 'DA', level: 'sub', parentAccountNumber: '1-20100', isBankAndCash: false },
  { accountNumber: '1-20108', name: 'Akum Peny. Media Promosi', Desc: 'Depresiasi dan Amortisasi', categoryID: 'DA', level: 'sub', parentAccountNumber: '1-20100', isBankAndCash: false },
  { accountNumber: '1-20109', name: 'Akum Peny. Software', Desc: 'Depresiasi dan Amortisasi', categoryID: 'DA', level: 'sub', parentAccountNumber: '1-20100', isBankAndCash: false },

  // ---- Aktiva Lainnya ----
  { accountNumber: '1-30000', name: 'Biaya Yang Ditangguhkan', Desc: 'Depresiasi dan Amortisasi', categoryID: 'ALN', level: 'master', isBankAndCash: false },
  { accountNumber: '1-40000', name: 'Amortisasi Biaya Yang Ditangguhkan', Desc: 'Depresiasi dan Amortisasi', categoryID: 'ALN', level: 'master', isBankAndCash: false },

  // ---- Akun Hutang ----
  { accountNumber: '2-10000', name: 'Accounts Payable (A/P)', Desc: 'Kewajiban Lancar', categoryID: 'AH', level: 'master', isBankAndCash: false },
  { accountNumber: '2-10001', name: 'Hutang Vendor Lift', Desc: 'Kewajiban Lancar', categoryID: 'AH', level: 'sub', parentAccountNumber: '2-10000', isBankAndCash: false },
  { accountNumber: '2-10002', name: 'Hutang Vendor Kebersihan', Desc: 'Kewajiban Lancar', categoryID: 'AH', level: 'sub', parentAccountNumber: '2-10000', isBankAndCash: false },
  { accountNumber: '2-10003', name: 'Hutang Vendor TV Cable', Desc: 'Kewajiban Lancar', categoryID: 'AH', level: 'sub', parentAccountNumber: '2-10000', isBankAndCash: false },
  { accountNumber: '2-10004', name: 'Hutang Vendor Management', Desc: 'Kewajiban Lancar', categoryID: 'AH', level: 'sub', parentAccountNumber: '2-10000', isBankAndCash: false },
  { accountNumber: '2-10005', name: 'Hutang Vendor Parkir', Desc: 'Kewajiban Lancar', categoryID: 'AH', level: 'sub', parentAccountNumber: '2-10000', isBankAndCash: false },
  { accountNumber: '2-10008', name: 'Hutang Vendor Pompa', Desc: 'Kewajiban Lancar', categoryID: 'AH', level: 'sub', parentAccountNumber: '2-10000', isBankAndCash: false },
  { accountNumber: '2-10009', name: 'Hutang Vendor HP', Desc: 'Kewajiban Lancar', categoryID: 'AH', level: 'sub', parentAccountNumber: '2-10000', isBankAndCash: false },
  { accountNumber: '2-10200', name: 'Hutang Lainnya', Desc: 'Kewajiban Lancar', categoryID: 'AH', level: 'sub', parentAccountNumber: '2-10000', isBankAndCash: false },

  // ---- Kewajiban Lancar Lainnya ----
  { accountNumber: '2-20000', name: 'Pendapatan DDM DC (Sinking Fund)', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'master', isBankAndCash: false },
  { accountNumber: '2-20001', name: 'Pendapatan DDM Sewa Lahan / Ruang', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'master', isBankAndCash: false },
  { accountNumber: '2-30000', name: 'Deposit Tenant', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'master', isBankAndCash: false },
  { accountNumber: '2-30001', name: 'Deposit Fit Out', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-30000', isBankAndCash: false },
  { accountNumber: '2-30002', name: 'Deposit IPL', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-30000', isBankAndCash: false },
  { accountNumber: '2-30003', name: 'Deposit DC', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-30000', isBankAndCash: false },
  { accountNumber: '2-30004', name: 'Deposit Utilities', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-30000', isBankAndCash: false },
  { accountNumber: '2-30005', name: 'Deposit Lebih bayar VA', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-30000', isBankAndCash: false },
  { accountNumber: '2-30006', name: 'Pendapatan Ditangguhkan (Unidentified)', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-30000', isBankAndCash: false },
  { accountNumber: '2-30007', name: 'Pendapatan Ditangguhkan 2024', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-30000', isBankAndCash: false },
  { accountNumber: '2-30099', name: 'Ayat Silang Hutang Deposit Fit Out', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-30000', isBankAndCash: false },
  { accountNumber: '2-40000', name: 'Biaya YMH Dibayar', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'master', isBankAndCash: false },
  { accountNumber: '2-40001', name: 'Biaya YMH Dibayar Listrik (PLN)', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-40000', isBankAndCash: false },
  { accountNumber: '2-40002', name: 'Biaya YMH Dibayar Air (PDAM)', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-40000', isBankAndCash: false },
  { accountNumber: '2-40003', name: 'Biaya YMH Dibayar Gaji', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-40000', isBankAndCash: false },
  { accountNumber: '2-50000', name: 'Hutang Pajak', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'master', isBankAndCash: false },
  { accountNumber: '2-50001', name: 'Hutang PPh Pasal 21', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-50000', isBankAndCash: false },
  { accountNumber: '2-50002', name: 'Hutang PPh Pasal 22', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-50000', isBankAndCash: false },
  { accountNumber: '2-50003', name: 'Hutang PPh Pasal 23', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-50000', isBankAndCash: false },
  { accountNumber: '2-50004', name: 'Hutang PPh Pasal 29', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-50000', isBankAndCash: false },
  { accountNumber: '2-50005', name: 'Hutang PBB', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-50000', isBankAndCash: false },
  { accountNumber: '2-50006', name: 'PPN Keluaran', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-50000', isBankAndCash: false },
  { accountNumber: '2-50007', name: 'Pajak Reklame', Desc: 'Kewajiban Lancar Lainnya', categoryID: 'KLL', level: 'sub', parentAccountNumber: '2-50000', isBankAndCash: false },

  // ---- Kewajiban Jangka Panjang ----
  { accountNumber: '2-60000', name: 'Hutang Jangka Panjang', Desc: 'Kewajiban Jangka Panjang', categoryID: 'KJP', level: 'master', isBankAndCash: false },
  { accountNumber: '2-60001', name: 'Hutang Claim Asuransi', Desc: 'Kewajiban Jangka Panjang', categoryID: 'KJP', level: 'sub', parentAccountNumber: '2-60000', isBankAndCash: false },
  { accountNumber: '2-60002', name: 'Hutang Akuisisi', Desc: 'Kewajiban Jangka Panjang', categoryID: 'KJP', level: 'sub', parentAccountNumber: '2-60000', isBankAndCash: false },

  // ---- Ekuitas ----
  { accountNumber: '3-10000', name: 'Ekuitas Saldo Awal', Desc: 'Capital', categoryID: 'EKU', level: 'master', isBankAndCash: false },
  { accountNumber: '3-10001', name: 'Dana Cadangan', Desc: 'Capital', categoryID: 'EKU', level: 'master', isBankAndCash: false },
  { accountNumber: '3-10002', name: 'Laba Ditahan', Desc: 'Capital', categoryID: 'EKU', level: 'master', isBankAndCash: false },

  // ---- Pendapatan ----
  { accountNumber: '4-10000', name: 'Pendapatan', Desc: 'Pendapatan', categoryID: 'PEN', level: 'master', isBankAndCash: false },
  { accountNumber: '4-10001', name: 'Pend. IPL Ruang Apartemen - Town House', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-10000', isBankAndCash: false },
  { accountNumber: '4-10002', name: 'Pend. Listrik Unit Apartment - Town House', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-10000', isBankAndCash: false },
  { accountNumber: '4-10003', name: 'Pend. Air Unit Apartment - Town House', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-10000', isBankAndCash: false },
  { accountNumber: '4-10004', name: 'Pend. IPL Komersial Area', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-10000', isBankAndCash: false },
  { accountNumber: '4-10005', name: 'Pend. Listrik Komersial Area', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-10000', isBankAndCash: false },
  { accountNumber: '4-10006', name: 'Pend. Air Komersial Area', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-10000', isBankAndCash: false },
  { accountNumber: '4-20000', name: 'Pend. Lainnya', Desc: 'Pendapatan', categoryID: 'PEN', level: 'master', isBankAndCash: false },
  { accountNumber: '4-20001', name: 'Pend. Fitt Out', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20002', name: 'Pendapatan Asuransi', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20003', name: 'Pend. TV, Brosur, Spanduk, Banner, Flyer', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20004', name: 'Pend. Pekerjaan Tambah Daya', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20005', name: 'Pend. Pekerjaan Work Order', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20006', name: 'Pend. Access Card', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20007', name: 'Pend. Parkir', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20008', name: 'Pend. Aktivasi', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20009', name: 'Pend. Kartu Parkir', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20010', name: 'Pend. Kerjasama Internet', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20011', name: 'Pend. Kerjasama TIKI/PAXEL', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20012', name: 'Pend. Dana Cadangan', Desc: 'Pendapatan', categoryID: 'PEN', level: 'sub', parentAccountNumber: '4-20000', isBankAndCash: false },
  { accountNumber: '4-20013', name: 'Pendapatan sewa', Desc: 'Pendapatan', categoryID: 'PEN', level: 'master', isBankAndCash: false },
  { accountNumber: '4-30000', name: 'Diskon Penjualan', Desc: 'Pendapatan', categoryID: 'PEN', level: 'master', isBankAndCash: false, isContra: true },
  { accountNumber: '4-30001', name: 'Retur Penjualan', Desc: 'Pendapatan', categoryID: 'PEN', level: 'master', isBankAndCash: false, isContra: true },

  // ---- Harga Pokok Penjualan ----
  { accountNumber: '5-10000', name: 'Beban Langsung', Desc: 'Beban Langsung', categoryID: 'HPP', level: 'master', isBankAndCash: false },
  { accountNumber: '5-10001', name: 'Biaya Listrik - Termasuk Common Area', Desc: 'Beban Langsung', categoryID: 'HPP', level: 'sub', parentAccountNumber: '5-10000', isBankAndCash: false },
  { accountNumber: '5-10002', name: 'Biaya Air PAM - Termasuk Common Area', Desc: 'Beban Langsung', categoryID: 'HPP', level: 'sub', parentAccountNumber: '5-10000', isBankAndCash: false },
  { accountNumber: '5-10003', name: 'Diskon Pembelian', Desc: 'Beban Langsung', categoryID: 'HPP', level: 'master', isBankAndCash: false, isContra: true },
  { accountNumber: '5-10004', name: 'Retur Pembelian', Desc: 'Beban Langsung', categoryID: 'HPP', level: 'master', isBankAndCash: false, isContra: true },
  { accountNumber: '5-10005', name: 'Pengiriman & Pengangkutan', Desc: 'Beban Langsung', categoryID: 'HPP', level: 'master', isBankAndCash: false },

  // ---- Beban ----
  { accountNumber: '6-10000', name: 'Beban Operasional', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'master', isBankAndCash: false },
  { accountNumber: '6-10001', name: 'Beban Karyawan', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-10002', name: 'Lembur', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-10003', name: 'Tunjangan PPh 21', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-10004', name: 'Tunjangan BPJS TK', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-10005', name: 'Tunjangan BPJS KESEHATAN', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-10006', name: 'Tunjangan Makan & Transportasi', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-10007', name: 'THR/ Bonus/ Insentif/ Pesangon', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-10008', name: 'Pelatihan & Pengembangan', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-20000', name: 'Donasi/ Sumbangan/ Tali Kasih', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-20001', name: 'Fotocopy, Lightdruck, Stensil, Cetak', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-20002', name: 'Pengiriman Surat, Dokumen & Materai', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-20003', name: 'Telepon, Telex, Faxsimile, Pulsa, Internet', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-20004', name: 'Biaya Pemeliharaan Kendaraan', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-20005', name: 'Biaya Transport (BBM, Parkir, Tol)', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-20006', name: 'Biaya Rumah Tangga Kantor & Konsumsi Rapat', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30000', name: 'Biaya Repair & Maintenance AC', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30001', name: 'Biaya Repair & Maintenance Lift', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30002', name: 'Biaya Repair & Maintenance Lighting', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30003', name: 'Biaya Repair & Maintenance Electrical', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30004', name: 'Biaya Repair & Maintenance Electronik', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30005', name: 'Biaya Repair & Maintenance Gondola', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30006', name: 'Biaya Repair & Maintenance WO', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30007', name: 'Biaya Maintenance Kolam Renang', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30008', name: 'Biaya Repair & Maintenance Taman dan Jalan', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30009', name: 'Biaya Repair & Maintenance Civil & Mechanical Plumbing (MP)', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30010', name: 'Biaya Repair dan Maintenance STP', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30011', name: 'Biaya Repair & Maintenance Genset', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-30012', name: 'Biaya Repair & Mainteance Fasilitas Gedung Lainnya', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40000', name: 'Biaya Engineering Dan Perlengkapan Engineering', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40001', name: 'Biaya Cleaning Service & Chemical', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40002', name: 'Biaya Security & Perlengkapan Security', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40003', name: 'Biaya Hygine Service', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40004', name: 'Biaya Pest Control', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40005', name: 'Biaya Pembuangan Sampah', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40006', name: 'Biaya Konsultan/ Notaris/ Perijinan', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40007', name: 'Event - Seasonality Event', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40008', name: 'WA Broadcast', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40009', name: 'Management Fee (Building Management)', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40010', name: 'Biaya Operasional Parkir', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40011', name: 'Biaya Operasional P3SRS', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40012', name: 'Asuransi Gedung (PAR)', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-40013', name: 'Asuransi Gedung (Earthquake)', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-50000', name: 'Biaya Peny. Building Improvement', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-50001', name: 'Biaya Peny. Mesin', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-50002', name: 'Biaya Peny. Inventaris & Peralatan Kantor', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-50003', name: 'Biaya Peny. Peralatan Taman', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-50004', name: 'Biaya Peny. Peralatan Safety', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-50005', name: 'Biaya Peny. Peralatan Engineering', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-50006', name: 'Biaya Amortisasi', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-60000', name: 'Biaya Sewa Peralatan', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-60001', name: 'Biaya Sewa Software', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-60002', name: 'Biaya Koordinasi Lingkungan', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-60003', name: 'Biaya Perlengkapan Kantor / ATK', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-60004', name: 'Beban Pengembalian Deposit', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },
  { accountNumber: '6-60005', name: 'Biaya Retribusi, Perijinan & Pajak Lainnya', Desc: 'Beban Operasional', categoryID: 'BEB', level: 'sub', parentAccountNumber: '6-10000', isBankAndCash: false },

  // ---- Pendapatan Lainnya ----
  { accountNumber: '7-10000', name: 'Pendapatan Lain - lain', Desc: 'Pendapatan Lainnya', categoryID: 'PLN', level: 'master', isBankAndCash: false },
  { accountNumber: '7-10001', name: 'Pendapatan Jasa Giro', Desc: 'Pendapatan Lainnya', categoryID: 'PLN', level: 'sub', parentAccountNumber: '7-10000', isBankAndCash: false },
  { accountNumber: '7-10002', name: 'Pend. Denda atas Keterlambatan', Desc: 'Pendapatan Lainnya', categoryID: 'PLN', level: 'sub', parentAccountNumber: '7-10000', isBankAndCash: false },
  { accountNumber: '7-10003', name: 'Pendapatan Lainnya', Desc: 'Pendapatan Lainnya', categoryID: 'PLN', level: 'sub', parentAccountNumber: '7-10000', isBankAndCash: false },
  { accountNumber: '7-10004', name: 'Pembulatan', Desc: 'Pendapatan Lainnya', categoryID: 'PLN', level: 'master', isBankAndCash: false },

  // ---- Beban Lainnya ----
  { accountNumber: '8-10000', name: 'Beban Lain-lain', Desc: 'Beban Lainnya', categoryID: 'BLN', level: 'master', isBankAndCash: false },
  { accountNumber: '8-10001', name: 'Penyesuaian Persediaan', Desc: 'Beban Lainnya', categoryID: 'BLN', level: 'sub', parentAccountNumber: '8-10000', isBankAndCash: false },
  { accountNumber: '8-10002', name: 'Biaya Administrasi Bank', Desc: 'Beban Lainnya', categoryID: 'BLN', level: 'sub', parentAccountNumber: '8-10000', isBankAndCash: false },
  { accountNumber: '8-10003', name: 'Pajak Bunga Bank', Desc: 'Beban Lainnya', categoryID: 'BLN', level: 'sub', parentAccountNumber: '8-10000', isBankAndCash: false },
  { accountNumber: '8-10004', name: 'Beban Selisih Pembayaran', Desc: 'Beban Lainnya', categoryID: 'BLN', level: 'sub', parentAccountNumber: '8-10000', isBankAndCash: false },
  { accountNumber: '8-10005', name: '(Laba)/ Rugi Pelepasan Aset Tetap', Desc: 'Beban Lainnya', categoryID: 'BLN', level: 'sub', parentAccountNumber: '8-10000', isBankAndCash: false },
  { accountNumber: '8-20000', name: 'Biaya PPh Unifikasi', Desc: 'Beban Lainnya', categoryID: 'BLN', level: 'sub', parentAccountNumber: '8-10000', isBankAndCash: false },
  { accountNumber: '8-20001', name: 'Beban Pajak Parkir', Desc: 'Beban Lainnya', categoryID: 'BLN', level: 'sub', parentAccountNumber: '8-10000', isBankAndCash: false },
  { accountNumber: '8-20002', name: 'Beban Pajak Kini', Desc: 'Beban Lainnya', categoryID: 'BLN', level: 'sub', parentAccountNumber: '8-10000', isBankAndCash: false },
  { accountNumber: '8-20003', name: 'Beban Pajak Tangguhan', Desc: 'Beban Lainnya', categoryID: 'BLN', level: 'sub', parentAccountNumber: '8-10000', isBankAndCash: false },
];

// =============================================================================
// Migration logic
// =============================================================================
const migrate = async () => {
  try {
    // -----------------------------------------------------------------------
    // 1. Migrate Category Accounts
    // -----------------------------------------------------------------------
    console.log('Start migration COA - Category Account ...');
    const categoryIdMap = {}; // categoryID -> ObjectId

    for (const dt of dataCategoryAccount) {
      const filter = { categoryID: dt.categoryID };
      const existing = await CategoryAccount.findOne(filter);

      if (existing) {
        await CategoryAccount.updateOne(filter, dt);
        categoryIdMap[dt.categoryID] = existing._id;
        if (config.migration.log) console.log('  Update category account:', dt.name);
      } else {
        const newCat = new CategoryAccount(dt);
        await newCat.save();
        categoryIdMap[dt.categoryID] = newCat._id;
        if (config.migration.log) console.log('  New category account:', dt.name);
      }
    }

    // -----------------------------------------------------------------------
    // 2. Migrate Accounts (master first, then sub)
    // -----------------------------------------------------------------------
    console.log('Start migration COA - Account ...');
    const accountIdMap = {}; // accountNumber -> ObjectId

    // -- master accounts --
    const masterAccounts = dataAccount.filter((a) => a.level === 'master');
    for (const dt of masterAccounts) {
      const categoryObjectId = categoryIdMap[dt.categoryID];
      const accountData = {
        accountNumber: dt.accountNumber,
        name: dt.name,
        Desc: dt.Desc,
        category: categoryObjectId,
        type: categoryMap[dataCategoryAccount.find((c) => c.categoryID === dt.categoryID)?.name] ? dt.Desc : dt.Desc,
        level: 'master',
        isLocked: true,
        isAllUser: true,
        isBankAndCash: dt.isBankAndCash || false,
        isContra: dt.isContra || false,
        debit: 0,
        credit: 0,
      };

      const filter = { accountNumber: dt.accountNumber };
      const existing = await Account.findOne(filter);
      if (existing) {
        await Account.updateOne(filter, { $set: accountData });
        accountIdMap[dt.accountNumber] = existing._id;
        if (config.migration.log) console.log('  Update account:', dt.accountNumber, dt.name);
      } else {
        const newAcc = new Account(accountData);
        await newAcc.save();
        accountIdMap[dt.accountNumber] = newAcc._id;
        if (config.migration.log) console.log('  New account:', dt.accountNumber, dt.name);
      }
    }

    // -- sub accounts --
    const subAccounts = dataAccount.filter((a) => a.level === 'sub');
    for (const dt of subAccounts) {
      const categoryObjectId = categoryIdMap[dt.categoryID];
      const headAccountId = accountIdMap[dt.parentAccountNumber];

      const accountData = {
        accountNumber: dt.accountNumber,
        name: dt.name,
        Desc: dt.Desc,
        category: categoryObjectId,
        headAccount: headAccountId,
        level: 'sub',
        isLocked: true,
        isAllUser: true,
        isBankAndCash: dt.isBankAndCash || false,
        isContra: dt.isContra || false,
        debit: 0,
        credit: 0,
      };

      const filter = { accountNumber: dt.accountNumber };
      const existing = await Account.findOne(filter);
      if (existing) {
        await Account.updateOne(filter, { $set: accountData });
        accountIdMap[dt.accountNumber] = existing._id;
        if (config.migration.log) console.log('  Update sub-account:', dt.accountNumber, dt.name);
      } else {
        const newAcc = new Account(accountData);
        await newAcc.save();
        accountIdMap[dt.accountNumber] = newAcc._id;
        if (config.migration.log) console.log('  New sub-account:', dt.accountNumber, dt.name);
      }

      // Update headAccount's subAccount array
      if (headAccountId) {
        await Account.updateOne(
          { _id: headAccountId },
          { $addToSet: { subAccount: accountIdMap[dt.accountNumber] } }
        );
      }
    }
  } catch (e) {
    console.error('Error migrating COA:', e);
  }

  console.log('End migration COA');
};

module.exports = { migrate };
