const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { ACCESS_ROLE_DEFAULT } = require('../../constant/roles');
const { AccessRole } = require('../../models/roleMenus/accessRole.model');
const { Menu } = require('../../models/roleMenus/menu.model');
const { MenuAccessRolePermission } = require('../../models/roleMenus/menuAccessRolePermission.model');
const rbacAuditLogService = require('../../services/rbacAuditLog.service');
const settingService = require('../setting/setting.service');
const { ApprovalRule } = require('./approval.model');
const { ApprovalGrant } = require('./approvalGrant.model');
const { APPROVAL_MODE, APPROVAL_STEPS, HIGH_VALUE_DEFAULT_ROLES, getStep } = require('./approval.catalog');
const { buildPlan } = require('./approval.engine');
const { mergeApprovalGrants } = require('./approval.grants');

const MAX_LEVELS = 5;
const idOf = (value) => String((value && (value._id || value.id)) || value);

/** Roles without their permissions: only id, name and where they come from. */
const findRoles = (filter) =>
  AccessRole.find(filter).setOptions({ autopopulate: false }).select('_id name description isDefault site').lean();

/**
 * Custom roles of the site that hold `update` on one of the menus: before approval rules existed they
 * could approve, so they stay approvers when the site gets its default rule.
 */
const customHoldersOf = async (site, menuIds) => {
  const menus = await Menu.find({ menuId: { $in: menuIds } })
    .select('_id')
    .lean();
  if (menus.length === 0) return [];
  const permissions = await MenuAccessRolePermission.find({ menu: { $in: menus.map((m) => m._id) }, update: true })
    .setOptions({ autopopulate: false })
    .select('_id')
    .lean();
  if (permissions.length === 0) return [];
  const roles = await findRoles({
    site,
    isDefault: { $ne: true },
    menuAccessRolePermission: { $in: permissions.map((p) => p._id) },
  });
  return roles.map((r) => r._id);
};

/** The default levels of a step as specs: several levels, or the single first level of `defaultRoles`. */
const specsOf = (step) =>
  step.defaultLevels || [{ name: 'Persetujuan', roles: step.defaultRoles, legacyMenuIds: step.legacyMenuIds }];

/**
 * Default levels of a step for a site that has no rule yet: they reproduce who could approve before.
 * @param {Array} [specs] - `{ name, roles, legacyMenuIds }` per level; the step's own defaults when omitted
 */
const defaultLevels = async (site, step, specs = specsOf(step)) => {
  const names = [...new Set([...specs.flatMap((spec) => spec.roles), ...HIGH_VALUE_DEFAULT_ROLES])];
  const roles = await findRoles({ isDefault: true, name: { $in: names } });
  const idByName = new Map(roles.map((r) => [r.name, r._id]));
  const idsOf = (list) => list.map((name) => idByName.get(name)).filter(Boolean);

  const levels = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const spec of specs) {
    const legacyMenus = [...(levels.length === 0 ? [step.menuId] : []), ...(spec.legacyMenuIds || [])];
    // eslint-disable-next-line no-await-in-loop
    const customRoles = step.includeCustomHolders === false ? [] : await customHoldersOf(site, legacyMenus);
    const holders = [...idsOf(spec.roles), ...customRoles];
    if (holders.length > 0) {
      levels.push({ name: spec.name, mode: APPROVAL_MODE.ANY, roles: [...new Set(holders.map(String))], minAmount: 0 });
    }
  }

  if (levels.length > 0 && step.supportsAmount && step.highValueLimitField) {
    const setting = await settingService.getGeneralSetting(site);
    const limit = setting[step.highValueLimitField] || 0;
    const high = idsOf(HIGH_VALUE_DEFAULT_ROLES);
    if (limit > 0 && high.length > 0) {
      levels.push({ name: 'Nominal besar', mode: APPROVAL_MODE.ANY, roles: high, minAmount: limit });
    }
  }
  return levels;
};

/**
 * The rights a rule gives: every role of any level gets `read` + `update` on the approval menu of the step, and
 * `read` on the feature menu so the approver can open the document. Nothing else.
 */
const desiredGrants = (step, levels) => {
  const roleIds = [...new Set(levels.flatMap((l) => l.roles.map(idOf)))];
  return roleIds.flatMap((role) => [
    { role, menuId: step.menuId, read: true, update: true },
    { role, menuId: step.parentMenuId, read: true, update: false },
  ]);
};

/**
 * Make the grants of a rule equal to what its levels need: add the missing ones and take back the others. Only
 * rows of this rule are touched, so rights an admin gave by hand and rights of other rules stay.
 */
