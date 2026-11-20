/* eslint-disable no-lonely-if */
/* eslint-disable no-unused-vars */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-console */
/* eslint-disable no-restricted-syntax */
const config = require('../../config/config');
const { MENU } = require('../../constant/roles');
const { fieldMap } = require('../../utils/arrayMap');
const { Menu } = require('../index');

const allEnabled = ['c', 'r', 'u', 'd'];

/**
 * Menu catalog = the permissions that exist. Only add a menu when an endpoint enforces it,
 * and always describe it: `description` and `actions` are shown to admins in the role matrix.
 * Do not reorder or reuse `menuId` values; existing roles reference them.
 */
const data = [
  {
    menuId: MENU.GENLEDGER,
    name: 'General Ledger',
    description:
      'Pembukuan inti: jurnal, daftar akun (Chart of Accounts), rekonsiliasi bank, dan laporan Buku Besar. Lock Period dan Tutup Buku ada di menu sendiri.',
    actions: {
      create:
        'Membuat jurnal manual dan import jurnal; membuat akun, import akun, mengisi saldo awal, dan reset akun; import bank statement dan menyimpan pemetaan kas.',
      read: 'Melihat jurnal beserta audit log jurnal, daftar akun, bank statement, dan laporan Buku Besar; juga mengekspor daftar jurnal dan Buku Besar ke PDF/Excel/CSV.',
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
    actions: { read: 'Melihat laporan Balance Sheet.' },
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
      read:
        'Melihat daftar dan detail retur (termasuk riwayat aktivitas), ringkasan retur dan saldo kredit pelanggan, serta mengunduh PDF retur.',
      update:
        'Mengubah retur draf dan menerbitkan retur (membuat jurnal pembalik dan mengurangi tagihan faktur atau menambah saldo kredit pelanggan).',
      delete: 'Membatalkan retur, termasuk membalik jurnal retur yang sudah terbit.',
    },
    enabled: allEnabled,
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
      create: 'Menambah produk, kategori produk, satuan, dan pajak.',
      read: 'Melihat daftar dan detail produk, kategori, satuan, dan pajak.',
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
    },
    enabled: ['c', 'r'],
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
    name: 'Purchase',
    description:
      'Pembelian dari permintaan sampai tagihan: purchase request (PR/FPPBJ) dengan penawaran vendor, purchase order (PO), penerimaan barang/jasa (dicatat sebagai hutang belum ditagih), dan tagihan vendor (hutang usaha), serta retur pembelian (debit note). Pembayaran, uang muka, persetujuan, dan laporan diatur di sub menu masing-masing.',
    actions: {
      create:
        'Membuat dan mengajukan PR, PO, dan tagihan vendor; memilih vendor dari penawaran; mengubah PR menjadi PO; mencatat penerimaan barang/jasa (otomatis dijurnal: beban atau persediaan didebit, hutang belum ditagih dikredit); membuat retur pembelian atas tagihan yang sudah diverifikasi.',
      read: 'Melihat daftar dan detail PR, PO, penerimaan, tagihan vendor, dan retur pembelian, serta mencetak PO.',
      update:
        'Mengubah dokumen yang masih draft atau ditolak, mengajukan ulang, dan memverifikasi tagihan vendor (verifikasi AP: tagihan dijurnal ke hutang usaha dan hutang belum ditagih dari penerimaan dilunasi; bila pemisahan tugas aktif, verifikator harus orang lain dari pembuat tagihan), serta memposting retur pembelian (dijurnal sebagai debit note).',
      delete:
        'Membatalkan PR, membatalkan (void) PO, penerimaan, dan tagihan vendor. Void penerimaan, tagihan, dan retur membalik jurnalnya; void tagihan tidak bisa dilakukan jika sudah ada pembayaran, retur, atau alokasi kredit.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.PURCHASE_PAYMENT,
    name: 'Pembayaran Pembelian',
    parentMenuId: MENU.PURCHASE,
    description:
      'Payment voucher untuk membayar tagihan vendor atau memberi uang muka pembelian, serta mengalokasikan uang muka dan kredit retur ke tagihan. Pengajuan harus disetujui lebih dulu (menu Persetujuan Pembayaran) sebelum uang keluar dan dijurnal.',
    actions: {
      create:
        'Membuat dan mengajukan payment voucher untuk tagihan vendor yang sudah diverifikasi atau uang muka ke vendor; mengalokasikan uang muka dan kredit retur ke tagihan vendor.',
      read: 'Melihat daftar dan detail payment voucher, serta mencetaknya.',
      update:
        'Mengubah voucher yang masih draft atau ditolak, dan menerbitkan voucher yang sudah disetujui sehingga kas/bank keluar dan hutang usaha (atau uang muka) berubah (dijurnal otomatis). Bila pemisahan tugas aktif, penerbit harus orang lain dari pembuat voucher.',
      delete:
        'Membatalkan (void) payment voucher dan uang muka (jurnalnya dibalik, tagihan kembali terhutang), serta membatalkan alokasi kredit ke tagihan.',
    },
    enabled: allEnabled,
  },
  {
    menuId: MENU.PURCHASE_APPROVAL_PR,
    name: 'Persetujuan PR',
    parentMenuId: MENU.PURCHASE,
    description:
      'Persetujuan purchase request (PR/FPPBJ). Bila pemisahan tugas aktif (Pengaturan > Umum), tidak bisa menyetujui PR yang dibuat sendiri.',
    actions: {
      read: 'Melihat PR yang menunggu persetujuan.',
      update: 'Menyetujui atau menolak PR. PR yang ditolak kembali ke pembuat untuk direvisi.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE_APPROVAL_PO,
    name: 'Persetujuan PO',
    parentMenuId: MENU.PURCHASE,
    description:
      'Persetujuan purchase order (PO) sebelum dikirim ke vendor dan sebelum barang/jasa bisa diterima. Bila pemisahan tugas aktif (Pengaturan > Umum), tidak bisa menyetujui PO yang dibuat sendiri.',
    actions: {
      read: 'Melihat PO yang menunggu persetujuan.',
      update: 'Menyetujui atau menolak PO. PO yang ditolak kembali ke pembuat untuk direvisi.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE_APPROVAL_PAY,
    name: 'Persetujuan Pembayaran',
    parentMenuId: MENU.PURCHASE,
    description:
      'Persetujuan pembayaran ke vendor (payment voucher) sebelum uang keluar. Bila pemisahan tugas aktif (Pengaturan > Umum), tidak bisa menyetujui voucher yang dibuat sendiri.',
    actions: {
      read: 'Melihat payment voucher yang menunggu persetujuan.',
      update: 'Menyetujui atau menolak pembayaran ke vendor. Voucher yang ditolak kembali ke pembuat untuk direvisi.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PURCHASE_REPORT,
    name: 'Laporan Pembelian',
    parentMenuId: MENU.PURCHASE,
    description: 'Laporan hutang usaha per vendor beserta umur hutang (aging). Hanya untuk dilihat.',
    actions: { read: 'Melihat dan mengekspor laporan hutang per vendor dan umur hutang.' },
    enabled: ['r'],
  },
  {
    menuId: MENU.STOCK,
    name: 'Stok & Gudang',
    description:
      'Daftar gudang tempat barang disimpan. Stok per gudang akan mengikuti penerimaan barang, retur, dan penjualan; laporan, transfer, dan penyesuaian stok menyusul sebagai menu tersendiri.',
    actions: {
      create: 'Menambah gudang baru.',
      read: 'Melihat daftar gudang, detail, stok per produk di gudang, nilai persediaan, dan riwayat perubahannya.',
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
      'Siapa yang boleh mengajukan pelepasan aset: dijual, dibuang, habis disusutkan, rusak berat, atau hilang. Aset tidak bisa dilepas tanpa berita acara yang disetujui (lihat menu Persetujuan Berita Acara Aset). Pengaju mengunggah tanda tangan dan bukti pendukung.',
    actions: {
      read: 'Melihat daftar dan detail berita acara aset dan mengunduh PDF-nya.',
      create:
        'Mengajukan berita acara pelepasan aset beserta tanda tangan dan bukti pendukung, dan menambah bukti selama berita acara menunggu persetujuan. Aset tetap aktif sampai berita acara disetujui.',
    },
    enabled: ['c', 'r'],
  },
  {
    menuId: MENU.ASSET_WRITE_OFF_APPROVAL,
    name: 'Persetujuan Berita Acara Aset',
    parentMenuId: MENU.ASSET,
    description:
      'Persetujuan berita acara pelepasan aset (dijual, dibuang, habis disusutkan, rusak berat, atau hilang). Saat disetujui, aset dilepas dan jurnalnya dibukukan. Role penyetuju diatur di Pengaturan > Alur Persetujuan. Bila pemisahan tugas aktif (Pengaturan > Umum), tidak bisa menyetujui berita acara yang diajukan sendiri.',
    actions: {
      read: 'Melihat berita acara aset yang menunggu persetujuan.',
      update:
        'Menyetujui berita acara (aset dilepas dan jurnal pelepasan atau penjualan dibukukan) atau menolaknya dengan alasan.',
    },
    enabled: ['r', 'u'],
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
