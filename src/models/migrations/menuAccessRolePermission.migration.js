/* eslint-disable no-lonely-if */
/* eslint-disable no-unused-vars */
/* eslint-disable no-restricted-syntax */
/* eslint-disable no-empty */
/* eslint-disable no-console */
/* eslint-disable import/no-extraneous-dependencies */
/* eslint-disable no-await-in-loop */
const _ = require('lodash');
const { MenuAccessRolePermission, AccessRole, Menu } = require('../index');
const menuMigration = require('./menu.migration');
const { fieldMap } = require('../../utils/arrayMap');
const { ACCESS_METHOD, ACCESS_ROLE_DEFAULT, MENU } = require('../../constant/roles');
const config = require('../../config/config');

const tr = true;

const allTrue = {
  create: tr,
  read: tr,
  update: tr,
  delete: tr,
};

/**
 * Default (shared) roles. Rights are defined in `dataPermission` below, in the same order.
 * Roles for features that do not exist yet (bank, purchase, cost, production, ...) keep no rights.
 */
const dataAccessRole = [
  {
    name: ACCESS_ROLE_DEFAULT.SUPERADMIN,
    isDefault: true,
    description: `Akses penuh ke semua fitur, termasuk mengelola user dan role.
• Mengundang user baru dan memberi role
• Melihat dan mengubah semua data transaksi
• Mengubah pengaturan aplikasi
• Mereset permanen seluruh transaksi atau mengembalikan site ke kondisi awal (hanya user ber-role superadmin)`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.ADMIN,
    isDefault: true,
    description: `Mengelola pengaturan aplikasi, user, role, dan approval. Tidak punya akses ke data transaksi.
• Hanya bisa memberi role yang hak aksesnya tidak melebihi hak sendiri`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.ACCOUNTANT,
    isDefault: true,
    description: `Mengajukan dan membatalkan stok awal per gudang. Mengelola pembukuan (jurnal, akun, rekonsiliasi, laporan), penjualan, pembelian, biaya (mencatat, membayar, membatalkan, laporan), dan kas kecil.
• Lock Period dan Tutup Buku: bisa membuat dan mengubah, tapi tidak bisa membuka kembali (reopen) Tutup Buku; itu hak Super Admin
• Pembelian: memverifikasi permintaan (FPPBJ), pengadaan (penawaran dan pemenang), PO/SPK, faktur, pelepasan retensi, payment request, retur, dan laporan hutang. Penerimaan dicatat Gudang/PIC jasa dan pembayaran oleh kasir; persetujuan diatur di Pengaturan > Alur Persetujuan
• Kas kecil: membentuk dan menutup dana, kontrol blokir kasbon. Default menyetujui voucher dan kasbon serta verifikasi Finance kasbon; opname dan reimbursement default oleh Building Manager lalu Chief Finance (semua diatur di Pengaturan > Alur Persetujuan)
• Mengatur cakupan akun kas/kliring dan pemetaan penerimaan, pembayaran, serta penyesuaian nonkas laporan arus kas
• Persetujuan retur penjualan ditentukan oleh Pengaturan > Alur Persetujuan
• Tidak bisa menyetujui dokumen yang dibuat sendiri`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.BANKER,
    isDefault: true,
    description:
      'Kasir: mencatat dana reimbursement kas kecil diterima dan membayar payment request pembelian yang sudah disetujui (payment voucher). Membayar biaya yang dicatat sebagai bayar nanti. Bisa mengajukan permintaan pembelian. Fitur Bank & Cash lainnya belum tersedia.',
  },
  {
    name: ACCESS_ROLE_DEFAULT.REC_CLERK,
    isDefault: true,
    description:
      'Mengelola penjualan (invoice dan pembayaran), laporan umur piutang, kontak, dan produk. Bisa mengajukan kasbon dan permintaan pembelian.',
  },
  {
    name: ACCESS_ROLE_DEFAULT.PAY_CLERK,
    isDefault: true,
    description: `Menyiapkan dokumen pembelian (verifikasi permintaan, pengadaan, PO/SPK, faktur, payment request, retur), laporan umur hutang, kontak, dan produk. Bisa mengajukan kasbon.
• Tidak bisa menyetujui pengadaan, BAPP, atau payment request, tidak bisa melepas retensi, dan tidak bisa membatalkan dokumen pembelian`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.EXP_CLERK,
    isDefault: true,
    description: `Mengelola kontak dan menjalankan kas kecil sebagai custodian.
• Kas kecil: membuat voucher, opname, mengajukan reimbursement, menyerahkan dan memeriksa kasbon
• Biaya: mengajukan biaya dan melihat pembayarannya (persetujuan diatur di Pengaturan > Alur Persetujuan; membayar dan membatalkan biaya oleh Accountant atau Banker)
• Bisa mengajukan permintaan pembelian`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.WAREHOUSING,
    isDefault: true,
    description: `Mengelola produk, kategori, satuan, pajak, dan gudang. Bisa mengajukan kasbon dan permintaan pembelian.
• Pembelian (Gudang / PIC jasa): mencatat penerimaan barang (FPB) dan mengajukan BAPP atas PO/SPK, serta membuat retur pembelian`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.PRODUCTION,
    isDefault: true,
    description: 'Bisa mengajukan kasbon dan permintaan pembelian. Fitur Production belum tersedia.',
  },
  {
    name: ACCESS_ROLE_DEFAULT.BUILDING_MANAGER,
    isDefault: true,
    description: `Menyetujui atau menolak stok awal per gudang. Default menyetujui opname kas dan reimbursement (top-up) kas kecil di tingkat pertama (diatur di Pengaturan > Alur Persetujuan).
• Default menyetujui pengadaan, perubahan harga PO/SPK, BAPP, dan payment request pembelian di tingkat akhir, setelah Chief Finance (diatur di Pengaturan > Alur Persetujuan)
• Stok: menyetujui stok opname, melihat Gudang, Mutasi Stok, dan nilai stok (hanya baca)
• Bisa mengajukan kasbon dan permintaan pembelian`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.CHIEF_FINANCE,
    isDefault: true,
    description: `Mengajukan dan membatalkan stok awal per gudang. Default menyetujui opname kas dan reimbursement (top-up) kas kecil di tingkat akhir, setelah Building Manager (diatur di Pengaturan > Alur Persetujuan).
• Default menyetujui pengadaan, perubahan harga PO/SPK, pembatalan DP, BAPP, dan payment request pembelian (diatur di Pengaturan > Alur Persetujuan), serta melihat laporan hutang dan piutang termasuk laporan umur per tanggal
• Default menyetujui biaya sebelum dibukukan (diatur di Pengaturan > Alur Persetujuan) dan melihat laporan biaya
• Bisa mengajukan kasbon dan permintaan pembelian`,
  },
];

