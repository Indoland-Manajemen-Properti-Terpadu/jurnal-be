const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment');
const { omit } = require('lodash');
const { Asset } = require('./asset.model');
const { Account } = require('../account/account.model');
const { Tag } = require('../tag/tag.model');
const { JournalTransaction } = require('../journal/journal.model');
const journalService = require('../journal/journal.service');
const { JOURNAL_SOURCE } = require('./asset.constant');
const { monthlySchedule, calendarSchedule, disposalFigures } = require('./asset.calculator');
const settingService = require('../setting/setting.service');
const { roundMoney, roundAll } = require('../../utils/money');
const proappsClient = require('./proapps.client');
const config = require('../../config/config');
const logger = require('../../config/logger');
const { DETAIL_FIELDS, proappsOrigin, normalizeDetails, contactToVendor, vendorToContactPayload } = require('./asset.info');
const { Contact } = require('../contact/contact.model');
const { AccountMapping } = require('../setting/setting.model');
const { AssetReport } = require('../assetReport/assetReport.model');
const { REPORT_STATUS } = require('../assetReport/assetReport.constant');
const { deletionBlocker } = require('./asset.deletion');
const { summarizeAssets } = require('./asset.summary');
const { installmentsDue, previousMonth, lastDayOf } = require('./asset.depreciation');
const { withLiveVendor } = require('./asset.vendor');
const { ACCOUNT_ROLES, accountTypeIssues, startDateProblem } = require('./asset.accounts');
const { PettyCashFund } = require('../pettyCash/pettyCashFund.model');
const contactService = require('../contact/contact.service');
const ApiError = require('../../utils/ApiError');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Descriptive fields of a payload (vendor, location, photos, ...) ready to store; relative photo paths get the proapps host. */
const detailsOf = (data) => normalizeDetails(data, proappsOrigin(config.proapps.apiUrl));

const sameName = (a, b) =>
  String(a || '')
    .trim()
    .toLowerCase() ===
  String(b || '')
    .trim()
    .toLowerCase();

/**
 * Descriptive fields of a payload with the vendor tied to a supplier contact.
 * - `vendorContactId`: the vendor text is copied from that contact (null clears the vendor).
 * - vendor text only: linked to the supplier contact with the same name. Without one, `createContact` makes it
 *   (proapps sync); otherwise the text stays unlinked, because creating contacts needs the contact permission.
 * @param {string} siteId
 * @param {Object} data
 * @param {{createContact?: boolean, cache?: Map}} [options] - `cache` shares lookups inside one batch
 * @returns {Promise<Object>}
 */
const vendorDetails = async (siteId, data, { createContact = false, cache = new Map() } = {}) => {
  const details = detailsOf(data);
  if (data.vendorContactId !== undefined) {
    if (data.vendorContactId === null) return { ...details, vendor: null, vendorContact: null };
    const contact = await Contact.findOne({ _id: data.vendorContactId, site: siteId })
      .setOptions({ autopopulate: false })
      .lean();
    if (!contact) throw new ApiError(httpStatus.BAD_REQUEST, 'Kontak vendor tidak ditemukan');
    return { ...details, vendor: contactToVendor(contact), vendorContact: contact._id };
  }
  if (details.vendor === undefined) return details;
  if (!details.vendor || !details.vendor.name) return { ...details, vendorContact: null };

  const key = details.vendor.name.toLowerCase();
  if (!cache.has(key)) {
    // shortcut: two syncs of a new vendor at the same moment can both create it, add a unique key if that shows up
    cache.set(
      key,
      (async () => {
        const found = await Contact.findOne({
          site: siteId,
          contactType: 'Supplier',
          // eslint-disable-next-line security/detect-non-literal-regexp
          displayName: new RegExp(`^${escapeRegex(details.vendor.name)}$`, 'i'),
        })
          .setOptions({ autopopulate: false })
          .select('_id')
          .lean();
        if (found || !createContact) return found ? found._id : null;
        const created = await contactService.createContact({ ...vendorToContactPayload(details.vendor), site: siteId });
        return created._id;
      })()
    );
  }
  return { ...details, vendorContact: await cache.get(key) };
};

/**
 * Upsert the master data pushed by proapps. New assets start as `pending`. Accounting fields and status are
 * never touched, and cost/date only change while the asset is still pending (journals depend on them).
 * @param {string} siteId
 * @param {Object[]} assets
 * @param {boolean} full - soft delete the site's pending proapps assets that are not in `assets`
 * @returns {Promise<{upserted: number, updated: number, removed: number}>}
 */
const syncAssets = async (siteId, assets, full = false) => {
  const site = new mongoose.Types.ObjectId(siteId);
  const syncedAt = new Date();
  let upserted = 0;
  let updated = 0;

  if (assets.length > 0) {
    // an asset whose vendor name did not change keeps its contact link, even when the contact was renamed here
    const known = new Map(
      (
        await Asset.find({ site, externalId: { $in: assets.map((asset) => asset.externalId) }, deleted: false })
          .select('externalId vendor.name vendorContact')
          .lean()
      ).map((asset) => [asset.externalId, asset])
    );
    const cache = new Map();
    // concurrent is safe: the first asset of a new vendor puts its lookup in `cache` before any await
    const details = await Promise.all(
      assets.map((asset) => {
        const before = known.get(asset.externalId);
        const unchanged =
          before && before.vendorContact && asset.vendor && sameName(asset.vendor.name, before.vendor && before.vendor.name);
        return vendorDetails(siteId, unchanged ? omit(asset, 'vendor') : asset, { createContact: true, cache });
      })
    );
    const operations = assets.flatMap((asset, index) => {
      const filter = { site, externalId: asset.externalId, deleted: false };
      return [
        {
          updateOne: {
            filter,
            update: {
              $set: {
                code: asset.code,
                name: asset.name,
                categoryCode: asset.categoryCode || null,
                categoryName: asset.categoryName || null,
                notes: asset.notes || null,
                ...details[index],
                syncedAt,
                updatedAt: syncedAt,
              },
              $setOnInsert: {
                site,
                externalId: asset.externalId,
                acquisitionDate: asset.acquisitionDate,
                acquisitionCost: asset.acquisitionCost,
                netBookValue: asset.acquisitionCost,
                status: 'pending',
                source: 'proapps',
                residualValue: 0,
                usefulLifeYears: 0,
                depreciationMethod: 'straight_line',
                accumulatedDepreciation: 0,
                monthlyEstimate: 0,
                schedule: [],
                createdAt: syncedAt,
                deleted: false,
              },
            },
            upsert: true,
          },
        },
        {
          updateOne: {
            filter: { ...filter, status: 'pending' },
            update: {
              $set: {
                acquisitionDate: asset.acquisitionDate,
                acquisitionCost: asset.acquisitionCost,
                netBookValue: asset.acquisitionCost,
              },
            },
          },
        },
      ];
    });
    const result = await Asset.collection.bulkWrite(operations);
    upserted = result.upsertedCount;
    updated = assets.length - upserted;
  }

  let removed = 0;
  if (full) {
    const result = await Asset.updateMany(
      {
        site,
        deleted: false,
        status: 'pending',
        source: 'proapps',
        externalId: { $nin: assets.map((asset) => asset.externalId) },
      },
      { $set: { deleted: true, deletedAt: syncedAt } }
    );
    removed = result.modifiedCount;
  }

  return { upserted, updated, removed };
};

