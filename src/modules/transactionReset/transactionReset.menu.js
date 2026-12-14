const { MENU } = require('../../constant/roles');

// Shared by the catalog migration and the targeted deployment sync (no model imports).
module.exports = [
  {
    menuId: MENU.SETTING_SITE_RESET,
    name: 'Reset Penuh Site',
    parentMenuId: MENU.SETTING,
    description:
      'Mengembalikan site aktif seperti baru dibuat: menghapus transaksi dan seluruh master, user lain, serta role custom, lalu membuat ulang data bawaan. Identitas site dan superadmin pelaksana tetap ada. Hanya Super Admin bawaan site atau akun superadmin legacy yang dapat menjalankannya.',
    actions: {
      delete:
        'Menghapus permanen transaksi, akun, kontak, produk, profil, pengaturan, user lain, dan role custom pada site aktif lalu membuat ulang COA dan master bawaan. Tidak dapat dibatalkan.',
    },
    enabled: ['d'],
  },
  {
    menuId: MENU.SETTING_TRANSACTION_RESET,
    name: 'Reset Transaksi Site',
    parentMenuId: MENU.SETTING,
    description:
      'Menghapus permanen seluruh transaksi dan saldo awal site yang sedang dipakai, serta mengembalikan saldo akun ke nol. Data master dan hak akses tetap disimpan. Hanya Super Admin bawaan site atau akun superadmin legacy yang dapat menjalankannya meskipun role lain diberi hak ini.',
    actions: {
      delete:
        'Mereset seluruh transaksi site: pembelian, penjualan, biaya, jurnal, pending changes, aset, anggaran, saldo awal, stok, kas kecil, rekonsiliasi, tutup buku, dan notifikasi. Tidak dapat dibatalkan.',
    },
    enabled: ['d'],
  },
];
