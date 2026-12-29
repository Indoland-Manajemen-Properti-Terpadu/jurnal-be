/* eslint-disable no-lonely-if */
/* eslint-disable no-unused-vars */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-console */
/* eslint-disable no-restricted-syntax */
const config = require('../../config/config');
const { MENU } = require('../../constant/roles');
const { fieldMap } = require('../../utils/arrayMap');
const { Menu } = require('../index');
const resetMenus = require('../../modules/transactionReset/transactionReset.menu');

const allEnabled = ['c', 'r', 'u', 'd'];

/**
 * Menu catalog = the permissions that exist. Only add a menu when an endpoint enforces it,
 * and always describe it: `description` and `actions` are shown to admins in the role matrix.
 * Do not reorder or reuse `menuId` values; existing roles reference them.
 */
const data = [
  {
    menuId: MENU.SETTING_CASH_FLOW,
    parentMenuId: MENU.SETTING,
    name: 'Pemetaan Arus Kas',
    description: 'Mengatur akun kas, kas transit, kliring, serta pengelompokan penerimaan dan pembayaran laporan arus kas.',
    actions: {
      read: 'Melihat pemetaan akun dan cakupan kas yang dipakai laporan arus kas.',
      update: 'Mengubah cakupan kas dan klasifikasi penerimaan, pembayaran, serta penyesuaian nonkas laporan arus kas.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.AR_AGING,
    parentMenuId: MENU.GENLEDGER,
    name: 'Umur Piutang',
    description:
      'Posisi sisa tagihan pelanggan pada tanggal tertentu, dikelompokkan menurut keterlambatan jatuh tempo dan dicocokkan dengan buku besar.',
    actions: {
      read: 'Melihat laporan umur piutang, rincian faktur dan jurnal selisih, mencetak, serta mengekspor PDF, Excel, dan CSV.',
    },
    enabled: ['r'],
  },
  {
    menuId: MENU.AP_AGING,
    parentMenuId: MENU.GENLEDGER,
    name: 'Umur Hutang',
    description:
      'Posisi sisa tagihan vendor pada tanggal tertentu, dicocokkan dengan buku besar. Retensi dan barang diterima belum ditagih ditampilkan terpisah.',
    actions: {
      read: 'Melihat laporan umur hutang, rincian faktur dan jurnal selisih, mencetak, serta mengekspor PDF, Excel, dan CSV.',
    },
    enabled: ['r'],
  },
  {
    menuId: MENU.BUDGET,
    name: 'Anggaran',
    description:
      'Rencana pendapatan dan biaya per akun laba rugi dan bulan, dibandingkan dengan jurnal yang sudah dibukukan.',
    actions: {
      create: 'Membuat anggaran tahunan serta memeriksa dan memasukkan isian Excel/CSV ke formulir anggaran.',
      read: 'Melihat anggaran, riwayat revisi, perbandingan dengan realisasi jurnal, dan mengunduh template anggaran.',
      update: 'Merevisi nilai anggaran dan menyimpan riwayat sebelumnya.',
    },
    enabled: ['c', 'r', 'u'],
  },
  {
    menuId: MENU.BUDGET_APPROVAL,
    parentMenuId: MENU.BUDGET,
    name: 'Persetujuan Anggaran',
    description: 'Memutuskan pengajuan anggaran tahunan dan revisinya sesuai tingkat pada Alur Persetujuan.',
    actions: {
      read: 'Melihat anggaran yang menunggu keputusan.',
      update: 'Menyetujui atau menolak anggaran pada tingkat yang sedang menunggu.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.GENLEDGER,
    name: 'General Ledger',
    description:
      'Pembukuan inti: jurnal, daftar akun (Chart of Accounts), rekonsiliasi bank, dan laporan Buku Besar. Lock Period dan Tutup Buku ada di menu sendiri.',
    actions: {
      create:
        'Membuat jurnal manual dan import jurnal; membuat akun, import akun, mengisi atau mengimpor isian saldo awal (belum dipublikasikan), dan reset akun; import bank statement dan menyimpan pemetaan kas.',
      read: 'Melihat jurnal beserta audit log jurnal, daftar akun, bank statement, laporan Buku Besar, dan laporan Jurnal Umum; juga mengunduh template isian saldo awal serta mengekspor daftar jurnal, Buku Besar, dan Jurnal Umum ke PDF/Excel/CSV.',
      update: 'Mengubah atau mengarsipkan akun dan mencocokkan rekonsiliasi bank.',
      delete: 'Membatalkan (void) jurnal dan menghapus akun.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.GENLEDGER_BB,
    name: 'Balance Sheet',
    parentMenuId: MENU.GENLEDGER,
    description: 'Laporan Neraca (Balance Sheet). Hanya untuk dilihat, tidak ada aksi ubah data.',
    actions: {
      read: 'Melihat laporan Balance Sheet, membandingkannya dengan periode lain, dan mengekspornya ke PDF/Excel/CSV.',
    },
    enabled: ['r'],
  },
  {
    menuId: MENU.GENLEDGER_PL,
    name: 'Profit & Loss',
    parentMenuId: MENU.GENLEDGER,
    description: 'Laporan Laba Rugi (Profit & Loss) per periode. Hanya untuk dilihat, tidak ada aksi ubah data.',
    actions: { read: 'Melihat laporan Profit & Loss, termasuk export PDF/Excel/CSV dan print.' },
    enabled: ['r'],
  },
  {
    menuId: MENU.GENLEDGER_TB,
    name: 'Trial Balance',
    parentMenuId: MENU.GENLEDGER,
    description: 'Laporan Neraca Saldo (Trial Balance) per periode. Hanya untuk dilihat, tidak ada aksi ubah data.',
    actions: { read: 'Melihat laporan Trial Balance, termasuk export PDF/Excel/CSV dan print.' },
    enabled: ['r'],
  },
  {
    menuId: MENU.GENLEDGER_EC,
    name: 'Perubahan Modal',
    parentMenuId: MENU.GENLEDGER,
    description:
      'Laporan Perubahan Modal (ekuitas awal, laba tahun berjalan, ekuitas akhir) per periode. Hanya untuk dilihat, tidak ada aksi ubah data.',
    actions: { read: 'Melihat laporan Perubahan Modal, termasuk export PDF/Excel/CSV dan print.' },
    enabled: ['r'],
  },
  {
    menuId: MENU.GENLEDGER_CF,
    name: 'Arus Kas',
    parentMenuId: MENU.GENLEDGER,
    description:
      'Laporan Arus Kas (aktivitas operasi, investasi, pendanaan, kas awal dan akhir) per periode. Hanya untuk dilihat, tidak ada aksi ubah data.',
    actions: { read: 'Melihat laporan Arus Kas, termasuk export PDF/Excel/CSV dan print.' },
    enabled: ['r'],
  },
  {
    menuId: MENU.PERIOD_CLOSING,
    name: 'Tutup Buku & Lock Period',
    parentMenuId: MENU.GENLEDGER,
    description:
      'Mengunci tanggal transaksi (Lock Period) dan menutup buku (Tutup Buku). Tutup Buku memposting jurnal penutup pendapatan dan beban ke Laba Ditahan lalu mengunci periodenya, jadi sebaiknya hanya untuk akuntan.',
    actions: {
      create: 'Membuat Lock Period atau Tutup Buku (memposting jurnal penutup).',
      read: 'Melihat daftar periode terkunci/ditutup dan mengecek apakah suatu tanggal terkunci.',
      update:
        'Mengubah nama/catatan periode, serta tanggal dan status Lock Period (periode Tutup Buku tidak bisa diubah tanggalnya).',
      delete:
        'Membuka kembali (reopen) Tutup Buku terakhir dengan membatalkan jurnal penutupnya, dan menghapus Lock Period.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.SALES,
    name: 'Sales',
    description: 'Penjualan: invoice, pembayaran, kwitansi, dan piutang per customer.',
    actions: {
      create: 'Membuat invoice (draft atau langsung kirim ke email customer) dan mencatat pembayaran invoice.',
      read: 'Melihat daftar dan detail invoice, pembayaran, kwitansi, mencetak invoice, piutang per customer, serta total piutang jatuh tempo dan belum jatuh tempo.',
      update:
        'Mengubah invoice: edit invoice, mengirim invoice draft, denda keterlambatan, penyesuaian (adjustment), serta menambah atau menghapus item.',
      delete: 'Menghapus invoice dan membatalkan pembayaran.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.SALES_OVERVIEW,
    name: 'Ringkasan Penjualan',
    parentMenuId: MENU.SALES,
    description: 'Gambaran piutang, alur dokumen penjualan, tindakan tertunda, pembayaran, retur kredit, dan penawaran.',
    actions: { read: 'Melihat ringkasan penjualan dan daftar tindakan yang perlu dikerjakan.' },
    enabled: ['r'],
  },
  {
    menuId: MENU.SALES_QUOTE,
    name: 'Penawaran Penjualan',
    parentMenuId: MENU.SALES,
    description:
      'Penawaran harga ke pelanggan sebelum ada kesepakatan. Penawaran yang diterima nantinya dilanjutkan menjadi pesanan.',
    actions: {
      create: 'Membuat penawaran baru (draf) dan menduplikat penawaran.',
      read: 'Melihat daftar dan detail penawaran, ringkasan penawaran, serta mencetak penawaran.',
      update:
        'Mengubah penawaran draf, mengirim penawaran ke pelanggan (termasuk email dan kirim ulang email), menandai penawaran diterima atau ditolak pelanggan, serta merevisi penawaran yang sudah dikirim (kembali ke draf).',
      delete: 'Membatalkan (void) penawaran dan menghapus penawaran draf.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.SALES_ORDER,
    name: 'Pesanan Penjualan',
    parentMenuId: MENU.SALES,
    description:
      'Pesanan yang sudah disepakati pelanggan, dibuat langsung atau dari penawaran yang diterima. Setelah dikonfirmasi, pesanan siap diterbitkan menjadi faktur.',
    actions: {
      create: 'Membuat pesanan baru, membuat pesanan dari penawaran yang diterima, dan menduplikat pesanan.',
      read: 'Melihat daftar dan detail pesanan, ringkasan pesanan, serta mengunduh PDF pesanan.',
      update:
        'Mengubah pesanan, mengirim pesanan ke pelanggan (termasuk email dan kirim ulang email), dan menandai pesanan dikonfirmasi.',
      delete: 'Membatalkan pesanan yang sedang berjalan dan menghapus pesanan draf.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.SALES_RETURN,
    name: 'Retur Penjualan',
    parentMenuId: MENU.SALES,
    description:
      'Koreksi tagihan atas faktur yang sudah terbit. Penyelesaiannya memotong tagihan faktur itu atau menjadi saldo kredit pelanggan, dan membuat jurnal pembalik.',
    actions: {
      create: 'Membuat retur (draf) atas faktur yang sudah terbit.',
      read: 'Melihat daftar dan detail retur (termasuk riwayat aktivitas), ringkasan retur dan saldo kredit pelanggan, serta mengunduh PDF retur.',
      update:
        'Mengubah retur draf atau ditolak dan mengajukan retur ke Alur Persetujuan. Jurnal terbentuk setelah persetujuan terakhir.',
      delete: 'Membatalkan retur, termasuk membalik jurnal retur yang sudah terbit.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.SALES_RETURN_APPROVAL,
    name: 'Persetujuan Retur Penjualan',
    parentMenuId: MENU.SALES_RETURN,
    description:
      'Menyetujui atau menolak retur sesuai Alur Persetujuan. Persetujuan terakhir membentuk jurnal dan memperbarui faktur.',
    actions: {
      read: 'Melihat retur dan tingkat persetujuannya.',
      update: 'Menyetujui atau menolak tingkat persetujuan retur yang sedang menunggu.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.SALES_REPORT,
    name: 'Laporan Penjualan',
    parentMenuId: MENU.SALES,
    description: 'Laporan piutang usaha per customer beserta umur piutang (aging). Hanya untuk dilihat.',
    actions: { read: 'Melihat dan mengekspor laporan piutang per customer dan umur piutang.' },
    enabled: ['r'],
  },
  {
    menuId: MENU.PRODUCT,
    name: 'Products',
    description: 'Master produk beserta kategori produk, satuan (unit), dan pajak (tax).',
    actions: {
      create:
        'Menambah produk, kategori produk, satuan, dan pajak; mempratinjau dan menyimpan import produk, kategori, dan satuan.',
      read: 'Melihat daftar dan detail produk, kategori, satuan, dan pajak; mengunduh template import produk, kategori, dan satuan.',
      update: 'Mengubah produk, kategori produk, satuan, dan pajak.',
      delete: 'Menghapus produk, kategori produk, satuan, dan pajak.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.CONTACT,
    name: 'Contacts',
    description: 'Master kontak (customer dan supplier) beserta grup kontak.',
    actions: {
      create: 'Menambah kontak dan grup kontak, import kontak, dan sinkronisasi kontak.',
      read: 'Melihat daftar (termasuk kontak yang diarsipkan) dan detail kontak, grup kontak, serta export dan template import kontak.',
      update: 'Mengubah kontak dan grup kontak.',
      delete: 'Menghapus grup kontak, mengarsipkan kontak, dan mengembalikan (unarchive) kontak yang diarsipkan.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.SETTING,
    name: 'Settings',
    description:
      'Pengaturan aplikasi: tag, termin dan metode pembayaran, format nomor, pemetaan akun, pengaturan umum, dan pengaturan pending change.',
    actions: {
      create: 'Menambah tag, termin pembayaran, metode pembayaran, dan format nomor, serta mengisi data awal pemetaan akun.',
      read: 'Melihat semua pengaturan tersebut.',
      update:
        'Mengubah semua pengaturan tersebut (termasuk mekanisme termin pembayaran serta mengaktifkan atau menonaktifkan termin; termin nonaktif tidak muncul lagi di pilihan dokumen), termasuk pengaturan umum apakah aplikasi dipakai untuk property management (menentukan persetujuan opname dan reimbursement kas kecil), dan pemisahan tugas pembelian (pembuat dokumen tidak boleh menyetujui, memverifikasi, membayar, atau memposting dokumennya sendiri).',
      delete:
        'Menghapus tag, termin pembayaran, metode pembayaran, dan format nomor. Termin pembayaran yang sudah dipakai dokumen pembelian atau penjualan tidak bisa dihapus, hanya dinonaktifkan.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.SETTING_USER,
    name: 'User Management',
    parentMenuId: MENU.SETTING,
    description:
      'Mengelola pengguna aplikasi dan melihat riwayat perubahan user dan role (audit log). User hanya bisa diberi role yang hak aksesnya tidak melebihi hak Anda sendiri.',
    actions: {
      create: 'Menambah user baru dan memberinya role.',
      read: 'Melihat daftar user, daftar role yang bisa diberikan, dan audit log perubahan user dan role.',
      update: 'Mengubah data user, mereset password, mengaktifkan atau menonaktifkan user, dan mengganti role user.',
    },
    enabled: ['c', 'r', 'u'],
  },
  {
    menuId: MENU.SETTING_ROLE,
    name: 'Role Management',
    parentMenuId: MENU.SETTING,
    description:
      'Mengelola role dan hak akses (matriks permission). Hak di sebuah role tidak boleh melebihi hak Anda sendiri.',
    actions: {
      create: 'Membuat role custom.',
      read: 'Melihat daftar role, matriks permission, dan audit log perubahan role.',
      update: 'Mengubah nama, deskripsi, dan permission role custom.',
      delete: 'Menghapus role custom yang tidak dipakai user mana pun.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.SETTING_APPROVAL,
    name: 'Approval',
    parentMenuId: MENU.SETTING,
    description: 'Persetujuan perubahan yang menunggu (pending changes) beserta pengaturan auto-approve.',
    actions: {
      read: 'Melihat daftar dan jumlah pending changes serta pengaturan auto-approve.',
      update: 'Menyetujui pending change (satu atau semua), menjalankan auto-approve, dan mengubah pengaturannya.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.SETTING_APPROVAL_FLOW,
    name: 'Alur Persetujuan',
    parentMenuId: MENU.SETTING,
    description:
      'Mengatur siapa yang menyetujui setiap langkah persetujuan (pembelian dan kas kecil): tingkat berurutan, role pada tiap tingkat, dan apakah cukup salah satu atau harus semua role. Memilih role otomatis memberinya hak menu persetujuan yang sesuai.',
    actions: {
      read: 'Melihat pengaturan alur persetujuan dan daftar role yang bisa dipilih.',
      update:
        'Mengubah role dan mode (salah satu atau semua) tiap tingkat persetujuan. Role yang dipilih otomatis mendapat hak melihat dan menyetujui dokumen pada langkah itu; hak dicabut bila role dikeluarkan.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.SETTING_COMPANY,
    name: 'Profil Perusahaan',
    parentMenuId: MENU.SETTING,
    description:
      'Identitas perusahaan yang dicetak di kepala dokumen (PDF PO/SPK, FPPBJ, FPB/BAPP, faktur pembelian): nama, alamat, NPWP, telepon, email, dan logo.',
    actions: {
      read: 'Melihat profil perusahaan.',
      update: 'Mengubah identitas, status laba atau nirlaba, dan kontak perusahaan, serta mengunggah atau menghapus logo.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.SETTING_DEPARTMENT,
    name: 'Departemen',
    parentMenuId: MENU.SETTING,
    description:
      'Master data departemen yang dipilih pemohon pada permintaan pembelian (FPPBJ). Pemohon tetap bisa melihat daftarnya tanpa hak ini.',
    actions: {
      create: 'Menambah departemen.',
      read: 'Melihat daftar departemen.',
      update: 'Mengubah nama, kode, dan keterangan departemen, serta mengaktifkan atau menonaktifkannya.',
      delete: 'Menghapus departemen yang belum dipakai permintaan pembelian (yang sudah dipakai hanya bisa dinonaktifkan).',
    },
    enabled: allEnabled,
  },
  ...resetMenus,
  {
    menuId: MENU.SETTING_SITE,
    name: 'Manage Sites',
    parentMenuId: MENU.SETTING,
    description:
      'Mengelola site (tenant/perusahaan) di aplikasi ini. Saat ini fitur hanya dibuka untuk akun tertentu yang ditentukan di server, jadi hak di sini belum cukup tanpa itu.',
    actions: {
      create:
        'Membuat site baru. Wajib sekaligus membuat satu user Super Admin untuk site itu, dan data awal site (akun, produk, satuan, metode pembayaran, pemetaan akun) ikut dibuat.',
      read: 'Melihat daftar site beserta jumlah user, akun, kontak, dan penjualannya.',
      update: 'Mengubah nama, access key, dan ID eksternal site.',
    },
    enabled: ['c', 'r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH,
    name: 'Kas Kecil',
    description:
      'Pengelolaan dana kas kecil (petty cash) per lokasi/tim: pembentukan dana, pagu, custodian, kantong saldo (tunai, rekening bank kas kecil, e-wallet/kartu), buku kas kecil, laporan, dan audit log. Sub menu di bawahnya mengatur voucher, opname, reimbursement, dan kasbon.',
    actions: {
      create: 'Membentuk kas kecil baru (memindahkan dana dari bank ke kas kecil, dijurnal otomatis).',
      read: 'Melihat daftar kas kecil beserta saldo, buku kas kecil, laporan (voucher belum diganti, rekap beban, kasbon per user, cek akhir periode, rekonsiliasi), dan audit log kas kecil.',
      update:
        'Mengubah pengaturan kas kecil (batas persetujuan, batas lampiran, wajib opname, aturan kasbon), mengganti custodian, menambah atau menonaktifkan kantong saldo non-tunai, menonaktifkan kas kecil, dan menaikkan atau menurunkan pagu (dijurnal ke bank).',
      delete: 'Menutup kas kecil: seluruh pagu dikembalikan ke bank dan kas kecil tidak bisa dipakai lagi.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.PETTY_CASH_VOUCHER,
    name: 'Voucher Kas Kecil',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Voucher pengeluaran kas kecil (BPKK) yang dibuat custodian untuk uang yang sudah dibayarkan. Voucher belum masuk buku besar sampai direimburse.',
    actions: {
      create: 'Membuat dan mengajukan voucher serta mengunggah bukti/nota.',
      read: 'Melihat daftar dan detail voucher beserta lampirannya.',
      update: 'Mengubah voucher yang masih draft atau ditolak.',
      delete: 'Membatalkan (void) voucher yang belum direimburse dan menghapus lampiran voucher draft.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.PETTY_CASH_COUNT,
    name: 'Opname Kas Kecil',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Penghitungan fisik uang kas kecil (Berita Acara Opname). Sistem menghitung selisih kurang/lebih secara otomatis; selisih dijurnal saat reimbursement.',
    actions: {
      create: 'Mencatat dan mengajukan hasil opname kas.',
      read: 'Melihat riwayat opname dan selisih kas.',
      delete: 'Membatalkan opname yang masih draft atau menunggu persetujuan, termasuk opname usang.',
    },
    enabled: ['c', 'r', 'd'],
  },
  {
    menuId: MENU.PETTY_CASH_REIMBURSEMENT,
    name: 'Reimbursement Kas Kecil',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Pengajuan penggantian (pengisian kembali) kas kecil dari bank sebesar voucher yang sudah dipakai, termasuk penyelesaian selisih opname.',
    actions: {
      create: 'Menyimulasikan dan mengajukan reimbursement dari voucher yang dipilih.',
      read: 'Melihat daftar dan detail reimbursement.',
      delete: 'Membatalkan reimbursement yang belum dicairkan (voucher kembali menunggu reimbursement).',
    },
    enabled: ['c', 'r', 'd'],
  },
  {
    menuId: MENU.PETTY_CASH_ADVANCE,
    name: 'Kasbon',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Kasbon (uang muka) kas kecil untuk staf: ajukan uang dulu, lalu upload kwitansi/bukti bayar sebelum batas waktu. User yang terlambat upload otomatis tidak bisa mengajukan kasbon lagi.',
    actions: {
      create:
        'Mengajukan kasbon, mengunggah kwitansi/bukti bayar, dan mengirim pertanggungjawaban kasbon sendiri (akun beban boleh dikosongkan, diisi custodian/Finance).',
      read: 'Melihat kasbon dan status blokir milik sendiri.',
      delete: 'Membatalkan pengajuan kasbon sendiri yang belum dicairkan.',
    },
    enabled: ['c', 'r', 'd'],
  },
  {
    menuId: MENU.PETTY_CASH_CUSTODIAN,
    name: 'Kasir Kas Kecil',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Tugas custodian (pemegang uang kas kecil) atas kasbon dan kantong saldo. Aksi hanya bisa dilakukan oleh custodian kas kecil yang bersangkutan.',
    actions: {
      read: 'Melihat semua kasbon dan status blokir user.',
      update:
        'Memindahkan dana antar kantong (mis. tarik tunai dari rekening kas kecil), menyerahkan uang kasbon, memeriksa kwitansi pertanggungjawaban, mengisi akun beban yang dikosongkan pengaju, menerima sisa uang atau membayar kekurangannya, atau mengembalikan pertanggungjawaban ke pengaju.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_APPROVAL,
    name: 'Persetujuan Kas Kecil (lama)',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Tidak dipakai lagi: persetujuan kas kecil kini diatur per dokumen di Pengaturan > Alur Persetujuan (menu Persetujuan Opname, Reimbursement, Voucher, Kasbon, dan Verifikasi Kasbon). Menu ini hanya dipertahankan agar data role lama tidak hilang.',
    actions: {
      read: 'Tidak dipakai.',
      update: 'Tidak dipakai.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_DISBURSE,
    name: 'Terima Dana Reimbursement',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Mencatat dana reimbursement yang sudah disetujui diterima kas kecil (tunai atau ke rekening kas kecil). Langkah ini membuat jurnal beban dan bank keluar secara otomatis.',
    actions: {
      read: 'Melihat reimbursement yang menunggu dana diterima.',
      update:
        'Menandai dana reimbursement diterima: memilih rekening bank pembayar dan kantong penerima, lalu uang keluar dari bank dijurnal otomatis.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_APPROVAL_BM,
    name: 'Persetujuan Building Manager (lama)',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Tidak dipakai lagi: tingkat persetujuan opname dan reimbursement kini diatur di Pengaturan > Alur Persetujuan. Menu ini hanya dipertahankan agar data role lama tidak hilang.',
    actions: { read: 'Tidak dipakai.', update: 'Tidak dipakai.' },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_APPROVAL_CF,
    name: 'Persetujuan Chief Finance (lama)',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Tidak dipakai lagi: tingkat persetujuan opname dan reimbursement kini diatur di Pengaturan > Alur Persetujuan. Menu ini hanya dipertahankan agar data role lama tidak hilang.',
    actions: { read: 'Tidak dipakai.', update: 'Tidak dipakai.' },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_APPROVAL_COUNT,
    name: 'Persetujuan Opname Kas Kecil',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Persetujuan opname (penghitungan fisik) kas kecil. Role dan tingkat persetujuannya diatur di Pengaturan > Alur Persetujuan; hak ini otomatis diberikan ke role yang dipilih di sana. Tidak bisa menyetujui opname yang dibuat atau dihitung sendiri (pemisahan tugas).',
    actions: {
      read: 'Melihat opname yang menunggu persetujuan.',
      update:
        'Menyetujui atau menolak opname kas pada tingkat yang sedang menunggu. Opname yang disetujui di tingkat terakhir menyesuaikan buku kas kecil.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_APPROVAL_RMB,
    name: 'Persetujuan Reimbursement Kas Kecil',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Persetujuan reimbursement (pengisian kembali) kas kecil. Role dan tingkatnya diatur di Pengaturan > Alur Persetujuan; hak ini otomatis diberikan ke role yang dipilih di sana. Tidak bisa menyetujui reimbursement yang diajukan sendiri.',
    actions: {
      read: 'Melihat reimbursement yang menunggu persetujuan.',
      update:
        'Menyetujui atau menolak reimbursement pada tingkat yang sedang menunggu. Reimbursement yang ditolak melepas vouchernya untuk diajukan ulang.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_APPROVAL_VCH,
    name: 'Persetujuan Voucher Kas Kecil',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Persetujuan voucher kas kecil yang nilainya mencapai batas persetujuan kas kecil tersebut. Role dan tingkatnya diatur di Pengaturan > Alur Persetujuan. Tidak bisa menyetujui voucher yang dibuat sendiri.',
    actions: {
      read: 'Melihat voucher yang menunggu persetujuan.',
      update: 'Menyetujui voucher (uang baru boleh dikeluarkan setelah disetujui) atau menolaknya.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_APPROVAL_ADV,
    name: 'Persetujuan Kasbon',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Persetujuan pengajuan kasbon yang nilainya mencapai batas persetujuan kasbon kas kecil tersebut. Role dan tingkatnya diatur di Pengaturan > Alur Persetujuan. Tidak bisa menyetujui kasbon sendiri.',
    actions: {
      read: 'Melihat pengajuan kasbon yang menunggu persetujuan.',
      update: 'Menyetujui pengajuan kasbon (boleh dengan nominal lebih kecil) atau menolaknya.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_APPROVAL_ADV_VERIFY,
    name: 'Verifikasi Pertanggungjawaban Kasbon',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Verifikasi Finance atas pertanggungjawaban kasbon (setelah diperiksa custodian). Role dan tingkatnya diatur di Pengaturan > Alur Persetujuan. Verifikator harus orang lain dari pengaju dan custodian yang memeriksa.',
    actions: {
      read: 'Melihat pertanggungjawaban kasbon yang menunggu verifikasi Finance.',
      update:
        'Memverifikasi pertanggungjawaban kasbon (kwitansi menjadi voucher menunggu reimbursement), mengembalikannya ke pengaju, dan mengisi atau mengoreksi akun beban baris kwitansi.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_VOUCHER_VERIFY,
    name: 'Verifikasi Finance Voucher Kas Kecil',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Pemeriksaan Finance atas akun beban, pajak, dan bukti voucher yang uangnya sudah keluar tanpa persetujuan awal. Voucher belum dapat diganti sebelum verifikasi selesai.',
    actions: {
      read: 'Melihat voucher yang menunggu verifikasi Finance.',
      update: 'Memverifikasi voucher agar bisa masuk penggantian dana, atau mengembalikannya ke pembuat untuk koreksi.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_VOUCHER_CORRECT,
    name: 'Koreksi Voucher Kas Kecil',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Koreksi akun dan pajak voucher yang sudah diganti, menggunakan jurnal penyesuaian seimbang tanpa mengubah uang kas yang telah keluar.',
    actions: {
      create: 'Membuat jurnal pembalik dan jurnal pengganti untuk akun atau pajak voucher yang sudah diganti.',
      read: 'Melihat voucher dan riwayat koreksinya.',
    },
    enabled: ['c', 'r'],
  },
  {
    menuId: MENU.PETTY_CASH_ADVANCE_CONTROL,
    name: 'Kontrol Kasbon',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Pengendalian kasbon lintas kas kecil: blokir user, pengecualian keterlambatan, dan penyelesaian kasbon yang tidak dipertanggungjawabkan.',
    actions: {
      read: 'Melihat status blokir dan rekap kasbon semua user.',
      update:
        'Memblokir atau membuka blokir user dari kasbon, memberi pengecualian sementara untuk user yang terlambat upload, dan menjadikan kasbon yang tidak dipertanggungjawabkan sebagai piutang karyawan (dijurnal ke bank).',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE,
    name: 'Pembelian',
    description:
      'Pengadaan dan pembelian setelah permintaan (FPPBJ) diverifikasi: mengisi penawaran vendor (bidding atau vendor tunggal), menilai dan memilih pemenang, purchase order / SPK yang dibuat otomatis setelah pengadaan disetujui, dan faktur (tagihan) vendor. Permintaan, penerimaan, retur, payment request, pembayaran, persetujuan, dan laporan diatur di sub menu masing-masing.',
    actions: {
      create:
        'Mengajukan pesan ulang dari PO/SPK selesai dan mencatat faktur vendor dari penerimaan (FPB/BAPP), dari PO/SPK tanpa penerimaan, atau tanpa PO (tagihan rutin seperti listrik atau sewa).',
      read: 'Melihat pengadaan, daftar dan detail PO/SPK beserta cetaknya, serta faktur vendor; mengekspor detail pengadaan serta daftar dan detail PO/SPK dan faktur vendor ke Excel, CSV, atau PDF sesuai filter dan hak akses harga.',
      update:
        'Mengisi jalur pengadaan, penawaran, nilai, pemenang, dan harga final lalu mengajukannya untuk disetujui; mengubah PO/SPK draf, mengirimnya ke vendor, dan menutup PO (sisa barang tidak ditunggu lagi); memverifikasi faktur (dijurnal ke hutang usaha, PPN masukan, dan PPh; uang muka yang sudah dibayar dipotong otomatis).',
      delete:
        'Membatalkan (void) PO/SPK yang belum diterima, ditagih, atau dibayar uang mukanya, dan membatalkan faktur yang belum dibayar, diretur, atau dialokasi kredit (jurnalnya dibalik).',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.PURCHASE_FPPBJ,
    name: 'Permintaan Pembelian (FPPBJ)',
    parentMenuId: MENU.PURCHASE,
    description:
      'Permintaan pembelian barang/jasa oleh staff. Pemohon hanya melihat permintaannya sendiri; permintaan yang diajukan mengikuti verifikasi di Pengaturan > Alur Persetujuan sebelum masuk pengadaan.',
    actions: {
      create: 'Membuat permintaan pembelian (draf) dari form atau impor Excel/CSV beserta IOM dan lampirannya.',
      read: 'Melihat dan mengekspor daftar serta detail permintaan milik sendiri beserta status pengadaannya ke Excel, CSV, atau PDF sesuai filter.',
      update: 'Mengubah permintaan yang masih draf atau dikembalikan, lalu mengajukannya (lagi) ke alur verifikasi.',
      delete: 'Membatalkan permintaan milik sendiri yang belum menjadi PO.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.PURCHASE_FPPBJ_VERIFY,
    name: 'Verifikasi Permintaan',
    parentMenuId: MENU.PURCHASE,
    description:
      'Persetujuan verifikasi permintaan pembelian sebelum masuk pengadaan. Role dan tingkatnya diatur di Pengaturan > Alur Persetujuan. Pemegang hak ini melihat semua permintaan, bukan hanya miliknya.',
    actions: {
      read: 'Melihat dan mengekspor daftar serta detail semua permintaan pembelian dan dokumen pengadaan dari semua pemohon ke Excel, CSV, atau PDF sesuai filter.',
      update:
        'Menyetujui tingkat verifikasi yang menunggu; persetujuan terakhir memasukkan permintaan ke pengadaan. Bisa mengembalikan permintaan ke pemohon dengan catatan.',
      delete: 'Membatalkan permintaan siapa pun yang belum menjadi PO.',
    },
    enabled: ['r', 'u', 'd'],
  },
  {
    menuId: MENU.PURCHASE_RECEIPT,
    name: 'Penerimaan Barang/Jasa',
    parentMenuId: MENU.PURCHASE,
    description:
      'Penerimaan barang (FPB) oleh gudang dan berita acara pekerjaan jasa (BAPP) oleh PIC jasa, atas PO/SPK yang sudah dikirim ke vendor. Penerimaan dijurnal sebagai hutang belum ditagih; BAPP dijurnal setelah disetujui.',
    actions: {
      create:
        'Mencatat FPB (qty diterima dan ditolak, surat jalan) atau mengajukan BAPP atas PO/SPK yang memang membutuhkan penerimaan.',
      read: 'Melihat daftar dan detail FPB/BAPP, serta mengekspor daftar dan detail penerimaan ke Excel, CSV, atau PDF dengan jumlah diterima dan ditolak terpisah per satuan.',
      update: 'Mengajukan ulang BAPP yang ditolak dan menambah lampiran (foto, surat jalan, berita acara).',
      delete: 'Membatalkan (void) FPB/BAPP yang belum difaktur; jurnal hutang belum ditagihnya dibalik.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.PURCHASE_RETURN,
    name: 'Retur Pembelian',
    parentMenuId: MENU.PURCHASE,
    description:
      'Pengembalian barang/jasa atas faktur vendor. Penyelesaiannya memotong hutang faktur, menjadi kredit vendor untuk faktur berikutnya, atau refund (vendor mengembalikan uang).',
    actions: {
      create: 'Membuat retur (draf) atas faktur yang sudah diverifikasi.',
      read: 'Melihat daftar dan detail retur pembelian.',
      update:
        'Mengubah retur draf, memposting retur (dijurnal sebagai debit note), dan mencatat refund dari vendor (kas/bank bertambah).',
      delete: 'Membatalkan (void) retur beserta refund-nya; jurnalnya dibalik.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.PURCHASE_PAYMENT_REQUEST,
    name: 'Payment Request',
    parentMenuId: MENU.PURCHASE,
    description:
      'Pengajuan pembayaran ke vendor oleh Accounting: uang muka (DP/CBD) atas PO, atau pelunasan satu atau beberapa faktur. Harus disetujui (menu Persetujuan Payment Request) sebelum kasir menerbitkan payment voucher.',
    actions: {
      create: 'Membuat payment request uang muka atau pelunasan faktur.',
      read: 'Melihat daftar dan detail payment request beserta status persetujuan dan pembayarannya; mengekspor daftar dan detail ke Excel, CSV, atau PDF dengan rincian PV dan ringkasan pengajuan, pembayaran aktual, sisa, serta penolakan.',
      update: 'Mengubah payment request draf atau ditolak dan mengajukannya untuk disetujui.',
      delete: 'Membatalkan payment request yang belum diterbitkan payment voucher-nya.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.PURCHASE_PAYMENT,
    name: 'Payment Voucher',
    parentMenuId: MENU.PURCHASE,
    description:
      'Pembayaran ke vendor oleh Finance atas payment request yang sudah disetujui; satu voucher boleh menggabungkan beberapa payment request vendor yang sama. Approval voucher dapat diaktifkan per site di Pengaturan > Alur Persetujuan.',
    actions: {
      create:
        'Membuat payment voucher dari payment request yang disetujui; menjadi draf bila approval PV aktif. Juga mengalokasikan uang muka dan kredit vendor ke faktur.',
      read: 'Melihat daftar dan detail payment voucher, mencetak serta mengekspor detailnya ke Excel, CSV, atau PDF, dan melihat saldo kredit vendor.',
      update:
        'Mengubah PV, mengajukan dan menerbitkannya bila approval PV aktif, mencatat pembayaran, serta mengunggah bukti bayar.',
      delete:
        'Membatalkan (void) payment voucher (jurnalnya dibalik, payment request kembali siap dibayar), kecuali voucher DP yang sudah dibayar; serta membatalkan alokasi kredit ke faktur.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.PURCHASE_ADVANCE_CANCEL,
    name: 'Pembatalan DP Pembelian',
    parentMenuId: MENU.PURCHASE,
    description: 'Membatalkan kewajiban uang muka pada PO/SPK sebelum dibayar, serta permintaan pembayaran DP lama.',
    actions: {
      delete:
        'Mengajukan pembatalan DP pada PO/SPK setelah faktur terkait dibatalkan, atau membatalkan payment request DP dan voucher lama yang belum dibayar.',
    },
    enabled: ['d'],
  },
  {
    menuId: MENU.PURCHASE_ADVANCE_CANCEL_APPROVAL,
    name: 'Persetujuan Pembatalan DP',
    parentMenuId: MENU.PURCHASE,
    description: 'Persetujuan pembatalan DP PO/SPK sebelum perubahan jadwal pembayaran berlaku. Default oleh Chief Finance.',
    actions: {
      read: 'Melihat pengajuan pembatalan DP dan alasan pada PO/SPK.',
      update: 'Menyetujui atau menolak pembatalan DP. DP baru dilepas setelah persetujuan akhir.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE_APPROVAL_PROC,
    name: 'Persetujuan Pengadaan',
    parentMenuId: MENU.PURCHASE,
    description:
      'Persetujuan hasil pengadaan (pemenang bidding atau vendor tunggal) sebelum PO/SPK dibuat. Siapa yang menyetujui diatur di Pengaturan > Alur Persetujuan. Bila pemisahan tugas aktif, pemohon tidak bisa menyetujui permintaannya sendiri.',
    actions: {
      read: 'Melihat pengadaan yang menunggu persetujuan beserta perbandingan penawarannya dan mengekspor detailnya ke Excel, CSV, atau PDF.',
      update:
        'Menyetujui atau menolak pengadaan. Setelah persetujuan terakhir PO/SPK dibuat otomatis; yang ditolak kembali ke Accounting untuk direvisi.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE_APPROVAL_REORDER,
    name: 'Persetujuan Pesan Ulang',
    parentMenuId: MENU.PURCHASE,
    description: 'Persetujuan pesan ulang PO/SPK. Tingkat dan peran diatur di Pengaturan > Alur Persetujuan.',
    actions: {
      read: 'Melihat pengajuan pesan ulang dan status persetujuannya.',
      update: 'Menyetujui atau menolak pesan ulang. PO/SPK berlaku setelah tingkat terakhir selesai.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE_APPROVAL_BAPP,
    name: 'Persetujuan BAPP',
    parentMenuId: MENU.PURCHASE,
    description:
      'Persetujuan berita acara pekerjaan jasa (BAPP) sebelum pekerjaan diakui dan bisa difaktur. Siapa yang menyetujui diatur di Pengaturan > Alur Persetujuan.',
    actions: {
      read: 'Melihat BAPP yang menunggu persetujuan.',
      update:
        'Menyetujui atau menolak BAPP. BAPP yang disetujui dijurnal sebagai hutang belum ditagih; yang ditolak kembali ke PIC jasa.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE_APPROVAL_PRICE,
    name: 'Persetujuan Perubahan Harga PO/SPK',
    parentMenuId: MENU.PURCHASE,
    description:
      'Persetujuan perubahan harga PO/SPK yang diminta saat pencatatan faktur vendor. Harga baru berlaku setelah disetujui; jurnal penyesuaian penerimaan yang belum ditagih dibuat otomatis.',
    actions: {
      read: 'Melihat permintaan perubahan harga PO/SPK yang menunggu persetujuan.',
      update: 'Menyetujui atau menolak perubahan harga PO/SPK.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE_APPROVAL_PAY,
    name: 'Persetujuan Payment Request',
    parentMenuId: MENU.PURCHASE,
    description:
      'Persetujuan payment request (uang muka atau pelunasan faktur) sebelum kasir membayar. Siapa yang menyetujui diatur di Pengaturan > Alur Persetujuan. Bila pemisahan tugas aktif, tidak bisa menyetujui payment request yang dibuat sendiri.',
    actions: {
      read: 'Melihat payment request yang menunggu persetujuan.',
      update: 'Menyetujui atau menolak payment request. Yang ditolak kembali ke Accounting untuk direvisi.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE_APPROVAL_PV,
    name: 'Persetujuan Payment Voucher',
    parentMenuId: MENU.PURCHASE_PAYMENT,
    description:
      'Persetujuan voucher pembayaran bila diaktifkan untuk site ini. Tingkat dan peran penyetuju diatur di Pengaturan > Alur Persetujuan.',
    actions: {
      read: 'Melihat voucher yang menunggu persetujuan.',
      update:
        'Menyetujui atau menolak voucher; penolakan mengembalikan tagihan ke payment request agar voucher baru bisa dibuat.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE_RETENTION_RELEASE,
    name: 'Pelepasan Retensi',
    parentMenuId: MENU.PURCHASE,
    description:
      'Pelepasan retensi: uang vendor yang ditahan di tiap termin sampai masa pemeliharaan selesai. Melepasnya membuat dokumen pelepasan di Tagihan Vendor (hutang retensi menjadi hutang usaha, dipotong PPh) yang lalu dibayar lewat payment request biasa.',
    actions: {
      create:
        'Melepas retensi sebuah PO/SPK yang masa pemeliharaannya sudah selesai: mengisi No. BAST akhir, tanggal, dan berkas, lalu membuat dokumen pelepasan beserta jurnalnya.',
    },
    enabled: ['c'],
  },
  {
    menuId: MENU.PURCHASE_REPORT,
    name: 'Laporan Pembelian',
    parentMenuId: MENU.PURCHASE,
    description:
      'Laporan hutang usaha per vendor beserta umur hutang (aging) dan saldo kredit vendor, serta ringkasan hutang di halaman ringkasan pembelian. Hanya untuk dilihat.',
    actions: { read: 'Melihat dan mengekspor laporan hutang per vendor, umur hutang, dan ringkasan hutang.' },
    enabled: ['r'],
  },
  {
    menuId: MENU.STOCK,
    name: 'Stok & Gudang',
    description:
      'Daftar gudang tempat barang disimpan. Stok per gudang akan mengikuti penerimaan barang, retur, dan penjualan; laporan, transfer, dan penyesuaian stok menyusul sebagai menu tersendiri.',
    actions: {
      create: 'Menambah gudang baru dan mengimpor gudang melalui pratinjau file.',
      read: 'Melihat daftar gudang, detail, stok per produk di gudang, nilai persediaan, riwayat perubahan, dan mengunduh template impor.',
      update:
        'Mengubah data gudang (nama, kode, alamat, penanggung jawab), menjadikannya gudang utama, mengatur stok minimum, dan menonaktifkan atau mengaktifkan gudang (hanya bila sudah kosong).',
      delete:
        'Menghapus gudang yang belum pernah dipakai (gudang default dan gudang yang sudah punya riwayat stok tidak bisa dihapus).',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.STOCK_CARD,
    name: 'Mutasi Stok',
    parentMenuId: MENU.STOCK,
    description:
      'Saldo stok per produk di setiap gudang, riwayat barang masuk dan keluar, dan kecocokan nilai persediaan dengan buku besar. Hanya untuk dilihat: stok berubah lewat dokumen (penerimaan barang, pindah barang, dan seterusnya), bukan dari sini.',
    actions: {
      read: 'Melihat saldo stok, riwayat mutasi, nilai persediaan, dan mengekspor datanya.',
    },
    enabled: ['r'],
  },
  {
    menuId: MENU.STOCK_TRANSFER,
    name: 'Pindah Barang',
    parentMenuId: MENU.STOCK,
    description:
      'Memindahkan stok dari satu gudang ke gudang lain. Nilai persediaan tidak berubah, jadi tidak ada jurnal. Pindah barang tidak bisa diedit; kesalahan dikoreksi dengan membatalkannya.',
    actions: {
      create: 'Membuat dokumen pindah barang antar gudang.',
      read: 'Melihat daftar dan detail dokumen pindah barang.',
      delete: 'Membatalkan (void) dokumen pindah barang; stok dikembalikan lewat mutasi pembalik.',
    },
    enabled: ['c', 'r', 'd'],
  },
  {
    menuId: MENU.STOCK_TRANSFER_APPROVAL,
    name: 'Persetujuan Pindah Barang',
    parentMenuId: MENU.STOCK_TRANSFER,
    description:
      'Persetujuan pindah barang antar gudang. Stok baru berpindah setelah disetujui. Role penyetuju diatur di Pengaturan > Alur Persetujuan. Bila pemisahan tugas aktif (Pengaturan > Umum), tidak bisa menyetujui pindah barang yang diajukan sendiri.',
    actions: {
      read: 'Melihat pindah barang yang menunggu persetujuan.',
      update: 'Menyetujui pindah barang (stok dipindahkan dan mutasi dicatat) atau menolaknya dengan alasan.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.STOCK_OPENING,
    name: 'Stok Awal',
    parentMenuId: MENU.STOCK,
    description: 'Mencatat barang yang sudah tersedia di tiap gudang sebelum aplikasi digunakan.',
    actions: {
      create: 'Mengajukan stok awal manual atau dari Excel dan CSV.',
      read: 'Melihat dokumen, harga dan template stok awal.',
      delete: 'Menarik pengajuan atau membalik stok awal yang belum terpakai.',
    },
    enabled: ['c', 'r', 'd'],
  },
  {
    menuId: MENU.STOCK_OPENING_APPROVAL,
    name: 'Persetujuan Stok Awal',
    parentMenuId: MENU.STOCK_OPENING,
    description: 'Memutuskan pengajuan stok awal dan pembukuan persediaan.',
    actions: { update: 'Menyetujui stok dan jurnal atau menolak dengan alasan.' },
    enabled: ['u'],
  },
  {
    menuId: MENU.STOCK_VALUE,
    name: 'Nilai Persediaan',
    parentMenuId: MENU.STOCK,
    description:
      'Melihat nilai uang dari stok: harga rata-rata, nilai persediaan per produk dan per gudang, serta nilai setiap mutasi. Tanpa hak ini pengguna tetap bisa melihat jumlah (qty) barang, tetapi tidak melihat angka rupiahnya. Biasanya Accounting dan pimpinan.',
    actions: {
      read: 'Melihat harga rata-rata, nilai persediaan, dan nilai mutasi stok di menu Gudang, Mutasi Stok, dan Produk.',
    },
    enabled: ['r'],
  },
  {
    menuId: MENU.STOCK_OPNAME,
    name: 'Stok Opname',
    parentMenuId: MENU.STOCK,
    description:
      'Menghitung fisik barang di satu gudang. Petugas gudang membuat opname, memulai hitungan, dan mengisi jumlah hitung tanpa melihat saldo buku (hitung buta). Selisih, harga, dan nilainya dilihat lewat menu Review Stok Opname.',
    actions: {
      create: 'Membuat opname dan memulai hitungan (saldo buku dibekukan, gudang dikunci).',
      read: 'Melihat daftar opname dan lembar hitung (tanpa saldo buku, selisih, dan nilai).',
      update: 'Mengisi jumlah hitung, menandai hitung ulang, dan menambah produk yang ditemukan.',
      delete: 'Menghapus draf opname.',
    },
    enabled: ['c', 'r', 'u', 'd'],
  },
  {
    menuId: MENU.STOCK_OPNAME_REVIEW,
    name: 'Review Stok Opname',
    parentMenuId: MENU.STOCK,
    description:
      'Melihat saldo buku, selisih, harga, dan nilai opname, mengisi alasan selisih, mengirim opname untuk persetujuan, dan membatalkannya (termasuk opname yang sudah diposting). Biasanya Accounting.',
    actions: {
      read: 'Melihat saldo buku, selisih, harga, nilai, ringkasan selisih, dan pratinjau jurnal.',
      update:
        'Mengisi alasan dan catatan selisih, mengisi harga produk yang belum punya harga, dan mengirim opname untuk persetujuan.',
      delete: 'Membatalkan opname. Opname yang sudah diposting dibalik dengan mutasi dan jurnal pembalik.',
    },
    enabled: ['r', 'u', 'd'],
  },
  {
    menuId: MENU.STOCK_OPNAME_APPROVAL,
    name: 'Persetujuan Stok Opname',
    parentMenuId: MENU.STOCK,
    description:
      'Menyetujui atau menolak opname yang menunggu persetujuan. Setuju langsung memposting mutasi penyesuaian dan jurnalnya. Biasanya Building Manager.',
    actions: {
      read: 'Melihat opname yang menunggu persetujuan beserta selisih dan nilainya.',
      update: 'Menyetujui dan memposting opname, atau menolaknya dengan alasan.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.ASSET,
    name: 'Asset',
    description:
      'Aset tetap beserta nilai buku, akumulasi penyusutan, dan jadwal penyusutan. Aset masuk dari proapps berstatus pending; di sini akun (COA) dan penyusutan ditetapkan untuk mengaktifkannya.',
    actions: {
      read: 'Melihat daftar aset tetap, ringkasan nilai buku, detail aset, jadwal penyusutan, dan jurnalnya.',
      create: 'Menambah aset tetap baru dari sini (aset ikut dibuat di proapps untuk perawatan).',
      delete:
        'Menghapus aset yang salah input dan belum punya kegiatan (aset pending, atau aktif yang baru punya jurnal perolehan, yang dibatalkan dengan jurnal pembalik). Aset yang sudah punya jurnal penyusutan, pelepasan, atau berita acara tidak bisa dihapus.',
      update:
        'Mengubah aset, mengaktifkan aset pending (memilih akun COA dan penyusutan, membuat jurnal perolehan), dan membukukan penyusutan bulanan (jurnal beban dan akumulasi penyusutan). Mengajukan pelepasan aset ada di menu Pengajuan Berita Acara Aset.',
    },
    enabled: ['c', 'r', 'u', 'd'],
  },
  {
    menuId: MENU.ASSET_WRITE_OFF,
    name: 'Pengajuan Berita Acara Aset',
    parentMenuId: MENU.ASSET,
    description:
      'Siapa yang boleh mengajukan pelepasan aset: dijual, dimusnahkan, rusak berat, atau hilang. Pengaju dapat membuat BA di ProApps atau mengunggah BA perusahaan yang sudah ditandatangani. Aset tidak bisa dilepas tanpa berita acara yang disetujui.',
    actions: {
      read: 'Melihat daftar dan detail berita acara aset dan mengunduh PDF-nya.',
      create:
        'Mengajukan berita acara pelepasan aset dengan tanda tangan di ProApps atau dokumen perusahaan, dan menambah bukti selama berita acara menunggu persetujuan. Aset tetap aktif sampai persetujuan terakhir.',
      delete: 'Membatalkan berita acara milik sendiri selama masih menunggu persetujuan.',
    },
    enabled: ['c', 'r', 'd'],
  },
  {
    menuId: MENU.ASSET_WRITE_OFF_APPROVAL,
    name: 'Persetujuan Berita Acara Aset',
    parentMenuId: MENU.ASSET,
    description:
      'Persetujuan berita acara pelepasan aset oleh Chief Finance lalu Building Manager. Untuk BA ProApps, penyetuju menandatangani di aplikasi; untuk BA perusahaan, penyetuju memverifikasi berkas. Aset dilepas dan jurnal dibuat sesudah persetujuan terakhir. Pengaju biasa tidak bisa menyetujui BA sendiri; Super Admin bisa menyetujui kedua tingkat.',
    actions: {
      read: 'Melihat berita acara aset yang menunggu persetujuan.',
      update: 'Menandatangani atau memverifikasi dan menyetujui berita acara sesuai giliran, atau menolaknya dengan alasan.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.EXPENSE,
    name: 'Biaya',
    description:
      'Pencatatan biaya operasional di luar pembelian barang dagangan, misalnya listrik, internet, atau gaji: dibayar langsung dari kas/bank, atau dicatat dulu sebagai hutang lalu dibayar belakangan. Biaya menunggu persetujuan lebih dulu (Pengaturan > Alur Persetujuan); setelah disetujui otomatis dijurnal ke akun biaya. Sub menu Pembayaran Biaya mengatur siapa yang boleh mengeluarkan uang untuk biaya yang dibayar nanti.',
    actions: {
      create:
        'Membuat biaya baru dan mengimpor Excel/CSV sebagai draf. Draf belum menambah hutang atau jurnal. Setelah diajukan dan disetujui, biaya dibukukan ke kas/bank atau hutang sesuai status pembayaran.',
      read: 'Melihat daftar dan detail biaya termasuk draf, mengunduh template impor dengan referensi site terbaru, serta mengekspor hasil filter daftar dan detail ke PDF, Excel, atau CSV.',
      update:
        'Melengkapi draf dan biaya yang dikembalikan, mengubah rinciannya, melampirkan bukti tagihan, dan mengajukan untuk verifikasi. Bukti tagihan wajib sebelum pengajuan. Nominal dan akun tidak bisa diubah setelah diajukan.',
      delete:
        'Membatalkan (void) biaya: biaya yang masih menunggu persetujuan ditarik kembali, biaya yang sudah dijurnal jurnalnya dibalik. Biaya yang sudah ada pembayarannya harus dibatalkan pembayarannya lebih dulu.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.EXPENSE_PAYMENT,
    name: 'Pembayaran Biaya',
    parentMenuId: MENU.EXPENSE,
    description:
      'Pembayaran biaya yang dicatat sebagai bayar nanti: uang keluar dari kas/bank untuk melunasi seluruh atau sebagian biaya. Dipisah dari menu Biaya karena menggerakkan uang.',
    actions: {
      create:
        'Mencatat pembayaran biaya yang belum lunas, penuh atau sebagian (kas/bank berkurang, hutang usaha berkurang, dijurnal otomatis).',
      read: 'Melihat daftar pembayaran biaya.',
      delete: 'Membatalkan (void) pembayaran biaya: jurnalnya dibalik dan biayanya kembali belum lunas.',
    },
    enabled: ['c', 'r', 'd'],
  },
  {
    menuId: MENU.EXPENSE_APPROVAL,
    name: 'Persetujuan Biaya',
    parentMenuId: MENU.EXPENSE,
    description:
      'Persetujuan biaya sebelum dibukukan. Biaya yang baru dicatat menunggu persetujuan dan belum dijurnal. Role penyetuju dan batas nominalnya diatur di Pengaturan > Alur Persetujuan. Bila pemisahan tugas aktif (Pengaturan > Umum), tidak bisa menyetujui biaya yang dicatat sendiri.',
    actions: {
      read: 'Melihat biaya yang menunggu persetujuan dan mengekspor daftar serta detailnya ke PDF, Excel, atau CSV.',
      update: 'Menyetujui biaya (biaya dijurnal dan dibukukan) atau menolaknya dengan alasan.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.EXPENSE_REPORT,
    name: 'Laporan Biaya',
    parentMenuId: MENU.EXPENSE,
    description:
      'Laporan biaya per kategori akun dan periode (bulan, kuartal, atau tahun). Hanya menghitung biaya yang sudah disetujui dan dibukukan, tanpa biaya yang dibatalkan.',
    actions: {
      read: 'Melihat laporan biaya per kategori dan periode.',
    },
    enabled: ['r'],
  },
];

const migrate = async () => {
  console.log('Start migration `menu`');
  try {
    // Collect all menuId values from the data array
    // ------------------------------------------------------------------
    const menuIdsInData = data.map(fieldMap('menuId'));
    // ------------------------------------------------------------------
    // Update or insert documents based on the provided data
    // ------------------------------------------------------------------
    for (const dt of data) {
      const f = { menuId: dt.menuId };
      const eMenu = await Menu.findOne(f);

      // ------------------------------------------------------------------
      if (eMenu) {
        await Menu.updateOne(f, dt);
        if (config.migration.log) console.log('Update menu:', eMenu.menuId);
      } else {
        const nMenu = new Menu(dt);
        await nMenu.save();
        if (config.migration.log) console.log('New menu:', nMenu.menuId);
      }
      // ------------------------------------------------------------------
    }
    // ------------------------------------------------------------------
    // Find and remove documents that are not in the provided data
    // ------------------------------------------------------------------
    const deleteResult = await Menu.deleteMany({ menuId: { $nin: menuIdsInData } });
    // ------------------------------------------------------------------
    if (deleteResult.deletedCount > 0) {
      if (config.migration.log) console.log('Removed menus not in data:', deleteResult.deletedCount);
    } else {
      if (config.migration.log) console.log('No menus to remove; all menus are up-to-date with the provided data.');
    }
    // ------------------------------------------------------------------
  } catch (e) {
    if (config.migration.log) console.error('Error migrating `menu`:', e);
  }
  console.log('End migration `menu`');
};
module.exports = { migrate, data };