// `c`, `r`, `u`, `d` letters of `Menu.enabled` -> right names
const shortOf = { create: 'c', read: 'r', update: 'u', delete: 'd' };

/**
 * Keep only the rights a menu supports (`Menu.enabled`), e.g. a read-only report never gets `create`.
 */
const maskByEnabled = (rights, enabled = []) =>
  _.mapValues(_.pick(rights, Object.keys(shortOf)), (value, right) => !!value && enabled.includes(shortOf[right]));

const setCRUD =
  (array) =>
  ({ menuId, parentMenuId, enabled }) => {
    if (
      [MENU.SALES_RETURN_APPROVAL, MENU.STOCK_OPENING, MENU.STOCK_OPENING_APPROVAL].includes(menuId) &&
      !array.some((entry) => entry.menuId === menuId)
    ) {
      return { menuId, create: false, read: false, update: false, delete: false };
    }
    // a sub menu inherits the rights of its parent unless it is listed itself
    const found = array.findLast(
      ({ menuId: _m, parentMenuId: _p }) => (!!_m && _m === menuId) || (!!_p && _p === parentMenuId)
    );
    const { menuId: _m, parentMenuId: _p, ...rights } = found || {};
    return { menuId, ...maskByEnabled(rights, enabled) };
  };

// every staff role may request a cash advance (kasbon); approving and paying it out are separate menus
const advanceRequester = { menuId: MENU.PETTY_CASH_ADVANCE, ...allTrue };