const syncGrants = async (site, step, levels, session) => {
  const desired = desiredGrants(step, levels);
  const keyOf = (g) => `${idOf(g.role)}:${g.menuId}`;
  const wanted = new Set(desired.map(keyOf));

  const existing = await ApprovalGrant.find({ site, ruleKey: step.key }).session(session || null);
  const stale = existing.filter((g) => !wanted.has(keyOf(g)));
  if (stale.length > 0) {
    await ApprovalGrant.deleteMany({ _id: { $in: stale.map((g) => g._id) } }, { session: session || undefined });
  }
  if (desired.length > 0) {
    await ApprovalGrant.bulkWrite(
      desired.map((g) => ({
        updateOne: {
          filter: { site, ruleKey: step.key, role: g.role, menuId: g.menuId },
          update: { $set: { read: g.read, update: g.update } },
          upsert: true,
        },
      })),
      { session: session || undefined }
    );
  }
  return { added: desired.length - (existing.length - stale.length), removed: stale.length };
};

/**
 * Create the rule of every step for a site that has none yet (with its grants). Safe to call often.
 * @param {string} site
 * @param {Object} [overrides] - default level specs per step key, for sites whose old behaviour differs from the
 *   step default (see `defaultLevels`)
 */
const ensureRules = async (site, overrides = {}) => {
  const existing = await ApprovalRule.find({ site }).select('key').lean();
  const have = new Set(existing.map((r) => r.key));
  // eslint-disable-next-line no-restricted-syntax
  for (const step of Object.values(APPROVAL_STEPS)) {
    if (!have.has(step.key)) {
      // eslint-disable-next-line no-await-in-loop
      const levels = await defaultLevels(site, step, overrides[step.key]);
      try {
        // eslint-disable-next-line no-await-in-loop
        await ApprovalRule.create({ site, key: step.key, levels, enabled: step.defaultEnabled !== false });
        // eslint-disable-next-line no-await-in-loop
        await syncGrants(site, step, step.defaultEnabled === false ? [] : levels);
        logger.info('Aturan approval default dibuat', { site: String(site), key: step.key });
      } catch (error) {
        // another request created it first: the unique index answers with a duplicate key
        if (error.code !== 11000) throw error;
      }
    }
  }
};

/** Upgrade only the original one-level asset BA default; preserve rules customized by an admin. */
const upgradeAssetWriteOffRule = async (site) => {
  const step = APPROVAL_STEPS.ASSET_WRITE_OFF;
  const rule = await ApprovalRule.findOne({ site, key: step.key });
  if (!rule || rule.levels.length !== 1 || rule.levels[0].name !== 'Persetujuan') return false;
  const roles = await findRoles({
    isDefault: true,
    name: { $in: [ACCESS_ROLE_DEFAULT.CHIEF_FINANCE, ACCESS_ROLE_DEFAULT.BUILDING_MANAGER] },
  });
  const byName = new Map(roles.map((role) => [role.name, role._id]));
  const finance = byName.get(ACCESS_ROLE_DEFAULT.CHIEF_FINANCE);
  const manager = byName.get(ACCESS_ROLE_DEFAULT.BUILDING_MANAGER);
  if (!finance || !manager || rule.levels[0].roles.length !== 1 || idOf(rule.levels[0].roles[0]) !== idOf(finance)) {
    return false;
  }
  rule.levels = [
    { name: 'Chief Finance', mode: APPROVAL_MODE.ANY, roles: [finance], minAmount: 0 },
    { name: 'Building Manager', mode: APPROVAL_MODE.ANY, roles: [manager], minAmount: 0 },
  ];
  await rule.save();
  await syncGrants(site, step, rule.levels);
  logger.info('Alur berita acara aset diperbarui menjadi dua tingkat', { site: String(site) });
  return true;
};

/**
 * Delete the rules (and the rights they gave) of steps that are no longer in the catalog, e.g. after a flow
 * dropped an approval step.
 * @param {string} [site] - one site, or every site when omitted
 * @returns {Promise<{rules: number, grants: number}>}
 */
const pruneObsoleteRules = async (site) => {
  const keys = Object.keys(APPROVAL_STEPS);
  const scope = site ? { site } : {};
  const rules = await ApprovalRule.deleteMany({ ...scope, key: { $nin: keys } });
  const grants = await ApprovalGrant.deleteMany({ ...scope, ruleKey: { $nin: keys } });
  if (rules.deletedCount || grants.deletedCount) {
    logger.info('Aturan approval yang tidak dipakai lagi dihapus', {
      site: site ? String(site) : 'all',
      rules: rules.deletedCount,
      grants: grants.deletedCount,
    });
  }
  return { rules: rules.deletedCount, grants: grants.deletedCount };
};

