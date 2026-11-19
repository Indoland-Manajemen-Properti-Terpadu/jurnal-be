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
• Mengubah pengaturan aplikasi`,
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
    description: `Mengelola pembukuan (jurnal, akun, rekonsiliasi, laporan), penjualan, pembelian, dan kas kecil.
• Lock Period dan Tutup Buku: bisa membuat dan mengubah, tapi tidak bisa membuka kembali (reopen) Tutup Buku; itu hak Super Admin
• Pembelian: semua dokumen dan laporan hutang; default menyetujui pembayaran vendor (diatur di Pengaturan > Alur Persetujuan)
• Kas kecil: membentuk dan menutup dana, kontrol blokir kasbon. Default menyetujui voucher dan kasbon serta verifikasi Finance kasbon; opname dan reimbursement default oleh Building Manager lalu Chief Finance (semua diatur di Pengaturan > Alur Persetujuan)
• Tidak bisa menyetujui dokumen yang dibuat sendiri`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.BANKER,
    isDefault: true,
    description:
      'Mencatat dana reimbursement kas kecil diterima (pembayaran dari bank). Fitur Bank & Cash lainnya belum tersedia.',
  },
  {
    name: ACCESS_ROLE_DEFAULT.REC_CLERK,
    isDefault: true,
    description: 'Mengelola penjualan (invoice dan pembayaran), kontak, dan produk. Bisa mengajukan kasbon.',
  },
  {
    name: ACCESS_ROLE_DEFAULT.PAY_CLERK,
    isDefault: true,
    description: `Mengelola pembelian (PR, PO, penerimaan, tagihan vendor, dan payment voucher), kontak, dan produk. Bisa mengajukan kasbon.
• Tidak bisa menyetujui PR, PO, atau pembayaran, dan tidak bisa membatalkan dokumen pembelian`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.EXP_CLERK,
    isDefault: true,
    description: `Mengelola kontak dan menjalankan kas kecil sebagai custodian.
• Kas kecil: membuat voucher, opname, mengajukan reimbursement, menyerahkan dan memeriksa kasbon
• Fitur biaya (Cost) belum tersedia`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.WAREHOUSING,
    isDefault: true,
    description: 'Mengelola produk, kategori, satuan, pajak, dan gudang. Bisa mengajukan kasbon.',
  },
  {
    name: ACCESS_ROLE_DEFAULT.PRODUCTION,
    isDefault: true,
    description: 'Bisa mengajukan kasbon. Fitur Production belum tersedia.',
  },
  {
    name: ACCESS_ROLE_DEFAULT.BUILDING_MANAGER,
    isDefault: true,
    description: `Default menyetujui opname kas dan reimbursement (top-up) kas kecil di tingkat pertama (diatur di Pengaturan > Alur Persetujuan).
• Default menyetujui purchase request (PR; diatur di Pengaturan > Alur Persetujuan)
• Bisa mengajukan kasbon`,
  },
  {
    name: ACCESS_ROLE_DEFAULT.CHIEF_FINANCE,
    isDefault: true,
    description: `Default menyetujui opname kas dan reimbursement (top-up) kas kecil di tingkat akhir, setelah Building Manager (diatur di Pengaturan > Alur Persetujuan).
