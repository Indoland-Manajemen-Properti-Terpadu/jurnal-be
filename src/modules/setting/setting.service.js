const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { NumberFormat, AccountMapping, GeneralSetting } = require('./setting.model');
const { Site } = require('../../models/site.model');
const { Account } = require('../account/account.model');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { getNormalBalance, assertPostableAccounts, isHeadAccount, NORMAL_BALANCE } = require('../account/account.hierarchy');
const { numberTypesOf } = require('./setting.numberTypes');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { ld } = require('../../utils/lodash');
const { normalizePrecision, normalizeNegativeFormat } = require('../../utils/money');
const { UNBILLED_PAYABLE_KEY, isUnbilledPayableAccountChange } = require('./setting.accountMappingGuard');
const { isAdvanceAccount } = require('../pettyCash/pettyCashAdvance.accounting');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

// ===========================
// NUMBER FORMAT
// ===========================

/**
 * Create a number format
 * @param {Object} payload
 * @returns {Promise<NumberFormat>}
 */
const createNumberFormat = async (payload, session = null) => {
  const existing = await NumberFormat.findOne({
    site: payload.site,
    deleted: { $ne: true },
    $or: [{ type: payload.type }, { prefix: payload.prefix, suffix: payload.suffix || '' }],
  }).session(session);
  if (existing) throw new ApiError(409, 'Jenis dokumen atau kombinasi prefix dan suffix sudah dipakai.');
  const values = { ...payload, currentNumber: payload.startNumber || 1 };
  const nf = session ? (await NumberFormat.create([values], { session }))[0] : await NumberFormat.create(values);
  return nf;
};

/**
 * Get all number formats by site and type
 * @param {string} siteId
 * @param {string} type - 'invoice' | 'transaction'
 * @returns {Promise<Array<NumberFormat>>}
 */
const getNumberFormats = async (siteId, type) => {
  const filter = {
    site: toObjectId(siteId, 'siteId'),
  };
  if (type) filter.type = type;
  const data = await NumberFormat.find(filter).sort({
    createdAt: -1,
  });
  return data;
};

/**
 * Every document type that has a number format, with the default number and the format the site set for it.
 * @param {string} siteId
 */
const getNumberTypes = async (siteId) => {
  const formats = await NumberFormat.find({ site: toObjectId(siteId, 'siteId') }).lean();
  return numberTypesOf(formats);
};

/**
 * Get active number format by type
 * @param {string} siteId
 * @param {string} type - 'invoice' | 'transaction'
 * @returns {Promise<NumberFormat|null>}
 */
const getActiveNumberFormat = async (siteId, type) => {
  const nf = await NumberFormat.findOne({
    site: toObjectId(siteId, 'siteId'),
    type,
    status: 'active',
  });
  return nf;
};

/**
 * Get number format by id
 * @param {string} numberFormatId
 * @param {string} siteId
 * @returns {Promise<NumberFormat>}
 */
const getNumberFormatById = async (numberFormatId, siteId) => {
  const nf = await NumberFormat.findOne({
    _id: toObjectId(numberFormatId, 'numberFormatId'),
    site: toObjectId(siteId, 'siteId'),
  });
  if (!nf) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Number format not found');
  }
  return nf;
};

/**
 * Update number format by id
 * @param {string} numberFormatId
 * @param {Object} payload
 * @param {string} siteId
 * @returns {Promise<NumberFormat>}
 */
const updateNumberFormatById = async (numberFormatId, payload, siteId) => {
  const nf = await getNumberFormatById(numberFormatId, siteId);

  // If activating this format, deactivate others of the same type
  if (payload.status === 'active' && nf.status !== 'active') {
    await NumberFormat.updateMany(
      {
        site: nf.site,
        type: nf.type,
        _id: {
          $ne: nf._id,
        },
        status: 'active',
      },
      {
        status: 'inactive',
      }
    );
  }

  Object.assign(nf, payload);
  await nf.save();
  return nf;
};

/**
 * Delete number format by id
 * @param {string} numberFormatId
 * @param {string} siteId
 * @returns {Promise<NumberFormat>}
 */
const deleteNumberFormatById = async (numberFormatId, siteId) => {
  const nf = await getNumberFormatById(numberFormatId, siteId);
  await nf.delete();
  return nf;
};