/** A rule with the names of its roles. */
const withRoleNames = async (rule) => {
  const ids = [...new Set(rule.levels.flatMap((l) => l.roles.map(idOf)))];
  const roles = await findRoles({ _id: { $in: ids } });
  const nameOf = new Map(roles.map((r) => [idOf(r), r.name]));
  return {
    id: idOf(rule),
    key: rule.key,
    enabled: rule.enabled !== false,
    levels: rule.levels.map((l) => ({
      name: l.name,
      mode: l.mode,
      minAmount: l.minAmount,
      roles: l.roles.map((r) => ({ id: idOf(r), name: nameOf.get(idOf(r)) || '' })),
    })),
    updatedAt: rule.updatedAt,
  };
};

/**
 * The rules of a site with the catalog of steps, for the settings screen.
 * @param {string} site
 * @param {Object} [filters] - `{ feature }`
 */
const getApprovalRules = async (site, { feature } = {}) => {
  await pruneObsoleteRules(site);
  await ensureRules(site);
  const steps = Object.values(APPROVAL_STEPS).filter((s) => !feature || s.feature === feature);
  const rules = await ApprovalRule.find({ site, key: { $in: steps.map((s) => s.key) } }).lean();
  const byKey = new Map(rules.map((r) => [r.key, r]));
  return Promise.all(
    steps.map(async (step) => {
      const rule = await withRoleNames(byKey.get(step.key));
      return {
        step: {
          key: step.key,
          feature: step.feature,
          label: step.label,
          supportsAmount: step.supportsAmount,
          enabled: step.optional ? rule.enabled : step.enabled !== false,
          configurable: step.optional === true,
        },
        rule,
      };
    })
  );
};

/**
 * Roles that can be chosen as approvers: the site's own roles and the default roles, except Super Admin
 * (it can always approve).
 */
