const { MENU } = require('../../constant/roles');

module.exports = [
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
];