const ACCOUNT_REFS = [
  'assetAccount',
  'creditAccount',
  'accumDeprAccount',
  'deprExpenseAccount',
  'disposalProceedsAccount',
  'disposalGainLossAccount',
];

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];
/** `September 2026`: the journal descriptions are Indonesian, whatever the locale of the server. */
const monthLabel = (date) => `${MONTH_NAMES[date.month()]} ${date.year()}`;

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

const ratePerYear = (method, life) => {
  if (method === 'none' || !life) return 0;
  return round2((method === 'double_declining' ? 200 : 100) / life);
};

const assertTags = async (siteId, tags = []) => {
  const ids = [...new Set(tags.map(String))];
  if (ids.length === 0) return ids;
  const count = await Tag.countDocuments({ _id: { $in: ids }, site: siteId, deleted: false });
  if (count !== ids.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Satu atau lebih tag tidak ditemukan');
  }
  return ids;
};

const assertAccounts = async (siteId, ids, session = null) => {
  const unique = new Set(ids.filter(Boolean).map(String));
  const found = await Account.countDocuments({ _id: { $in: [...unique] }, site: siteId, deleted: false }).session(session);
  if (found !== unique.size) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Satu atau lebih akun tidak ditemukan atau tidak aktif');
  }
};

const assertDistinct = (ids) => {
  const picked = ids.filter(Boolean).map(String);
  if (new Set(picked).size !== picked.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun-akun yang dipilih harus berbeda satu sama lain');
  }
};

const getAssetByExternalId = async (externalId, siteId) => {
  const asset = await Asset.findOne({ externalId, site: siteId });
  if (!asset) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Aset tidak ditemukan');
  }
  return asset;
};

/**
 * Accounts of an active asset that are not of the category their role needs (assets saved before the check existed).
 * One query for all the assets given. Posting depreciation skips these assets until the accounts are fixed.
 * @returns {Promise<Map<string, Array<{field: string, message: string}>>>} asset id -> issues (only assets with issues)
 */
const getAccountIssues = async (siteId, assets) => {
  const active = assets.filter((asset) => asset.status === 'active');
  const fields = Object.keys(ACCOUNT_ROLES);
  const ids = [
    ...new Set(
      active.flatMap((asset) =>
        fields
          .map((field) => asset[field])
          .filter(Boolean)
          .map((a) => String(a._id || a))
      )
    ),
  ];
  if (ids.length === 0) return new Map();
  const accounts = await Account.find({ _id: { $in: ids }, site: siteId })
    .setOptions({ autopopulate: false })
    .populate('category', 'categoryID')
    .lean();
  const byId = new Map(accounts.map((account) => [String(account._id), account]));
  const issues = new Map();
  active.forEach((asset) => {
    const picked = Object.fromEntries(
      fields.map((field) => [field, asset[field] && byId.get(String(asset[field]._id || asset[field]))])
    );
    const found = accountTypeIssues(picked);
    if (found.length) issues.set(String(asset._id), found);
  });
  return issues;
};

const getAssetById = async (assetId, siteId) => {
  const asset = await Asset.findOne({ _id: assetId, site: siteId }).populate(
    ACCOUNT_REFS.map((path) => ({ path, select: 'accountNumber name' }))
  );
  if (!asset) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Aset tidak ditemukan');
  }
  await withLiveVendor([asset]);
  return asset;
};

/**
 * Totals of the site's assets. Pending and disposed assets are left out of the money totals.
 */
const getSummary = async (siteId) => {
  const [rows, precision] = await Promise.all([
    Asset.aggregate([
      { $match: { site: new mongoose.Types.ObjectId(siteId), deleted: false } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          cost: { $sum: '$acquisitionCost' },
          accumulated: { $sum: '$accumulatedDepreciation' },
          bookValue: { $sum: '$netBookValue' },
        },
      },
    ]),
    settingService.getDecimalPrecision(siteId),
  ]);

  const { totals, counts, ownedCount, pending } = summarizeAssets(rows);

  // totals are added up raw and rounded to the precision of the site (Settings > General) only here
  return {
    ...roundAll(totals, precision),
    precision,
    counts,
    // units for the same group as the totals: active and fully depreciated assets
    ownedCount,
    // assets waiting to be activated are not in the totals; they are reported here
    pending: { count: pending.count, ...roundAll({ totalAcquisitionCost: pending.cost }, precision) },
  };
};

/**
 * Depreciation schedule of an asset for display: the stored amounts at the precision of the site. The schedule and
 * the journals stay as they were calculated; only what is shown is rounded.
 */
const getAssetSchedule = async (assetId, siteId) => {
  const [asset, precision] = await Promise.all([getAssetById(assetId, siteId), settingService.getDecimalPrecision(siteId)]);
  const round = (value) => roundMoney(value, precision);
  return {
    id: asset.id,
    code: asset.code,
    name: asset.name,
    depreciationMethod: asset.depreciationMethod,
    usefulLifeYears: asset.usefulLifeYears,
    residualValue: round(asset.residualValue),
    monthlyEstimate: round(asset.monthlyEstimate),
    precision,
    schedule: (asset.schedule || []).map((row) => ({
      year: row.year,
      months: row.months,
      beginning: round(row.beginning),
      expense: round(row.expense),
      accumulated: round(row.accumulated),
      ending: round(row.ending),
    })),
  };
};