// every staff role may request a purchase (FPPBJ) and sees its own requests; verifying them is a separate menu
const purchaseRequester = { menuId: MENU.PURCHASE_FPPBJ, ...allTrue };

// who approves a procurement, a BAPP or a payment request is set in Settings > Alur Persetujuan, which gives the
// approval menus to the chosen roles (a sub menu would otherwise inherit the parent's rights)
const noPurchaseApprovals = [
  { menuId: MENU.PURCHASE_APPROVAL_PROC },
  { menuId: MENU.PURCHASE_APPROVAL_REORDER },
  { menuId: MENU.PURCHASE_APPROVAL_BAPP },
  { menuId: MENU.PURCHASE_APPROVAL_PRICE },
  { menuId: MENU.PURCHASE_APPROVAL_PAY },
  { menuId: MENU.PURCHASE_APPROVAL_PV },
  { menuId: MENU.PURCHASE_ADVANCE_CANCEL_APPROVAL },
];

const dataPermission = [
  // 0 - Super Admin
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.GENLEDGER, parentMenuId: MENU.GENLEDGER, ...allTrue },
      { menuId: MENU.SALES, parentMenuId: MENU.SALES, ...allTrue },
      { menuId: MENU.SALES_RETURN_APPROVAL, read: tr, update: tr },
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
      { menuId: MENU.SETTING, parentMenuId: MENU.SETTING, ...allTrue },
      { menuId: MENU.PETTY_CASH, parentMenuId: MENU.PETTY_CASH, ...allTrue },
      { menuId: MENU.PURCHASE, parentMenuId: MENU.PURCHASE, ...allTrue },
      { menuId: MENU.EXPENSE, parentMenuId: MENU.EXPENSE, ...allTrue },
      { menuId: MENU.BUDGET, create: tr, read: tr, update: tr },
      { menuId: MENU.BUDGET_APPROVAL, read: tr, update: tr },
      // approving an expense sits under Biaya, whose rights it does not inherit from the others: Super Admin gets it itself
      { menuId: MENU.EXPENSE_APPROVAL, ...allTrue },
      { menuId: MENU.STOCK, parentMenuId: MENU.STOCK, ...allTrue },
      // the approval menu sits under Pindah Barang, whose rights it does not inherit from Gudang: Super Admin gets it itself
      { menuId: MENU.STOCK_TRANSFER_APPROVAL, ...allTrue },
      { menuId: MENU.ASSET, parentMenuId: MENU.ASSET, create: tr, read: tr, update: tr, delete: tr },
      { menuId: MENU.STOCK_OPENING, ...allTrue },
      { menuId: MENU.STOCK_OPENING_APPROVAL, update: tr },
    ])
  ),
  // 1 - Admin
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.SETTING, parentMenuId: MENU.SETTING, ...allTrue },
      { menuId: MENU.SETTING_TRANSACTION_RESET },
      { menuId: MENU.SETTING_SITE_RESET },
      // managing sites is for the platform owner, not for the admin of a single site
      { menuId: MENU.SETTING_SITE },
      purchaseRequester,
    ])
  ),
  // 2 - Accountant (Finance: approves and controls petty cash)
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.GENLEDGER, parentMenuId: MENU.GENLEDGER, ...allTrue },
      { menuId: MENU.SETTING_CASH_FLOW, read: tr, update: tr },
      { menuId: MENU.BUDGET, create: tr, read: tr, update: tr },
      { menuId: MENU.BUDGET_APPROVAL },
      // closing the books is the accountant's job, but reopening a closed period (delete) stays with the Super Admin
      { menuId: MENU.PERIOD_CLOSING, create: tr, read: tr, update: tr },
      { menuId: MENU.SALES, parentMenuId: MENU.SALES, ...allTrue },
      { menuId: MENU.PETTY_CASH, parentMenuId: MENU.PETTY_CASH, ...allTrue },
      // who approves each petty cash document is set in Settings > Alur Persetujuan, which gives the approval
      // menus to the chosen roles (a sub menu would otherwise inherit the parent's rights)
      { menuId: MENU.PETTY_CASH_APPROVAL_BM },
      { menuId: MENU.PETTY_CASH_APPROVAL_CF },
      { menuId: MENU.PETTY_CASH_APPROVAL_COUNT },
      { menuId: MENU.PETTY_CASH_APPROVAL_RMB },
      { menuId: MENU.PETTY_CASH_APPROVAL_VCH },
      { menuId: MENU.PETTY_CASH_APPROVAL_ADV },
      { menuId: MENU.PETTY_CASH_APPROVAL_ADV_VERIFY },
      { menuId: MENU.PETTY_CASH_VOUCHER_VERIFY, read: tr, update: tr },
      { menuId: MENU.PETTY_CASH_VOUCHER_CORRECT, create: tr, read: tr },
      // purchase (accounting): verification update/read now comes from its approval rule; cancellation remains
      // separate. Receipts are recorded by the warehouse / service PIC and vouchers paid by the cashier.
      { menuId: MENU.PURCHASE, parentMenuId: MENU.PURCHASE, ...allTrue },
      { menuId: MENU.PURCHASE_FPPBJ_VERIFY, delete: tr },
      { menuId: MENU.PURCHASE_RECEIPT, read: tr },
      { menuId: MENU.PURCHASE_PAYMENT, create: tr, read: tr, update: tr },
      { menuId: MENU.PURCHASE_ADVANCE_CANCEL, delete: tr },
      ...noPurchaseApprovals,
      // expenses: records, pays and voids them, and reads the report; approving is given by the approval rule
      { menuId: MENU.EXPENSE, parentMenuId: MENU.EXPENSE, ...allTrue },
      { menuId: MENU.EXPENSE_APPROVAL },
      { menuId: MENU.ASSET, parentMenuId: MENU.ASSET, create: tr, read: tr, update: tr },
      { menuId: MENU.ASSET_WRITE_OFF, delete: tr },
      // the sub menus of Asset follow it (submitting a berita acara: create and read); approving is given by the approval rule
      { menuId: MENU.ASSET_WRITE_OFF_APPROVAL },
      { menuId: MENU.STOCK, parentMenuId: MENU.STOCK, ...allTrue },
      // accounting reviews the opname (books, values, reasons, sending, cancelling); approving is the Building Manager's
      { menuId: MENU.STOCK_OPNAME_APPROVAL },
      // approving a transfer is given by the approval rule, not by holding Gudang
      { menuId: MENU.STOCK_TRANSFER_APPROVAL },
      { menuId: MENU.STOCK_OPENING, ...allTrue },
    ])
  ),
  // 3 - Banker (cashier: pays reimbursements and approved purchase payment requests from the bank)
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.PETTY_CASH, read: tr },
      { menuId: MENU.PETTY_CASH_DISBURSE, ...allTrue },
      { menuId: MENU.PURCHASE_PAYMENT, ...allTrue },
      { menuId: MENU.PURCHASE_PAYMENT_REQUEST, read: tr },
      // the cashier pays expenses recorded as pay later
      { menuId: MENU.EXPENSE, read: tr },
      { menuId: MENU.EXPENSE_PAYMENT, ...allTrue },
      // the cashier neither approves expenses nor reads the expense report
      { menuId: MENU.EXPENSE_APPROVAL },
      { menuId: MENU.EXPENSE_REPORT },
      purchaseRequester,
    ])
  ),
  // 4 - Receivable Clerk
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.SALES, parentMenuId: MENU.SALES, ...allTrue },
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
      { menuId: MENU.AR_AGING, read: tr },
      advanceRequester,
      purchaseRequester,
    ])
  ),
  // 5 - Payable Clerk (prepares purchase documents; cannot void or approve)
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
      { menuId: MENU.PURCHASE, parentMenuId: MENU.PURCHASE, create: tr, read: tr, update: tr },
      { menuId: MENU.PURCHASE_FPPBJ_VERIFY },
      { menuId: MENU.PURCHASE_RECEIPT, read: tr },
      { menuId: MENU.PURCHASE_PAYMENT, read: tr },
      // releasing retention pays out held money: not for the clerk (a sub menu would otherwise inherit Pembelian)
      { menuId: MENU.PURCHASE_RETENTION_RELEASE },
      { menuId: MENU.STOCK, read: tr },
      // reading stock does not show the opname books or values
      { menuId: MENU.STOCK_TRANSFER_APPROVAL },
      { menuId: MENU.STOCK_OPNAME_REVIEW },
      { menuId: MENU.STOCK_OPNAME_APPROVAL },
      ...noPurchaseApprovals,
      { menuId: MENU.AP_AGING, read: tr },
      advanceRequester,
      purchaseRequester,
    ])
  ),
  // 6 - Expenditure Clerk (petty cash custodian)
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
      { menuId: MENU.PETTY_CASH, read: tr },
      { menuId: MENU.PETTY_CASH_VOUCHER, ...allTrue },
      { menuId: MENU.PETTY_CASH_COUNT, ...allTrue },
      { menuId: MENU.PETTY_CASH_REIMBURSEMENT, ...allTrue },
      { menuId: MENU.PETTY_CASH_CUSTODIAN, ...allTrue },
      // records expenses and sees their payments; paying and voiding stay with the cashier and accounting
      { menuId: MENU.EXPENSE, create: tr, read: tr, update: tr },
      { menuId: MENU.EXPENSE_PAYMENT, read: tr },
      { menuId: MENU.EXPENSE_APPROVAL },
      { menuId: MENU.EXPENSE_REPORT },
      advanceRequester,
      purchaseRequester,
    ])
  ),
  // 7 - Warehousing
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
      { menuId: MENU.STOCK, parentMenuId: MENU.STOCK, ...allTrue },
      // the warehouse counts blind: no books, differences or values, and no approving
      { menuId: MENU.STOCK_VALUE },
      { menuId: MENU.STOCK_TRANSFER_APPROVAL },
      { menuId: MENU.STOCK_OPNAME_REVIEW },
      { menuId: MENU.STOCK_OPNAME_APPROVAL },
      // warehouse / service PIC: receives goods (FPB) and records service acceptance (BAPP) against sent orders
      { menuId: MENU.PURCHASE, read: tr },
      { menuId: MENU.PURCHASE_RECEIPT, ...allTrue },
      { menuId: MENU.PURCHASE_RETURN, create: tr, read: tr, update: tr },
      advanceRequester,
      purchaseRequester,
    ])
  ),
  // 8 - Production (no feature yet)
  menuMigration.data.map(setCRUD([advanceRequester, purchaseRequester])),
  // 9 - Building Manager (approves petty cash and, by the rules of Alur Persetujuan, procurement, BAPP and payment
  // requests)
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.PETTY_CASH, read: tr },
      { menuId: MENU.PURCHASE, read: tr },
      // approves the stock opname: sees it with its books and values, then approves or rejects
      { menuId: MENU.STOCK_OPNAME, read: tr },
      { menuId: MENU.STOCK_OPNAME_APPROVAL, read: tr, update: tr },
      // opens Gudang and Mutasi Stok (saldo, riwayat, kartu stok) to see what the documents he approves are about
      { menuId: MENU.STOCK, read: tr },
      { menuId: MENU.STOCK_CARD, read: tr },
      // sees the value of stock without managing warehouses
      { menuId: MENU.STOCK_VALUE, read: tr },
      advanceRequester,
      purchaseRequester,
      { menuId: MENU.STOCK_OPENING, read: tr },
      { menuId: MENU.STOCK_OPENING_APPROVAL, update: tr },
    ])
  ),
  // 10 - Chief Finance (last approval of petty cash counts and reimbursements, by the rules of Alur Persetujuan)
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.PETTY_CASH, read: tr },
      { menuId: MENU.PURCHASE, read: tr },
      { menuId: MENU.PURCHASE_REPORT, read: tr },
      { menuId: MENU.SALES_REPORT, read: tr },
      { menuId: MENU.AR_AGING, read: tr },
      { menuId: MENU.AP_AGING, read: tr },
      { menuId: MENU.SALES_OVERVIEW, read: tr },
      // reads the expense report; approving expenses is given by the approval rule
      { menuId: MENU.EXPENSE_REPORT, read: tr },
      advanceRequester,
      purchaseRequester,
      { menuId: MENU.STOCK_OPENING, ...allTrue },
      { menuId: MENU.STOCK, read: tr },
      { menuId: MENU.STOCK_CARD, read: tr },
    ])
  ),
];

