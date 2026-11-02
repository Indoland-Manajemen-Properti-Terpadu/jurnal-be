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
      'Pembukuan inti: jurnal, daftar akun (Chart of Accounts), periode akuntansi, rekonsiliasi bank, dan laporan Buku Besar.',
    actions: {
      create:
        'Membuat jurnal manual dan import jurnal; membuat akun, import akun, mengisi saldo awal, dan reset akun; membuat periode akuntansi; import bank statement dan menyimpan pemetaan kas.',
      read: 'Melihat jurnal beserta audit log jurnal, daftar akun, periode akuntansi, bank statement, dan laporan Buku Besar (termasuk export PDF/Excel/CSV).',
      update: 'Mengubah atau mengarsipkan akun, mengubah periode akuntansi, dan mencocokkan rekonsiliasi bank.',
      delete: 'Membatalkan (void) jurnal, menghapus akun, dan menghapus periode akuntansi.',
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
    menuId: MENU.SALES,
    name: 'Sales',
    description: 'Penjualan: invoice, pembayaran, kwitansi, dan piutang per customer.',
    actions: {
      create: 'Membuat invoice dan mencatat pembayaran invoice.',
      read: 'Melihat daftar dan detail invoice, pembayaran, kwitansi, mencetak invoice, serta piutang per customer.',
      update:
        'Mengubah invoice: edit invoice, denda keterlambatan, penyesuaian (adjustment), serta menambah atau menghapus item.',
      delete: 'Menghapus invoice dan membatalkan pembayaran.',
    },
    enabled: allEnabled,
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
        'Mengubah semua pengaturan tersebut, termasuk pengaturan umum apakah aplikasi dipakai untuk property management (menentukan persetujuan opname dan reimbursement kas kecil).',
      delete: 'Menghapus tag, termin pembayaran, metode pembayaran, dan format nomor.',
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
    name: 'Persetujuan Kas Kecil',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Persetujuan Finance atas voucher dan kasbon, serta opname dan reimbursement bila aplikasi tidak dipakai untuk property management (Pengaturan > Umum). Untuk property management, opname dan reimbursement disetujui lewat menu Persetujuan Building Manager dan Chief Finance. Tidak bisa menyetujui dokumen yang dibuat sendiri (pemisahan tugas).',
    actions: {
      read: 'Melihat voucher, kasbon, opname, dan reimbursement yang menunggu persetujuan.',
      update:
        'Menyetujui atau menolak voucher di atas batas dan pengajuan kasbon; menyetujui atau menolak opname dan reimbursement bila aplikasi tidak dipakai untuk property management; mengisi atau mengoreksi akun beban pertanggungjawaban kasbon; memverifikasi atau mengembalikan pertanggungjawaban kasbon (verifikasi Finance).',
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
    name: 'Persetujuan Building Manager',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Khusus property management (Pengaturan > Umum): persetujuan tahap pertama untuk opname kas dan reimbursement (top-up) kas kecil, sebelum Chief Finance. Tidak bisa menyetujui dokumen yang dibuat atau dihitung sendiri.',
    actions: {
      read: 'Melihat opname dan reimbursement yang menunggu persetujuan.',
      update: 'Menyetujui atau menolak opname kas dan reimbursement pada tahap Building Manager.',
    },
    enabled: ['r', 'u'],
  },
  {
    menuId: MENU.PETTY_CASH_APPROVAL_CF,
    name: 'Persetujuan Chief Finance',
    parentMenuId: MENU.PETTY_CASH,
    description:
      'Khusus property management (Pengaturan > Umum): persetujuan tahap akhir untuk opname kas dan reimbursement (top-up) kas kecil, setelah Building Manager. Harus orang yang berbeda dari penyetuju Building Manager.',
    actions: {
      read: 'Melihat opname dan reimbursement yang menunggu persetujuan.',
      update:
        'Menyetujui atau menolak opname kas dan reimbursement pada tahap Chief Finance. Opname yang disetujui di tahap ini menyesuaikan buku kas; reimbursement siap diterima dananya.',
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