const ACCOUNT_FIELDS = ACCOUNT_REFS.slice(0, 4);

/** Accounts of the asset by field, with their category (one query). */
const loadAccountsByField = async (siteId, source, fields, session = null) => {
  const ids = [
    ...new Set(
      fields
        .map((field) => source[field])
        .filter(Boolean)
        .map(String)
    ),
  ];
  const accounts = await Account.find({ _id: { $in: ids }, site: siteId, deleted: false })
    .setOptions({ autopopulate: false })
    .populate('category', 'categoryID')
    .session(session)
    .lean();
  const byId = new Map(accounts.map((account) => [String(account._id), account]));
  return Object.fromEntries(fields.map((field) => [field, byId.get(String(source[field]))]));
};

/** The accounts must be of the category their role needs, and none may belong to an open petty cash fund. */
const assertAccountTypes = async (siteId, data, session = null) => {
  const accounts = await loadAccountsByField(siteId, data, ACCOUNT_FIELDS, session);
  const [issue] = accountTypeIssues(accounts);
  if (issue) throw new ApiError(httpStatus.BAD_REQUEST, issue.message);

  const [fund] = await PettyCashFund.find(
    {
      site: siteId,
      account: { $in: ACCOUNT_FIELDS.map((field) => data[field]).filter(Boolean) },
      status: { $ne: 'CLOSED' },
      deleted: false,
    },
    { code: 1, name: 1 }
  )
    .session(session)
    .lean();
  if (fund) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Akun kas kecil ${fund.code} (${fund.name}) tidak bisa dipakai untuk aset. Pilih akun lain.`
    );
  }
};

/**
 * Check the activation input against the cost: depreciation figures, accounts that are distinct and exist.
 * Shared by activating a pending asset and by creating an asset that is active from the start.
 */
const assertActivationInput = async (siteId, data, cost, acquisitionDate, session = null) => {
  const depreciates = data.depreciationMethod !== 'none';
  if (data.residualValue > cost) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Nilai residu tidak boleh melebihi nilai perolehan');
  }
  const opening = data.accumulatedDepreciation || 0;
  if (opening > 0 && !depreciates) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akumulasi penyusutan hanya untuk aset yang disusutkan');
  }
  if (opening > cost - data.residualValue) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akumulasi penyusutan tidak boleh melebihi nilai perolehan dikurangi residu');
  }
  if (depreciates && !(data.usefulLifeYears > 0 && data.accumDeprAccount && data.deprExpenseAccount)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Masa manfaat serta akun akumulasi dan beban penyusutan wajib diisi');
  }

  const startProblem = startDateProblem(data.depreciationStartDate, acquisitionDate);
  if (startProblem) throw new ApiError(httpStatus.BAD_REQUEST, startProblem);

  const selected = ACCOUNT_FIELDS.map((field) => data[field]).filter(Boolean);
  assertDistinct(selected);
  await assertAccounts(siteId, selected, session);
  await assertAccountTypes(siteId, data, session);
};

/** The purchase journal. An asset bought earlier comes with the depreciation booked so far: the counter account only carries the book value. */
const postPurchaseJournal = (siteId, asset, data, opening, actorId, session, externalId) => {
  const description = `Perolehan Aset ${asset.code} - ${asset.name}`;
  return journalService.createJournalTransaction(
    {
      site: siteId,
      transactionDate: asset.acquisitionDate,
      notes: description,
      transactionDetail: [
        { account: data.assetAccount, description, debit: asset.acquisitionCost, credit: 0 },
        ...(opening > 0 ? [{ account: data.accumDeprAccount, description, debit: 0, credit: opening }] : []),
        { account: data.creditAccount, description, debit: 0, credit: round2(asset.acquisitionCost - opening) },
      ],
      tags: asset.tags.map((tag) => String(tag._id || tag)),
      sourceType: JOURNAL_SOURCE.PURCHASE,
      sourceId: asset._id,
      externalId,
    },
    session,
    actorId
  );
};

/** Copy the accounts and depreciation set while activating (or reconfiguring) onto the asset. */
const applyActivation = (asset, data, opening) => {
  const method = data.depreciationMethod;
  const depreciates = method !== 'none';
  const life = depreciates ? data.usefulLifeYears : 0;
  Object.assign(asset, {
    status: 'active',
    depreciationMethod: method,
    usefulLifeYears: life,
    residualValue: data.residualValue,
    depreciationStartDate: data.depreciationStartDate || asset.acquisitionDate,
    assetAccount: data.assetAccount,
    creditAccount: data.creditAccount,
    accumDeprAccount: depreciates ? data.accumDeprAccount : null,
    deprExpenseAccount: depreciates ? data.deprExpenseAccount : null,
    openingAccumulatedDepreciation: opening,
    accumulatedDepreciation: opening,
    depreciationRatePerYear: ratePerYear(method, life),
    netBookValue: round2(asset.acquisitionCost - opening),
    monthlyEstimate: monthlySchedule(method, asset.acquisitionCost, data.residualValue, life)[0] || 0,
    schedule: calendarSchedule(
      method,
      asset.acquisitionCost,
      data.residualValue,
      life,
      data.depreciationStartDate || asset.acquisitionDate
    ),
  });
};

/**
 * Activate a pending asset: finance picks the COA accounts and the depreciation, the purchase journal is posted
 * and proapps is told the asset is active. The journal and the asset change commit together; the proapps call
 * runs after and only records its outcome on the asset.
 * @param {string} siteId
 * @param {string} assetId
 * @param {Object} data - accounts, depreciationMethod, usefulLifeYears, residualValue, depreciationStartDate
 * @param {string|null} actorId
 * @returns {Promise<Asset>}
 */
const activateAsset = async (siteId, assetId, data, actorId = null) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  let asset;
  try {
    asset = await Asset.findOne({ _id: assetId, site: siteId }).session(session);
    if (!asset) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Aset tidak ditemukan');
    }
    if (asset.status !== 'pending') {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Hanya aset berstatus pending yang bisa diaktifkan');
    }
    // the purchase journal is booked on the acquisition date, which cannot be in the future
    if (moment(asset.acquisitionDate).isAfter(moment(), 'day')) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal perolehan tidak boleh di masa depan');
    }
    await assertActivationInput(siteId, data, asset.acquisitionCost, asset.acquisitionDate, session);
    const opening = data.accumulatedDepreciation || 0;

    await postPurchaseJournal(siteId, asset, data, opening, actorId, session, `asset-${asset._id}-purchase`);
    applyActivation(asset, data, opening);
    await asset.save({ session });

    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  // eslint-disable-next-line no-use-before-define
  await pushToProapps(siteId, asset);

  return asset;
};

/**
 * Change the accounts or depreciation of an active asset. If the purchase journal depends on what changed
 * (accounts, opening accumulated depreciation) it is voided and a new one is posted; otherwise only the
 * depreciation setup is updated. Not possible once depreciation journals exist.
 */
const reconfigureAsset = async (siteId, assetId, data, actorId = null) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const asset = await Asset.findOne({ _id: assetId, site: siteId }).session(session);
    if (!asset) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Aset tidak ditemukan');
    }
    if (asset.status !== 'active') {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Hanya aset aktif yang akun dan penyusutannya bisa diubah');
    }
    await assertActivationInput(siteId, data, asset.acquisitionCost, asset.acquisitionDate, session);

    const booked = { site: siteId, sourceId: asset._id, status: { $ne: 'VOID' } };
    if (await JournalTransaction.exists({ ...booked, sourceType: JOURNAL_SOURCE.DEPRECIATION }).session(session)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Penyusutan sudah dibukukan, jadi akun dan penyusutan tidak bisa diubah lagi'
      );
    }

    const opening = data.accumulatedDepreciation || 0;
    const same = (a, b) => String(a || '') === String(b || '');
    const journalChanged =
      !same(asset.assetAccount, data.assetAccount) ||
      !same(asset.creditAccount, data.creditAccount) ||
      opening !== asset.openingAccumulatedDepreciation ||
      (opening > 0 && !same(asset.accumDeprAccount, data.accumDeprAccount));

    if (journalChanged) {
      const previous = await JournalTransaction.findOne({ ...booked, sourceType: JOURNAL_SOURCE.PURCHASE }).session(session);
      if (previous) await journalService.voidJournalTransaction(previous._id, actorId, { session });
      const posted = await JournalTransaction.countDocuments({
        site: siteId,
        sourceId: asset._id,
        sourceType: JOURNAL_SOURCE.PURCHASE,
      }).session(session);
      await postPurchaseJournal(siteId, asset, data, opening, actorId, session, `asset-${asset._id}-purchase-${posted + 1}`);
    }

    applyActivation(asset, data, opening);
    await asset.save({ session });
    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const dateOnly = (value) => moment(value).format('YYYY-MM-DD');

const PROAPPS_FIELDS = ['name', 'notes', 'categoryCode', 'categoryName'];
const PENDING_ONLY_FIELDS = ['code', 'acquisitionDate', 'acquisitionCost'];

// proapps shows these in its asset register (vendor, location, photos), so assets made here carry them over
const proappsPayload = (asset) => ({
  code: asset.code,
  name: asset.name,
  categoryCode: asset.categoryCode,
  categoryName: asset.categoryName,
  acquisitionDate: dateOnly(asset.acquisitionDate),
  acquisitionCost: asset.acquisitionCost,
  notes: asset.notes,
  brand: asset.brand,
  modelType: asset.modelType,
  serialNumber: asset.serialNumber,
  warrantyUntil: asset.warrantyUntil ? dateOnly(asset.warrantyUntil) : null,
  condition: asset.condition,
  location: asset.location,
  vendor: asset.vendor
    ? { name: asset.vendor.name, phone: asset.vendor.phone, email: asset.vendor.email, address: asset.vendor.address }
    : null,
  photos: asset.photos,
});

const assertCodeFree = async (siteId, code, exceptId = null) => {
  const filter = { site: siteId, code, deleted: false };
  if (exceptId) filter._id = { $ne: exceptId };
  if (await Asset.exists(filter)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Kode aset sudah digunakan');
  }
};

/**
 * Register an asset in this app and create its counterpart in proapps (for maintenance). With `activation` it is
 * active right away (accounts, depreciation and the purchase journal); without it, it waits as pending like the
 * assets that come from proapps or purchases. If proapps cannot be reached the asset is still saved and the
 * error is kept on it.
 * @param {string} siteId
 * @param {Object} data
 * @param {string|null} actorId
 * @returns {Promise<Asset>}
 */
const createAsset = async (siteId, data, actorId = null) => {
  await assertCodeFree(siteId, data.code);
  const tags = await assertTags(siteId, data.tags);
  // checked before anything is created, here or in proapps
  if (data.activation) await assertActivationInput(siteId, data.activation, data.acquisitionCost, data.acquisitionDate);
  const details = await vendorDetails(siteId, data);
  const id = new mongoose.Types.ObjectId();

  const result = await proappsClient.createAsset(siteId, {
    accountingAssetId: String(id),
    ...proappsPayload({ ...data, ...details }),
  });
  if (!result.ok && result.status === 422) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Proapps menolak aset ini (${result.error})`);
  }

  const asset = await Asset.create({
    _id: id,
    site: siteId,
    externalId: result.ok ? String(result.data.data.externalId) : String(id),
    source: 'jurnal',
    status: 'pending',
    code: data.code,
    name: data.name,
    categoryCode: data.categoryCode || null,
    categoryName: data.categoryName || null,
    acquisitionDate: data.acquisitionDate,
    acquisitionCost: data.acquisitionCost,
    netBookValue: data.acquisitionCost,
    notes: data.notes || null,
    ...details,
    tags,
    proappsSyncedAt: result.ok ? new Date() : null,
    proappsSyncError: result.error,
  });

  if (!data.activation) return asset;
  await activateAsset(siteId, asset._id, data.activation, actorId);
  return getAssetById(asset._id, siteId);
};