/** Comparable signature of permissions: `menuId:crud` per menu, sorted. */
const signature = (list) =>
  _.sortBy(
    list.map(
      (p) =>
        `${p.menuId}:${Object.keys(shortOf)
          .map((r) => (p[r] ? shortOf[r] : '-'))
          .join('')}`
    )
  ).join('|');

const toPermissionDocs = (permissions, menuIdMap) =>
  permissions
    .filter((p) => menuIdMap[p.menuId])
    .map((p) => ({ menu: menuIdMap[p.menuId], ..._.pick(p, Object.keys(shortOf)) }));

/**
 * Custom (per site) access roles: drop permissions of menus that no longer exist and add a
 * permission for every menu the role has none for. A new sub menu inherits the rights of its
 * parent menu (so splitting a menu never removes access a role already had); other new menus
 * start with no rights.
 */
const syncCustomRoles = async (menus) => {
  const customRoles = await AccessRole.find({ isDefault: { $ne: true } });

  for (const role of customRoles) {
    const permissions = role.menuAccessRolePermission || [];
    const stale = permissions.filter((perm) => !perm || !perm.menu);
    const valid = permissions.filter((perm) => perm && perm.menu);
    const covered = new Set(valid.map((perm) => String(perm.menu.id)));
    const rightsOfMenu = (menuId) => valid.find((perm) => perm.menu.menuId === menuId);
    const missing = menus.filter((menu) => !covered.has(String(menu.id)));

    if (stale.length > 0 || missing.length > 0) {
      const created = await MenuAccessRolePermission.insertMany(
        missing.map((menu) => {
          const inheritParent =
            menu.parentMenuId &&
            ![
              MENU.SALES_RETURN_APPROVAL,
              MENU.SETTING_TRANSACTION_RESET,
              MENU.SETTING_SITE_RESET,
              MENU.PURCHASE_APPROVAL_REORDER,
              MENU.PURCHASE_APPROVAL_PRICE,
              MENU.PURCHASE_ADVANCE_CANCEL,
            ].includes(menu.menuId);
          const parent = inheritParent ? rightsOfMenu(menu.parentMenuId) : undefined;
          const rights = parent ? maskByEnabled(parent.toObject(), menu.enabled) : {};
          return { menu: menu.id, create: false, read: false, update: false, delete: false, ...rights };
        })
      );
      const keep = valid.map((perm) => perm.id);
      await AccessRole.updateOne(
        { _id: role.id },
        { $set: { menuAccessRolePermission: [...keep, ...created.map((c) => c.id)] } }
      );
      await MenuAccessRolePermission.deleteMany({ _id: { $in: stale.map((perm) => perm && perm.id).filter(Boolean) } });
      if (config.migration.log) {
        console.log(`Synced access role ${role.name}: +${missing.length} menu, -${stale.length} removed menu`);
      }
    }
  }
};