/**
 * Generate the next number from the active format and increment the counter
 * @param {string} siteId
 * @param {string} type - 'invoice' | 'transaction'
 * @returns {Promise<string>}
 */
const generateNextNumber = async (siteId, type) => {
  const nf = await getActiveNumberFormat(siteId, type);
  if (!nf) {
    throw new ApiError(httpStatus.BAD_REQUEST, `No active ${type} number format configured`);
  }
  const formatted = nf.generateNumber();
  nf.currentNumber += 1;
  await nf.save();
  return formatted;
};

// ===========================
// ACCOUNT MAPPING
// ===========================

const assertUnbilledPayableMappingChangeAllowed = async (mapping, nextAccountId, siteId, session = null) => {
  if (!isUnbilledPayableAccountChange(mapping, nextAccountId)) return;

  const query = PurchaseOrder.aggregate([
    { $match: { site: toObjectId(siteId, 'siteId'), deleted: { $ne: true } } },
    { $unwind: '$items' },
    {
      $match: {
        $expr: {
          $gt: [{ $ifNull: ['$items.accruedAmount', 0] }, { $ifNull: ['$items.accrualClearedAmount', 0] }],
        },
      },
    },
    { $project: { transactionNumber: 1 } },
    { $limit: 1 },
  ]);
  if (session) query.session(session);
  const [openAccrual] = await query;
  if (openAccrual) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Mapping ${UNBILLED_PAYABLE_KEY} tidak dapat diubah: masih ada akrual pembelian terbuka (${openAccrual.transactionNumber}). Selesaikan tagihan atau gunakan migrasi terkontrol setelah rekonsiliasi.`
    );
  }

  const balanceQuery = JournalTransactionDetail.aggregate([
    {
      $match: {
        site: toObjectId(siteId, 'siteId'),
        account: toObjectId(mapping.account._id || mapping.account, 'accountId'),
        deleted: { $ne: true },
      },
    },
    { $group: { _id: null, debit: { $sum: '$debit' }, credit: { $sum: '$credit' } } },
  ]);
  if (session) balanceQuery.session(session);
  const [balance] = await balanceQuery;
  if (balance && Math.abs(balance.debit - balance.credit) > 0.000001) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Mapping ${UNBILLED_PAYABLE_KEY} tidak dapat diubah: saldo akun lama belum nol. Rekonsiliasi dan reklasifikasi saldo terlebih dahulu.`
    );
  }
};

/**
 * Get account mappings by site; Midtrans withdrawal is only visible for externally linked sites.
 * @param {string} siteId
 * @returns {Promise<Array<AccountMapping>>}
 */
const getAccountMappings = async (siteId) => {
  const siteObjectId = toObjectId(siteId, 'siteId');
  const site = await Site.findById(siteObjectId).select('external_site_id').lean();
  const filter = { site: siteObjectId };
  if (typeof site?.external_site_id !== 'string' || !site.external_site_id.trim()) {
    filter.key = { $ne: 'midtrans_withdrawal_destination' };
  }

  const data = await AccountMapping.find(filter)
    .setOptions({
      autopopulate: false,
    })
    .populate({
      path: 'account',
      select: 'accountNumber name',
      options: {
        autopopulate: false,
      },
    })
    .sort({
      group: 1,
      key: 1,
    });
  return ld.groupBy(data, 'group');
};

/**
 * Get account mapping by key
 * @param {string} siteId
 * @param {string} key
 * @returns {Promise<AccountMapping>}
 */
const getAccountMappingByKey = async (siteId, key) => {
  const mapping = await AccountMapping.findOne({
    site: toObjectId(siteId, 'siteId'),
    key,
  });
  if (!mapping) {
    throw new ApiError(httpStatus.NOT_FOUND, `Account mapping for "${key}" not found`);
  }
  return mapping;
};

/**
 * Update account mapping — only the account reference can be changed
 * @param {string} mappingId
 * @param {string} accountId
 * @param {string} siteId
 * @returns {Promise<AccountMapping>}
 */