/**
 * Edit an asset. With `activation` a pending asset is activated and an active one gets new accounts or depreciation.
 * Tags can always change. Assets that came from proapps keep their master data there. For assets
 * created here, name/category/notes can change any time and code/date/cost only while pending, because the
 * purchase journal depends on them.
 * @param {string} siteId
 * @param {string} assetId
 * @param {Object} data
 * @param {string|null} actorId
 * @returns {Promise<Asset>}
 */
const updateAsset = async (siteId, assetId, data, actorId = null) => {
  const asset = await Asset.findOne({ _id: assetId, site: siteId });
  if (!asset) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Aset tidak ditemukan');
  }

  const changed = [...PROAPPS_FIELDS, ...PENDING_ONLY_FIELDS].filter((field) => data[field] !== undefined);
  // the descriptive fields stay here (proapps has no place for them in its update call), but proapps owns them for its own assets
  const edited = [...changed, ...DETAIL_FIELDS.filter((field) => data[field] !== undefined)];
  if (edited.length > 0 && asset.source === 'proapps') {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Data aset ini dikelola di Proapps. Ubah di Proapps; di sini hanya tag yang bisa diubah'
    );
  }
  if (PENDING_ONLY_FIELDS.some((field) => data[field] !== undefined) && asset.status !== 'pending') {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Kode, tanggal, dan nilai perolehan terkunci setelah aset diaktifkan');
  }
  if (data.code !== undefined && data.code !== asset.code) {
    await assertCodeFree(siteId, data.code, asset._id);
  }
  const wasPending = asset.status === 'pending';
  if (data.activation) {
    if (!wasPending && asset.status !== 'active') {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun dan penyusutan aset yang sudah dilepas tidak bisa diubah');
    }
    // checked before anything is saved, against the cost this edit leaves
    await assertActivationInput(
      siteId,
      data.activation,
      data.acquisitionCost ?? asset.acquisitionCost,
      data.acquisitionDate ?? asset.acquisitionDate
    );
  }

  if (data.tags !== undefined) asset.tags = await assertTags(siteId, data.tags);
  [...PROAPPS_FIELDS, ...PENDING_ONLY_FIELDS].forEach((field) => {
    if (data[field] !== undefined) asset[field] = data[field];
  });
  Object.assign(asset, await vendorDetails(siteId, data));
  if (asset.status === 'pending') asset.netBookValue = asset.acquisitionCost;

  if (edited.length > 0) {
    // proapps refuses code, date and cost once the asset is active; they cannot change here either
    const payload = asset.status === 'pending' ? proappsPayload(asset) : omit(proappsPayload(asset), PENDING_ONLY_FIELDS);
    const result = await proappsClient.updateAsset(siteId, asset.externalId, payload);
    if (result.ok) asset.proappsSyncedAt = new Date();
    asset.proappsSyncError = result.error;
  }
  await asset.save();

  // a pending asset that gets its accounts and depreciation is activated; an active one is reconfigured
  if (data.activation) {
    if (wasPending) await activateAsset(siteId, asset._id, data.activation, actorId);
    else await reconfigureAsset(siteId, asset._id, data.activation, actorId);
  }

  return getAssetById(asset._id, siteId);
};