const migrate = async () => {
  console.log('Start migration `accessRole` and `menuAccessRolePermission`');
  try {
    if (dataAccessRole.length !== dataPermission.length) {
      throw new Error('`dataAccessRole` and `dataPermission` not synced');
    }

    const menus = await Menu.find({});
    const menuIdMap = _.mapValues(_.keyBy(menus, 'menuId'), 'id');

    // ------------------------------------------------------------------
    // Create or update the default roles, including their permissions
    // ------------------------------------------------------------------
    for (const [i, dtAccessRole] of dataAccessRole.entries()) {
      const f = { name: dtAccessRole.name, isDefault: true };
      const eAccessRole = await AccessRole.findOne(f);
      const desired = dataPermission[i];

      if (!eAccessRole) {
        const created = await MenuAccessRolePermission.insertMany(toPermissionDocs(desired, menuIdMap));
        await AccessRole.create({ ...dtAccessRole, menuAccessRolePermission: created.map((c) => c.id) });
        if (config.migration.log) console.log('New access role:', dtAccessRole.name);
      } else {
        const existing = (eAccessRole.menuAccessRolePermission || [])
          .filter((perm) => perm && perm.menu)
          .map((perm) => ({ ...perm.toObject(), menuId: perm.menu.menuId }));
        const permissionChanged =
          signature(existing) !== signature(desired.filter((p) => menuIdMap[p.menuId])) ||
          existing.length !== eAccessRole.menuAccessRolePermission.length;
        const infoChanged = eAccessRole.description !== dtAccessRole.description;

        if (permissionChanged) {
          const created = await MenuAccessRolePermission.insertMany(toPermissionDocs(desired, menuIdMap));
          await AccessRole.updateOne(f, { ...dtAccessRole, menuAccessRolePermission: created.map((c) => c.id) });
          await MenuAccessRolePermission.deleteMany({ _id: { $in: eAccessRole.menuAccessRolePermission.map((p) => p.id) } });
          if (config.migration.log) console.log('Update access role:', dtAccessRole.name);
        } else if (infoChanged) {
          await AccessRole.updateOne(f, dtAccessRole);
          if (config.migration.log) console.log('Update access role description:', dtAccessRole.name);
        } else if (config.migration.log) {
          console.log('No update access role:', dtAccessRole.name);
        }
      }
    }

    // ------------------------------------------------------------------
    // Remove default roles that are not in the data (with their permissions)
    // ------------------------------------------------------------------
    const names = dataAccessRole.map(fieldMap('name'));
    const obsolete = await AccessRole.find({ name: { $nin: names }, isDefault: true });
    for (const role of obsolete) {
      await MenuAccessRolePermission.deleteMany({ _id: { $in: role.menuAccessRolePermission.map((p) => p.id) } });
    }
    const deleteResult = await AccessRole.deleteMany({ name: { $nin: names }, isDefault: true });
    if (config.migration.log) console.log('Removed access role not in data:', deleteResult.deletedCount);

    // ------------------------------------------------------------------
    await syncCustomRoles(menus);
  } catch (e) {
    if (config.migration.log) console.error('Error migrating `accessRole` and `menuAccessRolePermission`:', e);
  }
  console.log('End migration `accessRole` and `menuAccessRolePermission`');
};

module.exports = { migrate, dataAccessRole, dataPermission };