const getSelectableRoles = async (site) => {
  const roles = await findRoles({ $or: [{ site }, { isDefault: true }] });
  return roles
    .filter((r) => !(r.isDefault && r.name === ACCESS_ROLE_DEFAULT.SUPERADMIN))
    .map((r) => ({ id: idOf(r), name: r.name, description: r.description, isDefault: !!r.isDefault }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

/** Check the levels of an update and return them in the form that is stored. */
const validateLevels = async (site, step, levels) => {
  if (levels.length === 0 || levels.length > MAX_LEVELS) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Alur persetujuan harus punya 1 sampai ${MAX_LEVELS} tingkat`);
  }
  const allowed = new Map((await getSelectableRoles(site)).map((r) => [r.id, r]));

  let previousMin = -1;
  const checked = levels.map((level, index) => {
    const minAmount = level.minAmount || 0;
    if (index === 0 && minAmount !== 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tingkat pertama harus berlaku untuk semua nominal (minAmount 0)');
    }
    if (!step.supportsAmount && minAmount !== 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Langkah ini tidak punya nominal, minAmount harus 0');
    }
    // equal is allowed: levels with the same threshold all apply, one after another (a step without an
    // amount has every level at 0)
    if (minAmount < previousMin) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'minAmount tiap tingkat tidak boleh lebih kecil dari tingkat sebelumnya');
    }
    previousMin = minAmount;

    const roles = [...new Set(level.roles.map(String))];
    roles.forEach((id) => {
      if (!allowed.has(id)) throw new ApiError(httpStatus.BAD_REQUEST, 'Ada role yang tidak bisa dipilih sebagai approver');
    });
    return {
      name: (level.name || '').trim() || `Tingkat ${index + 1}`,
      mode: level.mode || APPROVAL_MODE.ANY,
      roles,
      minAmount,
    };
  });
  return checked;
};

/**
 * Change who approves a step. The roles of the levels receive the approval rights of the step (and lose them when
 * they are taken out), in one transaction with the rule, and the change is written to the RBAC audit log.
 *
 * This is a narrow exception to "you cannot grant rights you do not hold": whoever may change this setting
 * (menu `Alur Persetujuan`, update) can give only the approval rights of the step (`approval menu`: read + update,
 * `feature menu`: read), never any other right.
 * @param {string} site
 * @param {string} key - step key
 * @param {Object} body - `{ levels: [{ name, mode, roles: [roleId], minAmount }] }`
 * @param {Object} req - the request (the audit log needs the actor)
 * @returns {Promise<Object>} the rule with role names
 */
const updateApprovalRule = async (site, key, body, req) => {
  const step = getStep(key);
  if (!step) throw new ApiError(httpStatus.NOT_FOUND, 'Langkah persetujuan tidak ditemukan');
  await ensureRules(site);
  const existing = await ApprovalRule.findOne({ site, key }).lean();
  if (body.enabled === false && !step.optional) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Alur persetujuan ini wajib aktif');
  }
  const levels = body.levels ? await validateLevels(site, step, body.levels) : existing.levels;
  const enabled = body.enabled === undefined ? existing.enabled !== false : body.enabled;
  if (!enabled && existing.enabled !== false && step.key === 'PURCHASE_PAYMENT_VOUCHER') {
    // An existing submission keeps its approval plan; disable only after it has been decided or voided.
    // eslint-disable-next-line global-require
    const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
    if (await PurchasePayment.exists({ site, status: 'PENDING_APPROVAL' })) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Selesaikan atau batalkan PV yang menunggu approval sebelum menonaktifkan alur'
      );
    }
  }
  const before = await withRoleNames(existing);

  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const rule = await ApprovalRule.findOneAndUpdate(
      { site, key },
      { $set: { levels, enabled, updatedBy: req.user && req.user.id } },
      { new: true, session }
    );
    const sync = await syncGrants(site, step, enabled ? levels : [], session);
    await session.commitTransaction();
    logger.info('Aturan approval diubah', { site: String(site), key, ...sync, by: req.user && req.user.id });

    const after = await withRoleNames(rule.toObject());
    await rbacAuditLogService.record({
      req,
      action: rbacAuditLogService.RBAC_AUDIT_ACTION.APPROVAL_RULE_UPDATE,
      targetType: 'ApprovalRule',
      targetId: rule.id,
      targetName: key,
      before: { levels: before.levels, enabled: before.enabled },
      after: { levels: after.levels, enabled: after.enabled },
    });
    return after;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * The plan a document keeps when it is submitted: the levels of the step's rule that apply to its amount.
 * @param {string} site
 * @param {string} key - step key
 * @param {number} [amount]
 * @returns {Promise<Array>} see `buildPlan`
 * @throws {ApiError} 400 when the step has no approvers yet
 */
const getPlanFor = async (site, key, amount = 0) => {
  const step = getStep(key);
  if (!step) throw new ApiError(httpStatus.NOT_FOUND, 'Langkah persetujuan tidak ditemukan');
  await ensureRules(site);
  if (step.enabled === false) return [];
  const rule = await withRoleNames(await ApprovalRule.findOne({ site, key }).lean());
  if (step.optional && !rule.enabled) return [];
  const plan = buildPlan(rule.levels, step.supportsAmount ? amount : Number.POSITIVE_INFINITY);
  if (plan.length === 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Alur persetujuan ${step.label} belum diatur (Pengaturan > Alur Persetujuan)`
    );
  }
  return plan;
};

/** Whether a site's optional approval step is active; mandatory steps always remain active. */
const isEnabled = async (site, key) => {
  const step = getStep(key);
  if (!step) throw new ApiError(httpStatus.NOT_FOUND, 'Langkah persetujuan tidak ditemukan');
  if (!step.optional) return step.enabled !== false;
  await ensureRules(site);
  const rule = await ApprovalRule.findOne({ site, key }).select('enabled').lean();
  return rule.enabled !== false;
};

/** The rights that rules gave to a role, to show them locked in the role matrix. */
const getGrantsOfRole = async (site, roleId) => {
  const grants = await ApprovalGrant.find({ site, role: roleId }).lean();
  return grants.map((g) => ({ ruleKey: g.ruleKey, menuId: g.menuId, read: g.read, update: g.update }));
};

/** Whether a rule of the site uses the role (a role in use cannot be deleted). */
const isRoleUsed = async (site, roleId) =>
  !!(await ApprovalRule.exists({ site, enabled: { $ne: false }, 'levels.roles': roleId }));

/**
 * Add the rights from approval rules to the permissions of the user, for this request. Called after the user is
 * loaded for a request. A failure leaves the permissions as they are (no extra right is ever added by mistake).
 * @param {Object} user - mongoose user with `accessRole` and `mergedPermissions`
 */
const applyApprovalGrants = async (user) => {
  try {
    const roleIds = (user.accessRole || []).filter(Boolean).map(idOf);
    if (roleIds.length === 0) return;
    const site = idOf(user.site);
    const grants = await ApprovalGrant.find({ site, role: { $in: roleIds } }).lean();
    if (grants.length === 0) return;

    const menus = await Menu.find({ menuId: { $in: [...new Set(grants.map((g) => g.menuId))] } }).lean();
    // eslint-disable-next-line no-param-reassign
    user.mergedPermissions = mergeApprovalGrants(
      user.mergedPermissions || [],
      grants,
      new Map(menus.map((m) => [m.menuId, m]))
    );
  } catch (error) {
    logger.error(`Gagal menerapkan hak dari aturan approval: ${error.message}`);
  }
};

module.exports = {
  ensureRules,
  upgradeAssetWriteOffRule,
  pruneObsoleteRules,
  withRoleNamesOf: (rule) => withRoleNames(rule),
  getApprovalRules,
  getSelectableRoles,
  updateApprovalRule,
  getPlanFor,
  isEnabled,
  getGrantsOfRole,
  isRoleUsed,
  applyApprovalGrants,
};