const todayJakarta = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

/**
 * The depreciation of an asset that is due (up to last month) but not booked yet, for its detail screen.
 * @param {Object} asset
 * @returns {{months: number, amount: number, upTo: string}}
 */
const getDepreciationDue = (asset) => {
  const upTo = previousMonth(todayJakarta());
  const due = asset.status === 'active' ? installmentsDue(asset, upTo) : [];
  return { months: due.length, amount: round2(due.reduce((sum, row) => sum + row.amount, 0)), upTo };
};

const getAssets = async (
  siteId,
  { page = 1, limit = 10, search, category, status, sortBy = 'createdAt', sortOrder = 'desc' }
) => {
  const filter = { site: new mongoose.Types.ObjectId(siteId) };

  if (status) filter.status = status;
  if (category) filter.categoryCode = category;
  if (search) {
    const regex = { $regex: escapeRegex(String(search)), $options: 'i' };
    filter.$or = [{ name: regex }, { code: regex }];
  }

  const [data, total] = await Promise.all([
    Asset.find(filter)
      .sort({ [sortBy]: sortOrder === 'asc' ? 1 : -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select('-schedule'),
    Asset.countDocuments({ ...filter, deleted: false }),
  ]);

  // the list shows depreciation that is due but not booked, like the detail (zero for an asset that is not active)
  const issues = await getAccountIssues(siteId, data);
  const rows = data.map((asset) => ({
    ...asset.toJSON(),
    depreciationDue: getDepreciationDue(asset),
    accountIssues: issues.get(String(asset._id)) || [],
  }));

  return { data: rows, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
};

/**
 * Book the monthly depreciation of one asset: a journal per month (debit the expense, credit the accumulated
 * depreciation) dated on the last day of the month, and the asset's accumulated depreciation and book value follow,
 * all in one transaction. A month is booked once (the journal has a fixed `externalId`).
 * @returns {Promise<{months: number, amount: number}>}
 */
const postAssetDepreciation = async (siteId, assetId, due, actorId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const asset = await Asset.findOne({ _id: assetId, site: siteId }).session(session);
    const label = `${asset.code} - ${asset.name}`;
    const tags = asset.tags.map((tag) => String(tag._id || tag));
    // one after the other: each journal takes its number from the one before
    await due.reduce(
      (previous, { month, amount }) =>
        previous.then(() => {
          const description = `Penyusutan Aset ${label} ${monthLabel(moment.utc(`${month}-01`))}`;
          return journalService.createJournalTransaction(
            {
              site: siteId,
              transactionDate: lastDayOf(month),
              notes: description,
              transactionDetail: [
                { account: asset.deprExpenseAccount, description, debit: amount, credit: 0 },
                { account: asset.accumDeprAccount, description, debit: 0, credit: amount },
              ],
              tags,
              sourceType: JOURNAL_SOURCE.DEPRECIATION,
              sourceId: asset._id,
              externalId: `asset-${asset._id}-depr-${month}`,
            },
            session,
            actorId
          );
        }),
      Promise.resolve()
    );
    const amount = round2(due.reduce((sum, row) => sum + row.amount, 0));
    asset.accumulatedDepreciation = round2(asset.accumulatedDepreciation + amount);
    asset.netBookValue = round2(asset.acquisitionCost - asset.accumulatedDepreciation);
    asset.depreciatedThrough = due[due.length - 1].month;
    await asset.save({ session });
    await session.commitTransaction();
    return { months: due.length, amount };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Book the depreciation that is due for the active assets of a site, up to and including `upTo` (default: last
 * month, the last one that is over). Safe to run again: a booked month is never booked twice. An asset whose
 * journal cannot be booked (a locked period, a missing account) is reported and the others still go on.
 * @param {string} siteId
 * @param {Object} [options]
 * @param {string} [options.upTo] - `YYYY-MM`, not after last month
 * @param {string} [options.assetId] - only this asset
 * @param {boolean} [options.dryRun] - only report what would be booked
 * @param {string|null} [actorId]
 * @returns {Promise<{upTo: string, assets: number, months: number, amount: number, failed: Array, plan: Array}>}
 */
const postDepreciation = async (siteId, { upTo, assetId, dryRun = false } = {}, actorId = null) => {
  const lastOver = previousMonth(todayJakarta());
  const until = upTo || lastOver;
  if (until > lastOver) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Penyusutan hanya bisa dibukukan sampai bulan lalu, bulan berjalan belum selesai'
    );
  }
  const filter = { site: siteId, status: 'active', depreciationMethod: { $ne: 'none' }, usefulLifeYears: { $gt: 0 } };
  if (assetId) filter._id = assetId;
  const assets = await Asset.find(filter).setOptions({ autopopulate: false }).lean();
  const accountIssues = await getAccountIssues(siteId, assets);

  const result = { upTo: until, assets: 0, months: 0, amount: 0, failed: [], plan: [] };
  // assets one after the other, so a long run does not open a transaction for each at the same time
  await assets.reduce(
    (previous, asset) =>
      previous.then(async () => {
        const due = installmentsDue(asset, until);
        if (due.length === 0) return;
        const amount = round2(due.reduce((sum, row) => sum + row.amount, 0));
        result.plan.push({
          code: asset.code,
          months: due.length,
          from: due[0].month,
          to: due[due.length - 1].month,
          amount,
        });
        if (dryRun) return;
        if (!asset.deprExpenseAccount || !asset.accumDeprAccount) {
          result.failed.push({ code: asset.code, message: 'Akun beban atau akumulasi penyusutan belum diatur' });
          return;
        }
        const issue = (accountIssues.get(String(asset._id)) || [])[0];
        if (issue) {
          result.failed.push({
            code: asset.code,
            message: `Akun aset tidak valid, perbaiki lewat Ubah Akun. ${issue.message}`,
          });
          return;
        }
        try {
          const posted = await postAssetDepreciation(siteId, asset._id, due, actorId);
          result.assets += 1;
          result.months += posted.months;
          result.amount = round2(result.amount + posted.amount);
        } catch (error) {
          result.failed.push({ code: asset.code, from: due[0].month, message: error.message });
        }
      }),
    Promise.resolve()
  );
  if (dryRun) {
    result.assets = result.plan.length;
    result.months = result.plan.reduce((sum, row) => sum + row.months, 0);
    result.amount = round2(result.plan.reduce((sum, row) => sum + row.amount, 0));
  }
  return result;
};

/**
 * Whether the asset can be deleted from the books side (the shown `deletion` of an asset). Proapps is asked
 * separately, only when the asset is really deleted.
 * @param {Object} asset
 * @param {ClientSession} [session]
 * @returns {Promise<{allowed: boolean, reason: string|null}>}
 */
const getDeletionStatus = async (asset, session = null) => {
  const [journals, report] = await Promise.all([
    JournalTransaction.find({ sourceId: asset._id, status: 'ACTIVE' }).select('sourceType').session(session).lean(),
    AssetReport.exists({
      site: asset.site,
      asset: asset._id,
      status: { $in: [REPORT_STATUS.PENDING_APPROVAL, REPORT_STATUS.APPROVED] },
    }),
  ]);
  const reason = deletionBlocker(asset, { journalSources: journals.map((j) => j.sourceType), hasReport: !!report });
  return { allowed: reason === null, reason };
};

// both apps must agree: an asset with activity in proapps (inspections, tickets) is not deleted here
const assertProappsAllowsDelete = async (siteId, externalId) => {
  if (!proappsClient.inProapps(externalId)) return;
  const check = await proappsClient.checkDeletable(siteId, externalId);
  if (check.ok) return;
  if (check.status === 0) {
    throw new ApiError(
      httpStatus.SERVICE_UNAVAILABLE,
      'Proapps tidak terjangkau, jadi belum bisa dipastikan aset ini belum punya kegiatan di sana. Coba lagi nanti'
    );
  }
  if (check.status === 404) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Proapps belum mendukung pengecekan hapus aset. Hapus lewat Proapps');
  }
  throw new ApiError(httpStatus.BAD_REQUEST, `Aset ini punya kegiatan di Proapps (${check.error})`);
};

/**
 * Delete an asset that was entered by mistake. Allowed only while nothing has happened to it (see `deletionBlocker`)
 * and while proapps has no activity on it. An active asset's purchase journal is reversed; the reversal and the
 * deletion commit together. The asset is kept (soft delete) with who deleted it and why.
 * @param {string} siteId
 * @param {string} assetId
 * @param {{reason: string}} data
 * @param {string|null} actorId
 * @param {{byProapps?: boolean}} [options] - proapps asked for the delete: it already checked and archives its own side
 * @returns {Promise<Asset>}
 */
const deleteAsset = async (siteId, assetId, { reason }, actorId = null, { byProapps = false } = {}) => {
  const found = await Asset.findOne({ _id: assetId, site: siteId });
  if (!found) throw new ApiError(httpStatus.NOT_FOUND, 'Aset tidak ditemukan');
  const before = await getDeletionStatus(found);
  if (!before.allowed) throw new ApiError(httpStatus.BAD_REQUEST, before.reason);
  if (!byProapps) await assertProappsAllowsDelete(siteId, found.externalId);

  const session = await mongoose.startSession();
  session.startTransaction();
  let asset;
  try {
    asset = await Asset.findOne({ _id: assetId, site: siteId }).session(session);
    // checked again inside the transaction, so a journal made since the first check is not missed
    const status = await getDeletionStatus(asset, session);
    if (!status.allowed) throw new ApiError(httpStatus.BAD_REQUEST, status.reason);

    const purchases = await JournalTransaction.find({
      sourceId: asset._id,
      sourceType: JOURNAL_SOURCE.PURCHASE,
      status: 'ACTIVE',
    })
      .select('_id')
      .session(session)
      .lean();
    // the journals are reversed one by one, in the same transaction (a locked period or a reconciled line stops it)
    await purchases.reduce(
      (previous, journal) =>
        previous.then(() =>
          journalService.voidJournalTransaction(journal._id, actorId, { session, bypassSourceBlock: true })
        ),
      Promise.resolve()
    );

    Object.assign(asset, { deleted: true, deletedAt: new Date(), deleteReason: reason, deletedBy: actorId || null });
    await asset.save({ session });
    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  if (!byProapps && proappsClient.inProapps(asset.externalId)) {
    // the books are the record: if proapps cannot archive its side now, the failure stays on the deleted asset
    const result = await proappsClient.removeAsset(siteId, asset.externalId, { reason });
    if (!result.ok) {
      asset.proappsSyncError = result.error;
      await asset.save();
    }
  }
  return asset;
};

/** Type of a disposal that has no berita acara: sold (a price), fully depreciated (nothing left) or scrapped. */
const defaultDisposalType = (price, bookValue) => {
  if (price > 0) return 'sold';
  return round2(bookValue) === 0 ? 'fully_depreciated' : 'scrapped';
};

/** The account the site maps for the gain or loss on disposing an asset, or null when none is set. */
const defaultGainLossAccount = async (siteId, session = null) => {
  const mapping = await AccountMapping.findOne({ site: siteId, key: 'asset_disposal_gain_loss' })
    .select('account')
    .session(session)
    .lean();
  return mapping && mapping.account ? mapping.account : null;
};

/**
 * What disposing an asset would book, without booking it: the depreciation still to catch up, the book value and
 * the gain or loss. It uses the same figures as the disposal itself.
 * @param {string} siteId
 * @param {string} assetId
 * @param {{disposalDate: Date, disposalPrice: number}} data
 * @returns {Promise<Object>}
 */
const getDisposalPreview = async (siteId, assetId, data) => {
  const asset = await Asset.findOne({ _id: assetId, site: siteId }).lean();
  if (!asset) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Aset tidak ditemukan');
  }
  if (asset.status !== 'active') {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Hanya aset aktif yang bisa dilepas');
  }
  if (moment(data.disposalDate).isBefore(asset.acquisitionDate, 'day')) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal pelepasan tidak boleh sebelum tanggal perolehan');
  }
  const { months, accumulated, catchUp, bookValue, gainLoss } = disposalFigures(
    asset,
    data.disposalDate,
    data.disposalPrice
  );
  return {
    acquisitionCost: asset.acquisitionCost,
    depreciationMonths: months,
    catchUpDepreciation: catchUp,
    accumulatedDepreciation: accumulated,
    bookValue,
    disposalPrice: data.disposalPrice,
    gainLoss,
  };
};

