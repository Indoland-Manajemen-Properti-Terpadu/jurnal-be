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
      read: 'Melihat daftar dan detail kontak, grup kontak, serta export dan template import kontak.',
      update: 'Mengubah kontak dan grup kontak.',
      delete: 'Menghapus grup kontak dan mengarsipkan kontak.',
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
      update: 'Mengubah semua pengaturan tersebut.',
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