• Default menyetujui PO dan pembayaran vendor (diatur di Pengaturan > Alur Persetujuan), serta melihat laporan hutang dan piutang
• Bisa mengajukan kasbon`,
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
    // a sub menu inherits the rights of its parent unless it is listed itself
    const found = array.findLast(
      ({ menuId: _m, parentMenuId: _p }) => (!!_m && _m === menuId) || (!!_p && _p === parentMenuId)
    );
    const { menuId: _m, parentMenuId: _p, ...rights } = found || {};
    return { menuId, ...maskByEnabled(rights, enabled) };
  };

// every staff role may request a cash advance (kasbon); approving and paying it out are separate menus
const advanceRequester = { menuId: MENU.PETTY_CASH_ADVANCE, ...allTrue };

const dataPermission = [
  // 0 - Super Admin
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.GENLEDGER, parentMenuId: MENU.GENLEDGER, ...allTrue },
      { menuId: MENU.SALES, parentMenuId: MENU.SALES, ...allTrue },
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
      { menuId: MENU.SETTING, parentMenuId: MENU.SETTING, ...allTrue },
      { menuId: MENU.PETTY_CASH, parentMenuId: MENU.PETTY_CASH, ...allTrue },
      { menuId: MENU.PURCHASE, parentMenuId: MENU.PURCHASE, ...allTrue },
      { menuId: MENU.STOCK, parentMenuId: MENU.STOCK, ...allTrue },
      { menuId: MENU.ASSET, parentMenuId: MENU.ASSET, create: tr, read: tr, update: tr, delete: tr },
    ])
  ),
  // 1 - Admin
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.SETTING, parentMenuId: MENU.SETTING, ...allTrue },
      // managing sites is for the platform owner, not for the admin of a single site
      { menuId: MENU.SETTING_SITE },
    ])
  ),
  // 2 - Accountant (Finance: approves and controls petty cash)
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.GENLEDGER, parentMenuId: MENU.GENLEDGER, ...allTrue },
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
      // purchase: everything except approving PRs and POs (approved by Building Manager and Chief Finance)
      { menuId: MENU.PURCHASE, parentMenuId: MENU.PURCHASE, ...allTrue },
      // who approves is set in Settings > Alur Persetujuan, which gives the approval menus to the chosen roles
      { menuId: MENU.PURCHASE_APPROVAL_PR },
      { menuId: MENU.PURCHASE_APPROVAL_PO },
      { menuId: MENU.ASSET, parentMenuId: MENU.ASSET, create: tr, read: tr, update: tr },
      // the sub menus of Asset follow it (submitting a berita acara: create and read); approving is given by the approval rule
      { menuId: MENU.ASSET_WRITE_OFF_APPROVAL },
      { menuId: MENU.STOCK, parentMenuId: MENU.STOCK, ...allTrue },
      { menuId: MENU.PURCHASE_APPROVAL_PAY },
    ])
  ),
  // 3 - Banker (pays reimbursements from the bank)
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.PETTY_CASH, read: tr },
      { menuId: MENU.PETTY_CASH_DISBURSE, ...allTrue },
    ])
  ),
  // 4 - Receivable Clerk
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.SALES, parentMenuId: MENU.SALES, ...allTrue },
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
      advanceRequester,
    ])
  ),
  // 5 - Payable Clerk (prepares purchase documents; cannot void or approve)
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
      { menuId: MENU.PURCHASE, parentMenuId: MENU.PURCHASE, create: tr, read: tr, update: tr },
      { menuId: MENU.STOCK, read: tr },
      { menuId: MENU.PURCHASE_APPROVAL_PR },
      { menuId: MENU.PURCHASE_APPROVAL_PO },
      { menuId: MENU.PURCHASE_APPROVAL_PAY },
      advanceRequester,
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
      advanceRequester,
    ])
  ),
  // 7 - Warehousing
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
      { menuId: MENU.STOCK, parentMenuId: MENU.STOCK, ...allTrue },
      advanceRequester,
    ])
  ),
  // 8 - Production (no feature yet)
  menuMigration.data.map(setCRUD([advanceRequester])),
  // 9 - Building Manager (first approval of petty cash counts and reimbursements, by the rules of Alur Persetujuan)
  menuMigration.data.map(
    setCRUD([{ menuId: MENU.PETTY_CASH, read: tr }, { menuId: MENU.PURCHASE, read: tr }, advanceRequester])
  ),
  // 10 - Chief Finance (last approval of petty cash counts and reimbursements, by the rules of Alur Persetujuan)
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.PETTY_CASH, read: tr },
      { menuId: MENU.PURCHASE, read: tr },
      { menuId: MENU.PURCHASE_REPORT, read: tr },
      { menuId: MENU.SALES_REPORT, read: tr },
      advanceRequester,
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
          const parent = menu.parentMenuId ? rightsOfMenu(menu.parentMenuId) : undefined;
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