/**
 * What proapps is told when an asset leaves the books: date, type and, when a berita acara backs it, its number and
 * PDF (base64). Reads the report again so the PDF carries the approval signatures. A PDF that fails is left out: the
 * status itself must still go through.
 */
const disposedPayload = async (siteId, asset) => {
  const payload = {
    status: 'disposed',
    disposalDate: dateOnly(asset.disposalDate),
    disposalType: asset.disposalType,
    reportNumber: null,
    reportPdf: null,
  };
  if (!asset.disposalReport) return payload;
  try {
    // lazy: the report service needs this one
    // eslint-disable-next-line global-require
    const { getAssetReportById } = require('../assetReport/assetReport.service');
    // eslint-disable-next-line global-require
    const { printAssetReport } = require('../assetReport/assetReport.print');
    const report = await getAssetReportById(asset.disposalReport, siteId);
    payload.reportNumber = report.number;
    const { buffer } = await printAssetReport(report.toJSON(), siteId);
    payload.reportPdf = buffer.toString('base64');
  } catch (error) {
    logger.warn(`BAPP of asset ${asset.code} not sent to proapps: ${error.message}`);
  }
  return payload;
};

/**
 * Dispose (sell or scrap) an active asset. Depreciation is first booked up to the month before the disposal
 * month, then one journal removes the asset and its accumulated depreciation and books the gain or loss.
 * @param {string} siteId
 * @param {string} assetId
 * @param {Object} data - disposalDate, disposalPrice, proceedsAccount, gainLossAccount
 * @param {string|null} actorId
 * @param {Object} [hooks] - from an approved berita acara: `type` (damaged | lost), `report` (the report document),
 *   `beforeCommit(session, figures)` runs inside the disposal transaction, so the report and the disposal commit together
 * @returns {Promise<Asset>}
 */