const updateAccountMapping = async (mappingId, accountId, siteId) => {
  const mapping = await AccountMapping.findOne({
    _id: toObjectId(mappingId, 'mappingId'),
    site: toObjectId(siteId, 'siteId'),
  });
  if (!mapping) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Account mapping not found');
  }

  await assertUnbilledPayableMappingChangeAllowed(mapping, accountId, siteId);

  // Validate account belongs to site and matches isDebit requirement
  if (accountId) {
    const account = await Account.findOne({
      _id: accountId,
      site: siteId,
    });

    if (!account) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Account not found');
    }
    await assertPostableAccounts([account.id]);
    if (mapping.key === 'petty_cash_advance' && !isAdvanceAccount(account)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Uang Muka Karyawan harus memakai akun piutang atau aktiva lancar lainnya yang aktif, bukan akun induk atau kontra'
      );
    }
    if (account.category) {
      // For contra accounts the position is reversed
      const effectiveIsDebit = getNormalBalance(account) === NORMAL_BALANCE.DEBIT;
      if (effectiveIsDebit !== mapping.isDebit) {
        const expectedPosition = mapping.isDebit ? 'debit' : 'credit';
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Account mapping "${mapping.label}" requires a ${expectedPosition} account`
        );
      }
    }
  }

  mapping.account = accountId || null;
  await mapping.save();
  // return mapping;

  return AccountMapping.findById(mapping._id)
    .setOptions({
      autopopulate: false,
    })
    .populate({
      path: 'account',
      select: 'accountNumber name',
      options: {
        autopopulate: false,
      },
    });
};

/**
 * Batch update account mappings
 * @param {Array<{id, account}>} mappings
 * @param {string} siteId
 * @returns {Promise<Array<AccountMapping>>}
 */
const batchUpdateAccountMappings = async (mappings, siteId) => {
  const protectedMapping = await AccountMapping.findOne({
    site: toObjectId(siteId, 'siteId'),
    key: UNBILLED_PAYABLE_KEY,
    _id: { $in: mappings.map((mapping) => toObjectId(mapping.id, 'mappingId')) },
  });
  if (protectedMapping) {
    // Reject before saving any other mapping in this batch.
    // eslint-disable-next-line no-restricted-syntax
    for (const mapping of mappings.filter((item) => String(item.id) === String(protectedMapping._id))) {
      // eslint-disable-next-line no-await-in-loop
      await assertUnbilledPayableMappingChangeAllowed(protectedMapping, mapping.account, siteId);
    }
  }
  const results = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const m of mappings) {
    // eslint-disable-next-line no-await-in-loop
    const updated = await updateAccountMapping(m.id, m.account, siteId);
    results.push(updated);
  }
  return results;
};

// Default accounts must be postable: never a head account (an account that has sub accounts in the default COA).
const DEFAULT_ACCOUNT_MAPPINGS = [
  {
    key: 'midtrans_withdrawal_destination',
    label: 'Akun Tujuan Withdrawal Midtrans',
    group: 'other',
    isDebit: true,
    accountNumber: null,
  },
  // stock opname: the account of a difference follows its reason (Settings > Persediaan > Akun selisih opname)
  { key: 'opname_rusak', label: 'Selisih opname: Rusak', group: 'inventory', isDebit: true, accountNumber: '6-60006' },
  {
    key: 'opname_kedaluwarsa',
    label: 'Selisih opname: Kedaluwarsa',
    group: 'inventory',
    isDebit: true,
    accountNumber: '6-60006',
  },
  { key: 'opname_hilang', label: 'Selisih opname: Hilang', group: 'inventory', isDebit: true, accountNumber: '8-10006' },
  {
    key: 'opname_salah_catat',
    label: 'Selisih opname: Salah catat',
    group: 'inventory',
    isDebit: true,
    accountNumber: '8-10001',
  },
  {
    key: 'opname_ditemukan',
    label: 'Selisih opname: Ditemukan',
    group: 'inventory',
    isDebit: false,
    accountNumber: '8-10001',
  },
  { key: 'opname_lainnya', label: 'Selisih opname: Lainnya', group: 'inventory', isDebit: true, accountNumber: '8-10001' },
  // Penjualan
  {
    key: 'sales_revenue',
    label: 'Pendapatan Penjualan',
    group: 'sales',
    isDebit: false,
    accountNumber: '4-10001',
  },
  {
    key: 'sales_discount',
    label: 'Diskon Penjualan',
    group: 'sales',
    isDebit: true,
    accountNumber: '4-30000',
  },
  {
    key: 'sales_return',
    label: 'Retur Penjualan',
    group: 'sales',
    isDebit: true,
    accountNumber: '4-30001',
  },
  {
    key: 'sales_shipping',
    label: 'Pengiriman Penjualan',
    group: 'sales',
    isDebit: true,
    accountNumber: '5-10005',
  },
  {
    key: 'sales_advance_payment',
    label: 'Pembayaran di Muka',
    group: 'sales',
    isDebit: false,
    accountNumber: '2-30000',
  },
  {
    key: 'sales_unbilled_revenue',
    label: 'Penjualan Belum Ditagih',
    group: 'sales',
    isDebit: false,
    accountNumber: '2-40006',
  },
  {
    key: 'sales_unbilled_receivable',
    label: 'Piutang Belum Ditagih',
    group: 'sales',
    isDebit: true,
    accountNumber: '1-10200',
  },
  {
    key: 'sales_tax_payable',
    label: 'Hutang Pajak Penjualan',
    group: 'sales',
    isDebit: false,
    accountNumber: '2-50006',
  },
  {
    key: 'sales_withholding_receivable',
    label: 'Pajak Dibayar di Muka PPh (Dipotong Pelanggan)',
    group: 'sales',
    isDebit: true,
    accountNumber: '1-10405',
  },
  {
    key: 'late_fee_revenue',
    label: 'Pendapatan Denda',
    group: 'sales',
    isDebit: false,
    accountNumber: '7-10002',
  },
  {
    key: 'late_fee_receivable',
    label: 'Piutang Denda',
    group: 'sales',
    isDebit: true,
    accountNumber: '1-10105',
  },
  {
    // Selisih lebih bayar dari pelanggan (pembayaran > sisa invoice). Liabilitas, bukan pendapatan.
    key: 'sales_overpayment',
    label: 'Kelebihan Pembayaran Pelanggan',
    group: 'sales',
    isDebit: false,
    accountNumber: '2-40005',
  },
  {
    // Saldo Deposit Monthly unit (proapps). Liabilitas: dikredit saat top up dibayar, didebit saat membayar tagihan.
    key: 'customer_deposit',
    label: 'Deposit Monthly Unit',
    group: 'sales',
    isDebit: false,
    accountNumber: '2-40008',
  },
  // Fit Out
  {
    key: 'fitout_deposit',
    label: 'Deposit Fit Out',
    group: 'fitout',
    isDebit: false,
    accountNumber: '2-40001',
  },
  {
    key: 'fitout_penalty_revenue',
    label: 'Pendapatan Denda Fit Out',
    group: 'fitout',
    isDebit: false,
    accountNumber: '4-20001',
  },
  {
    key: 'fitout_refund_account',
    label: 'Akun Refund Deposit Fit Out',
    group: 'fitout',
    isDebit: true,
    accountNumber: '1-10001',
  },
  // Pembelian
  {
    key: 'purchase_cogs',
    label: 'Pembelian (COGS)',
    group: 'purchase',
    isDebit: true,
    accountNumber: '5-10001',
  },
  {
    key: 'purchase_inventory_adjustment',
    label: 'Penyesuaian Harga Persediaan Pembelian',
    group: 'purchase',
    isDebit: true,
    accountNumber: '8-10001',
  },
  {
    key: 'purchase_shipping',
    label: 'Pengiriman Pembelian',
    group: 'purchase',
    isDebit: true,
    accountNumber: '5-10005',
  },
  {
    key: 'purchase_advance_payment',
    label: 'Uang Muka Pembelian',
    group: 'purchase',
    isDebit: true,
    accountNumber: '1-10403',
  },
  {
    key: 'purchase_unbilled_payable',
    label: 'Barang Diterima Belum Ditagih',
    group: 'purchase',
    isDebit: false,
    accountNumber: '2-10150',
  },
  {
    key: 'purchase_retention_payable',
    label: 'Hutang Retensi Pembelian',
    group: 'purchase',
    isDebit: false,
    accountNumber: '2-10151',
  },
  {
    key: 'purchase_tax',
    label: 'Pajak Pembelian',
    group: 'purchase',
    isDebit: true,
    accountNumber: '1-10407',
  },
  {
    key: 'purchase_discount',
    label: 'Diskon Pembelian',
    group: 'purchase',
    isDebit: false,
    accountNumber: '5-10003',
  },
  {
    key: 'purchase_withholding_payable',
    label: 'Hutang PPh Pembelian (Dipotong dari Vendor)',
    group: 'purchase',
    isDebit: false,
    accountNumber: '2-50003',
  },
  // AR/AP
  {
    key: 'accounts_receivable',
    label: 'Piutang Usaha',
    group: 'ar_ap',
    isDebit: true,
    accountNumber: '1-10108',
  },
  {
    key: 'accounts_payable',
    label: 'Hutang Usaha',
    group: 'ar_ap',
    isDebit: false,
    accountNumber: '2-20200',
  },
  // Persediaan
  {
    key: 'inventory',
    label: 'Persediaan',
    group: 'inventory',
    isDebit: true,
    accountNumber: '1-10300',
  },
  {
    key: 'inventory_general',
    label: 'Persediaan Umum',
    group: 'inventory',
    isDebit: true,
    accountNumber: '1-10300',
  },
  {
    key: 'inventory_adjustment',
    label: 'Penyesuaian Persediaan (selisih stok)',
    group: 'inventory',
    isDebit: true,
    accountNumber: '8-10001',
  },
  {
    key: 'sales_cogs',
    label: 'Harga Pokok Penjualan (HPP)',
    group: 'inventory',
    isDebit: true,
    accountNumber: '5-10006',
  },
  {
    key: 'inventory_damaged',
    label: 'Persediaan Rusak',
    group: 'inventory',
    isDebit: true,
    accountNumber: '8-10001',
  },
  {
    key: 'inventory_production',
    label: 'Persediaan Produksi',
    group: 'inventory',
    isDebit: true,
    accountNumber: '1-10300',
  },
  // Lainnya
  {
    key: 'default_deposit_account',
    label: 'Kas Utama',
    group: 'other',
    isDebit: true,
    accountNumber: '1-10001',
  },
  {
    key: 'opening_balance_equity',
    label: 'Ekuitas Saldo Awal',
    group: 'other',
    isDebit: false,
    accountNumber: '3-10000',
  },
  {
    key: 'retained_earnings',
    label: 'Laba Ditahan',
    group: 'other',
    isDebit: false,
    accountNumber: '3-10002',
  },
  {
    key: 'fixed_asset',
    label: 'Aset Tetap',
    group: 'other',
    isDebit: true,
    accountNumber: '1-20004',
  },
  {
    // posted by an asset disposal when the user does not pick a gain/loss account
    key: 'asset_disposal_gain_loss',
    label: '(Laba)/Rugi Pelepasan Aset Tetap',
    group: 'other',
    isDebit: true,
    accountNumber: '8-10005',
  },
  {
    key: 'admin_fee_expense',
    label: 'Beban Biaya Admin Bank',
    group: 'other',
    isDebit: true,
    accountNumber: '8-10002',
  },
  // ---- Kas Kecil ----
  {
    key: 'petty_cash_advance',
    label: 'Uang Muka Karyawan (Kasbon Kas Kecil)',
    group: 'other',
    isDebit: true,
    accountNumber: '1-10110',
  },
  {
    // one account both ways: debit = cash short, credit = cash over. No default: the COA has no such account yet
    key: 'petty_cash_variance',
    label: 'Selisih Kas (Kas Kecil, pengaturan lama)',
    group: 'other',
    isDebit: true,
    accountNumber: null,
  },
  {
    key: 'petty_cash_variance_short',
    label: 'Beban Selisih Kas Kurang (Kas Kecil)',
    group: 'other',
    isDebit: true,
    accountNumber: null,
  },
  {
    key: 'petty_cash_variance_over',
    label: 'Pendapatan Selisih Kas Lebih (Kas Kecil)',
    group: 'other',
    isDebit: false,
    accountNumber: null,
  },
  {
    key: 'petty_cash_employee_receivable',
    label: 'Piutang Karyawan (Kasbon Kas Kecil)',
    group: 'other',
    isDebit: true,
    accountNumber: '1-10205',
  },
];

/**
 * Seed default account mappings for a site
 * @param {string} siteId
 * @param {Object} [options]
 * @param {ClientSession} [options.session=null]
 * @param {boolean} [options.forceReset=false]
 * @returns {Promise<void>}
 */
const seedAccountMappings = async (siteId, options = {}) => {
  let session = null;
  if (options && options.session) {
    session = options.session;
  } else if (options && options.constructor && options.constructor.name === 'ClientSession') {
    session = options;
  }
  const forceReset = Boolean(options && options.forceReset);

  const accountNumbers = [...new Set(DEFAULT_ACCOUNT_MAPPINGS.map((m) => m.accountNumber))];

  let accQuery = Account.find({
    site: siteId,
    accountNumber: { $in: accountNumbers },
  });
  if (session) {
    accQuery = accQuery.session(session);
  }
  const accounts = await accQuery;
  const accountMap = new Map();
  accounts.forEach((acc) => {
    // a head account only groups its sub accounts: never a default account (the mapping stays empty instead)
    if (isHeadAccount(acc)) {
      logger.warn(`Account mapping skipped: ${acc.accountNumber} is a head account, choose a sub account`);
      return;
    }
    accountMap.set(acc.accountNumber, acc._id);
  });

  if (forceReset) {
    let protectedQuery = AccountMapping.findOne({ site: siteId, key: UNBILLED_PAYABLE_KEY });
    if (session) protectedQuery = protectedQuery.session(session);
    const protectedMapping = await protectedQuery;
    const defaultMapping = DEFAULT_ACCOUNT_MAPPINGS.find((mapping) => mapping.key === UNBILLED_PAYABLE_KEY);
    if (protectedMapping && defaultMapping) {
      await assertUnbilledPayableMappingChangeAllowed(
        protectedMapping,
        accountMap.get(defaultMapping.accountNumber) || null,
        siteId,
        session
      );
    }
  }

  // eslint-disable-next-line no-restricted-syntax
  for (const mapping of DEFAULT_ACCOUNT_MAPPINGS) {
    let existingQuery = AccountMapping.findOne({
      site: siteId,
      key: mapping.key,
    }).setOptions({ autopopulate: false });
    if (session) {
      existingQuery = existingQuery.session(session);
    }
    // eslint-disable-next-line no-await-in-loop
    const existing = await existingQuery;
    let accountId = accountMap.get(mapping.accountNumber) || null;
    if (
      mapping.key === 'petty_cash_advance' &&
      !isAdvanceAccount(accounts.find((a) => String(a._id) === String(accountId)))
    ) {
      accountId = null;
    }

    if (!existing) {
      if (mapping.key === 'petty_cash_advance' && accountId) {
        // eslint-disable-next-line no-await-in-loop
        await assertPostableAccounts([accountId], { session });
      }
      // eslint-disable-next-line no-await-in-loop
      await AccountMapping.create(
        [
          {
            site: siteId,
            key: mapping.key,
            label: mapping.label,
            group: mapping.group,
            isDebit: mapping.isDebit,
            account: accountId,
          },
        ],
        session ? { session } : {}
      );
      logger.info(`Account mapping seeded: ${mapping.label} -> ${accountId ? mapping.accountNumber : 'null'}`);
    } else {
      let isUpdated = false;
      if (existing.group !== mapping.group) {
        existing.group = mapping.group;
        isUpdated = true;
      }
      const fillEmptyAdvance = mapping.key === 'petty_cash_advance' && !existing.account && accountId;
      if (forceReset || fillEmptyAdvance) {
        if (mapping.key === 'petty_cash_advance' && accountId) {
          // eslint-disable-next-line no-await-in-loop
          await assertPostableAccounts([accountId], { session });
        }
        existing.account = accountId;
        isUpdated = true;
      }
      if (forceReset) {
        existing.label = mapping.label;
        existing.isDebit = mapping.isDebit;
        existing.deleted = false;
        isUpdated = true;
      }
      if (isUpdated) {
        // eslint-disable-next-line no-await-in-loop
        await existing.save(session ? { session } : {});
        logger.info(`Account mapping updated: ${mapping.label} -> ${accountId ? mapping.accountNumber : 'null'}`);
      }
    }
  }
};

/**
 * Reset all account mappings to default for a site
 * @param {string} siteId
 * @param {ClientSession} [session=null]
 * @returns {Promise<void>}
 */
const resetAccountMappings = async (siteId, session = null) => {
  return seedAccountMappings(siteId, { session, forceReset: true });
};

// ===========================
// GENERAL SETTING
// ===========================

/**
 * Get general setting for a site, optionally without creating defaults.
 * @param {string} siteId
 * @returns {Promise<GeneralSetting>}
 */
const getGeneralSetting = async (siteId, { createIfMissing = true } = {}) => {
  let setting = await GeneralSetting.findOne({ site: toObjectId(siteId, 'siteId') });
  if (!setting && createIfMissing) {
    setting = await GeneralSetting.create({ site: siteId });
  }
  return setting;
};

/**
 * Decimal places of money amounts of a site (Settings > General), 2 when not set. Read only: unlike
 * `getGeneralSetting` it does not create the setting, so a report stays a read.
 * @param {string} siteId
 * @returns {Promise<number>} 0..4
 */
const getDecimalPrecision = async (siteId) => {
  const setting = await GeneralSetting.findOne({ site: toObjectId(siteId, 'siteId') }, 'decimalPrecision')
    .setOptions({ autopopulate: false })
    .lean();
  return normalizePrecision(setting && setting.decimalPrecision);
};

/**
 * How a report shows its numbers (Settings > General): decimal places and the sign of a negative amount. One read,
 * and like `getDecimalPrecision` it does not create the setting.
 * @param {string} siteId
 * @returns {Promise<{precision: number, negativeFormat: string}>}
 */
const getReportNumberFormat = async (siteId) => {
  const setting = await GeneralSetting.findOne(
    { site: toObjectId(siteId, 'siteId') },
    'decimalPrecision negativeNumberFormat'
  )
    .setOptions({ autopopulate: false })
    .lean();
  return {
    precision: normalizePrecision(setting && setting.decimalPrecision),
    negativeFormat: normalizeNegativeFormat(setting && setting.negativeNumberFormat),
  };
};

/**
 * Update general setting for a site
 * @param {string} siteId
 * @param {Object} payload
 * @returns {Promise<GeneralSetting>}
 */
const updateGeneralSetting = async (siteId, payload) => {
  let setting = await GeneralSetting.findOne({ site: toObjectId(siteId, 'siteId') });
  if (!setting) {
    setting = await GeneralSetting.create({ site: siteId, ...payload });
  } else {
    Object.assign(setting, payload);
    await setting.save();
  }
  return setting;
};

// ===========================
// PENDING CHANGE SETTING
// ===========================

/**
 * Get pending change setting for a site
 * @param {string} siteId
 * @returns {Promise<Object>}
 */
const getPendingChangeSetting = async (siteId) => {
  // eslint-disable-next-line global-require
  const pendingChangeService = require('../pendingChange/pendingChange.service');
  return pendingChangeService.getPendingChangeSetting(siteId);
};

/**
 * Update pending change setting for a site
 * @param {string} siteId
 * @param {Object} payload
 * @returns {Promise<Object>}
 */
const updatePendingChangeSetting = async (siteId, payload) => {
  // eslint-disable-next-line global-require
  const pendingChangeService = require('../pendingChange/pendingChange.service');
  return pendingChangeService.updatePendingChangeSetting(siteId, payload);
};

module.exports = {
  // Number Format
  createNumberFormat,
  getNumberFormats,
  getNumberTypes,
  getActiveNumberFormat,
  getNumberFormatById,
  updateNumberFormatById,
  deleteNumberFormatById,
  generateNextNumber,
  // Account Mapping
  getAccountMappings,
  getAccountMappingByKey,
  updateAccountMapping,
  batchUpdateAccountMappings,
  seedAccountMappings,
  resetAccountMappings,
  DEFAULT_ACCOUNT_MAPPINGS,
  // General Setting
  getGeneralSetting,
  getDecimalPrecision,
  getReportNumberFormat,
  updateGeneralSetting,
  // Pending Change Setting
  getPendingChangeSetting,
  updatePendingChangeSetting,
};