const disposeAsset = async (siteId, assetId, data, actorId = null, hooks = {}) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  let asset;
  try {
    asset = await Asset.findOne({ _id: assetId, site: siteId }).session(session);
    if (!asset) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Aset tidak ditemukan');
    }
    if (asset.status !== 'active') {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Hanya aset aktif yang bisa dilepas');
    }
    if (moment(data.disposalDate).isBefore(asset.acquisitionDate, 'day')) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal pelepasan tidak boleh sebelum tanggal perolehan');
    }
    if (data.disposalPrice > 0 && !data.proceedsAccount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun penerimaan hasil penjualan wajib diisi');
    }

    const cost = asset.acquisitionCost;
    const { accumulated, catchUp, gainLoss, lastMonth } = disposalFigures(asset, data.disposalDate, data.disposalPrice);
    // the catch-up depreciation is posted to the saved accounts, so they must be valid ones
    const [accountIssue] = catchUp > 0 ? (await getAccountIssues(siteId, [asset])).get(String(asset._id)) || [] : [];
    if (accountIssue) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Akun aset tidak valid, perbaiki lewat Ubah Akun dulu. ${accountIssue.message}`
      );
    }

    // the gain/loss account is optional on screen: without one the site's default mapping is used
    const gainLossAccount = gainLoss !== 0 ? data.gainLossAccount || (await defaultGainLossAccount(siteId, session)) : null;
    if (gainLoss !== 0 && !gainLossAccount) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Akun laba/rugi pelepasan wajib diisi, atau atur akun "Laba/Rugi Pelepasan Aset" di pemetaan akun'
      );
    }

    const used = [asset.assetAccount, asset.accumDeprAccount, data.proceedsAccount, gainLossAccount].filter(Boolean);
    assertDistinct(used);
    await assertAccounts(siteId, [data.proceedsAccount, gainLossAccount], session);

    const tags = asset.tags.map((tag) => String(tag._id || tag));
    const label = `${asset.code} - ${asset.name}`;

    if (catchUp > 0) {
      const description = `Penyusutan Aset ${label} s/d ${monthLabel(moment.utc([lastMonth.year, lastMonth.month]))}`;
      await journalService.createJournalTransaction(
        {
          site: siteId,
          transactionDate: data.disposalDate,
          notes: description,
          transactionDetail: [
            { account: asset.deprExpenseAccount, description, debit: catchUp, credit: 0 },
            { account: asset.accumDeprAccount, description, debit: 0, credit: catchUp },
          ],
          tags,
          sourceType: JOURNAL_SOURCE.DEPRECIATION,
          sourceId: asset._id,
          externalId: `asset-${asset._id}-depr-before-disposal`,
        },
        session,
        actorId
      );
    }

    // a release with a berita acara names it, so the journal can be traced back to the document
    const releaseName = hooks.report && hooks.report.type === 'sold' ? 'Penjualan' : 'Penghapusan';
    const description = hooks.report ? `${releaseName} Aset ${label} (${hooks.report.number})` : `Pelepasan Aset ${label}`;
    const lines = [
      { account: asset.accumDeprAccount, debit: accumulated, credit: 0 },
      { account: data.proceedsAccount, debit: data.disposalPrice, credit: 0 },
      { account: gainLossAccount, debit: gainLoss < 0 ? -gainLoss : 0, credit: gainLoss > 0 ? gainLoss : 0 },
      { account: asset.assetAccount, debit: 0, credit: cost },
    ]
      .filter((line) => line.account && (line.debit > 0 || line.credit > 0))
      .map((line) => ({ ...line, description }));
    await journalService.createJournalTransaction(
      {
        site: siteId,
        transactionDate: data.disposalDate,
        notes: description,
        transactionDetail: lines,
        tags,
        sourceType: JOURNAL_SOURCE.DISPOSAL,
        sourceId: asset._id,
        externalId: `asset-${asset._id}-disposal`,
      },
      session,
      actorId
    );

    Object.assign(asset, {
      status: 'disposed',
      disposalDate: data.disposalDate,
      disposalPrice: data.disposalPrice,
      disposalGainLoss: gainLoss,
      disposalProceedsAccount: data.proceedsAccount || null,
      disposalGainLossAccount: gainLossAccount || null,
      accumulatedDepreciation: accumulated,
      netBookValue: 0,
      monthlyEstimate: 0,
      disposalType: hooks.type || defaultDisposalType(data.disposalPrice, cost - accumulated),
      disposalReport: hooks.report ? hooks.report._id : null,
    });
    await asset.save({ session });
    if (hooks.beforeCommit)
      await hooks.beforeCommit(session, { accumulated, bookValue: round2(cost - accumulated), gainLoss });

    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  // eslint-disable-next-line no-use-before-define
  await pushToProapps(siteId, asset);

  return asset;
};

/**
 * Bring proapps up to date with the asset, best effort (the outcome is stored on the asset, nothing throws).
 * An asset made here that never reached proapps (it was down, or answered an error) is created there first, then
 * the asset's status (active / disposed) is sent. Assets that came from proapps already exist there.
 * Safe to run again: the scheduler retries every asset that still carries an error.
 */
const pushToProapps = async (siteId, asset) => {
  let result = { ok: true, error: null };
  if (asset.source === 'jurnal' && !proappsClient.inProapps(asset.externalId)) {
    result = await proappsClient.createAsset(siteId, {
      accountingAssetId: String(asset._id),
      ...proappsPayload(asset.toObject()),
    });
    if (result.ok) Object.assign(asset, { externalId: String(result.data.data.externalId) });
  }
  if (result.ok && asset.status === 'active') {
    result = await proappsClient.notifyStatus(siteId, asset.externalId, { status: 'active' });
  } else if (result.ok && asset.status === 'disposed') {
    result = await proappsClient.notifyStatus(siteId, asset.externalId, await disposedPayload(siteId, asset));
  }
  Object.assign(asset, {
    proappsSyncedAt: result.ok ? new Date() : asset.proappsSyncedAt,
    proappsSyncError: result.error,
  });
  await asset.save();
  return result.ok;
};

/** Retry the assets made here whose last proapps call failed. Returns how many are in sync now. */
const retryProappsSync = async () => {
  const assets = await Asset.find({ source: 'jurnal', deleted: false, proappsSyncError: { $ne: null } });
  const results = await assets.reduce(
    (previous, asset) => previous.then(async (count) => count + ((await pushToProapps(String(asset.site), asset)) ? 1 : 0)),
    Promise.resolve(0)
  );
  return results;
};

/**
 * Journals this app posted for the asset (purchase, later depreciation and disposal), oldest first.
 * @param {string} siteId
 * @param {string} assetId
 * @returns {Promise<JournalTransaction[]>}
 */
const getAssetJournals = async (siteId, assetId) => {
  const asset = await getAssetById(assetId, siteId);
  const own = { site: siteId, sourceId: asset._id, sourceType: { $in: Object.values(JOURNAL_SOURCE) } };
  const ids = (await JournalTransaction.find(own).select('_id')).map((journal) => journal._id);
  // a voided journal comes with its reversal, which carries no source of its own
  return JournalTransaction.find({ $or: [own, { site: siteId, reverses: { $in: ids } }] }).sort({ createdAt: 1 });
};

module.exports = {
  getAccountIssues,
  pushToProapps,
  retryProappsSync,
  disposedPayload,
  syncAssets,
  getAssets,
  getAssetById,
  getSummary,
  getAssetSchedule,
  activateAsset,
  createAsset,
  updateAsset,
  disposeAsset,
  getDisposalPreview,
  getDeletionStatus,
  getDepreciationDue,
  postDepreciation,
  deleteAsset,
  getAssetByExternalId,
  getAssetJournals,
};
