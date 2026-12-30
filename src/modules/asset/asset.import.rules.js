const XLSX = require('xlsx');
const { roundMoney } = require('../../utils/money');
const { monthlySchedule } = require('./asset.calculator');
const { installmentsDue, previousMonth, isFullyDepreciated, defaultDepreciationStart } = require('./asset.depreciation');
const { findAssetCategory, accumulatedAccountNumber } = require('./asset.import.categories');
const { ASSET_IMPORT } = require('./asset.import.columns');

const cleanText = (value) => String(value ?? '').trim();
const normalized = (value) => cleanText(value).normalize('NFKC').toLocaleLowerCase('id-ID');
const hasValue = (value) => cleanText(value) !== '';

const todayJakarta = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

const validDate = (year, month, day) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
};

const parseDate = (value) => {
  if (value instanceof Date && !Number.isNaN(value.getTime()))
    return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed || !parsed.y || !parsed.m || !parsed.d) return null;
    return new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d));
  }
  const text = cleanText(value);
  if (!text) return null;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) return validDate(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (match) return validDate(Number(match[3]), Number(match[2]), Number(match[1]));
  return null;
};

// Stored assets read with lean() may hold legacy text dates.
const dateOnly = (date) => date && new Date(date).toISOString().slice(0, 10);
const monthIndex = (date) => date.getUTCFullYear() * 12 + date.getUTCMonth();

const startOfMonth = (value) => {
  const text = cleanText(value);
  const match = /^(0?[1-9]|1[0-2])\/(\d{4})$/.exec(text);
  return match ? new Date(Date.UTC(Number(match[2]), Number(match[1]) - 1, 1)) : null;
};

const parseMoney = (value) => {
  if (value === '' || value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return Number.isInteger(value) ? value : NaN;
  const text = cleanText(value);
  return /^\d+$/.test(text) ? Number(text) : NaN;
};

const parseBoolean = (value, defaultValue = true) => {
  const text = normalized(value);
  if (!text) return defaultValue;
  if (['ya', 'yes', 'true', '1'].includes(text)) return true;
  if (['tidak', 'no', 'false', '0'].includes(text)) return false;
  return null;
};

const parseRecordType = (value) => {
  const text = normalized(value);
  if (['saldo awal', 'opening balance', 'opening'].includes(text)) return 'opening';
  if (['perolehan baru', 'new acquisition', 'acquisition'].includes(text)) return 'acquisition';
  return null;
};

const parseMethod = (value) => {
  const text = normalized(value);
  if (!text || ['garis lurus', 'straight line', 'straight_line'].includes(text)) return 'straight_line';
  if (['saldo menurun ganda', 'double declining', 'double_declining'].includes(text)) return 'double_declining';
  if (['tidak disusutkan', 'none', 'tidak ada'].includes(text)) return 'none';
  return null;
};

const parseCondition = (value) => {
  const text = normalized(value);
  if (!text || ['baru', 'new'].includes(text)) return 'new';
  if (['bekas', 'second', 'used'].includes(text)) return 'second';
  if (['diperbarui', 'refurbished'].includes(text)) return 'refurbished';
  return null;
};

const columnTitle = (key) => ASSET_IMPORT.columns.find((column) => column.key === key).title;

const accountId = (account) => String(account._id || account.id);
const accountLabel = (account) => `${account.accountNumber} - ${account.name}`;
const categoryId = (account) => account.category && (account.category.categoryID || account.category.categoryId);

const accountLookup = (accounts) => {
  const lookup = new Map();
  accounts.forEach((account) => {
    [account.accountNumber, accountLabel(account), accountLabel(account).replace(' - ', ' · ')].forEach((value) => {
      const key = normalized(value);
      if (!lookup.has(key)) lookup.set(key, account);
    });
  });
  return lookup;
};

const resolveAccount = (value, accountsByValue) => {
  const key = normalized(value);
  if (!key) return null;
  return accountsByValue.get(key) || null;
};

const codeToken = (name) => {
  const words =
    cleanText(name)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .match(/[A-Z0-9]+/g) || [];
  const meaningful = words.filter((word) => !['ASET', 'PERALATAN', 'BARANG', 'DAN'].includes(word));
  const initials = meaningful.map((word) => word[0]).join('');
  return (initials || words.join('')).slice(0, 4) || 'LAIN';
};

const codePlan = (assets, rows) => {
  const codeByCategory = new Map();
  const nextByCategory = new Map();
  assets.forEach((asset) => {
    if (asset.categoryName && asset.categoryCode)
      codeByCategory.set(normalized(asset.categoryName), String(asset.categoryCode));
    const match = /^AST\/([A-Z0-9-]+)\/(\d+)$/i.exec(String(asset.code || ''));
    if (match)
      nextByCategory.set(
        match[1].toUpperCase(),
        Math.max(nextByCategory.get(match[1].toUpperCase()) || 0, Number(match[2]))
      );
  });
  return rows.map((row) => {
    const category = cleanText(row.payload.categoryName);
    const mappedCategory = findAssetCategory(category);
    const prefix = mappedCategory?.code || codeByCategory.get(normalized(category)) || codeToken(category);
    codeByCategory.set(normalized(category), prefix);
    const sequence = (nextByCategory.get(prefix) || 0) + 1;
    nextByCategory.set(prefix, sequence);
    const payload = {
      ...row.payload,
      categoryCode: mappedCategory?.code || prefix,
      code: `AST/${prefix}/${String(sequence).padStart(4, '0')}`,
    };
    return { ...row, payload, preview: { ...row.preview, code: payload.code } };
  });
};

const duplicateKey = (row) =>
  [
    normalized(row.name),
    normalized(row.categoryName),
    dateOnly(row.acquisitionDate),
    row.acquisitionCost,
    normalized(row.location),
  ].join('|');

const inActivePeriod = (date, periods) =>
  periods.some((period) => new Date(period.startDate) <= date && new Date(period.endDate) >= date);

const catchUpFor = (payload, through) => {
  if (
    !payload.activate ||
    payload.depreciationMethod === 'none' ||
    !payload.usefulLifeYears ||
    !payload.depreciationStartDate
  )
    return { amount: 0, through: null };
  const due = installmentsDue(
    {
      acquisitionCost: payload.acquisitionCost,
      residualValue: payload.residualValue,
      depreciationMethod: payload.depreciationMethod,
      usefulLifeYears: payload.usefulLifeYears,
      accumulatedDepreciation: payload.accumulatedDepreciation || 0,
      openingAccumulatedDepreciation: payload.openingAccumulatedDepreciation || 0,
      depreciationRemainderMonths: payload.depreciationRemainderMonths,
      depreciationRemainderStartDate: payload.depreciationRemainderStartDate,
      depreciationStartDate: payload.depreciationStartDate,
      acquisitionDate: payload.acquisitionDate,
    },
    through
  );
  return {
    amount: roundMoney(
      due.reduce((sum, item) => sum + item.amount, 0),
      2
    ),
    through: due.at(-1)?.month || null,
  };
};

/** Validate each row against site references and current accounting rules without writing data. */
const inspectRows = (rows, context, precision, today = todayJakarta()) => {
  const seenSerials = new Set();
  const seenTuples = new Set();
  const bankRemaining = new Map();
  const existingSerials = new Set(context.assets.map((asset) => normalized(asset.serialNumber)).filter(Boolean));
  const existingTuples = new Set(context.assets.map((asset) => duplicateKey(asset)));
  const accountsByNumber = new Map(context.accounts.map((account) => [String(account.accountNumber), account]));
  const accountsByValue = accountLookup(context.accounts);
  const vendorsByName = new Map(context.vendors.map((vendor) => [normalized(vendor.displayName), vendor]));
  const tagsByName = new Map(context.tags.map((tag) => [normalized(tag.name), tag]));
  const lastClosedMonth = previousMonth(`${today}T00:00:00.000Z`);
  const inspected = rows.map((row) => {
    const values = row.values || {};
    const errors = (row.errors || []).map((error) => ({ field: error.field, message: error.message }));
    const warnings = [];
    // the first reason per column is enough; every unknown tag is still listed
    const addError = (field, message) => {
      if (field === 'tags' || !errors.some((error) => error.field === field)) errors.push({ field, message });
    };
    const addWarning = (field, message) => warnings.push({ field, message });
    const name = cleanText(values.name);
    const categoryName = cleanText(values.categoryName);
    const location = cleanText(values.location);
    const recordType = parseRecordType(values.recordType);
    const acquisitionDate = hasValue(values.acquisitionDate) ? parseDate(values.acquisitionDate) : null;
    const cost = parseMoney(values.acquisitionCost);
    const activate = parseBoolean(values.activate, true);
    const method = parseMethod(values.depreciationMethod);
    const condition = parseCondition(values.condition);
    const category = findAssetCategory(categoryName);
    let usefulLife = category?.usefulLifeYears ?? null;
    if (hasValue(values.usefulLifeYears)) usefulLife = Number(values.usefulLifeYears);
    else if (method === 'none') usefulLife = 0;
    const residualValue = hasValue(values.residualValue) ? parseMoney(values.residualValue) : 0;
    let accumulated = hasValue(values.accumulatedDepreciation) ? parseMoney(values.accumulatedDepreciation) : null;
    let depreciationStartDate = null;
    if (hasValue(values.depreciationStart)) depreciationStartDate = startOfMonth(values.depreciationStart);
    else if (acquisitionDate) depreciationStartDate = defaultDepreciationStart(acquisitionDate);
    const warrantyUntil = hasValue(values.warrantyUntil) ? parseDate(values.warrantyUntil) : null;
    let recordedDate = null;
    if (recordType === 'opening')
      recordedDate = hasValue(values.recordedDate) ? parseDate(values.recordedDate) : parseDate(today);
    else if (hasValue(values.recordedDate)) recordedDate = parseDate(values.recordedDate);
    const vendorName = cleanText(values.vendor);
    const vendor = vendorName ? vendorsByName.get(normalized(vendorName)) || null : null;
    const tags = cleanText(values.tags)
      .split(/[;,]/)
      .map((value) => value.trim())
      .filter(Boolean);
    const tagRows = tags.map((tag) => tagsByName.get(normalized(tag)) || null);
    const assetAccount = category ? accountsByNumber.get(category.assetAccount) || null : null;
    const accumDeprAccount = category ? accountsByNumber.get(accumulatedAccountNumber(category)) || null : null;
    const expenseDefault = category?.expenseAccount ? accountsByNumber.get(category.expenseAccount) || null : null;
    let deprExpenseAccount = null;
    if (method !== 'none') {
      deprExpenseAccount = hasValue(values.deprExpenseAccount)
        ? resolveAccount(values.deprExpenseAccount, accountsByValue)
        : expenseDefault;
    }
    const creditAccount = resolveAccount(values.creditAccount, accountsByValue);

    // a column that does not apply says so, instead of what is wrong with its value
    if (activate && method === 'none') {
      [
        ['usefulLifeYears', 'Masa manfaat'],
        ['deprExpenseAccount', 'Beban penyusutan'],
        ['residualValue', 'Nilai sisa'],
        ['depreciationStart', 'Tanggal mulai penyusutan'],
      ].forEach(([field, label]) => {
        if (hasValue(values[field])) addError(field, `${label} tidak berlaku untuk aset yang tidak disusutkan.`);
      });
    }
    if (recordType === 'opening' && method === 'none' && hasValue(values.accumulatedDepreciation))
      addError('accumulatedDepreciation', 'Akumulasi penyusutan harus kosong untuk aset yang tidak disusutkan.');
    if (!name) addError('name', 'Nama aset wajib diisi.');
    else if (name.length > 255) addError('name', 'Nama aset maksimal 255 karakter.');
    if (!recordType) addError('recordType', 'Pilih Saldo awal atau Perolehan baru.');
    if (!categoryName) addError('categoryName', 'Kategori wajib diisi.');
    if (categoryName.length > 255) addError('categoryName', 'Kategori maksimal 255 karakter.');
    if (categoryName && !category) addError('categoryName', 'Kategori tidak ditemukan pada daftar kategori aset site ini.');
    if (category && (!assetAccount || !accumDeprAccount))
      addError('categoryName', 'Akun aset atau pasangan akumulasi untuk kategori ini belum tersedia di site ini.');
    if (!location) addError('location', 'Lokasi wajib diisi.');
    else if (location.length > 500) addError('location', 'Lokasi maksimal 500 karakter.');
    [
      ['brand', 255, 'Merek'],
      ['modelType', 255, 'Tipe/model'],
      ['serialNumber', 255, 'Nomor seri'],
      ['personInCharge', 255, 'Penanggung jawab'],
      ['notes', 1000, 'Catatan'],
    ].forEach(([field, maxLength, label]) => {
      if (cleanText(values[field]).length > maxLength) addError(field, `${label} maksimal ${maxLength} karakter.`);
    });
    if (!hasValue(values.acquisitionDate)) addError('acquisitionDate', 'Tanggal perolehan wajib diisi.');
    else if (!acquisitionDate) addError('acquisitionDate', 'Tanggal perolehan tidak valid. Gunakan format DD/MM/YYYY.');
    else if (dateOnly(acquisitionDate) > today) addError('acquisitionDate', 'Tanggal perolehan tidak boleh di masa depan.');
    if (Number.isNaN(cost) || cost === null || cost <= 0)
      addError('acquisitionCost', 'Nilai perolehan harus bilangan bulat IDR lebih dari 0.');
    if (activate === null) addError('activate', 'Pilih Ya atau Tidak untuk Aktifkan.');
    if (activate && !method) addError('depreciationMethod', 'Pilih metode penyusutan yang tersedia.');
    if (condition === null) addError('condition', 'Pilih kondisi Baru, Bekas, atau Diperbarui.');
    if (hasValue(values.warrantyUntil) && !warrantyUntil) addError('warrantyUntil', 'Tanggal garansi tidak valid.');
    if (hasValue(values.residualValue) && (Number.isNaN(residualValue) || residualValue < 0))
      addError('residualValue', 'Nilai sisa harus bilangan bulat IDR nol atau lebih.');
    if (cost > 0 && residualValue >= cost) addError('residualValue', 'Nilai sisa harus lebih kecil dari nilai perolehan.');
    if (hasValue(values.usefulLifeYears) && (!Number.isInteger(usefulLife) || usefulLife < 1 || usefulLife > 40))
      addError('usefulLifeYears', 'Masa manfaat harus bilangan bulat 1 sampai 40 tahun.');

    if (hasValue(values.depreciationStart) && !depreciationStartDate)
      addError('depreciationStart', 'Gunakan format MM/YYYY untuk mulai disusutkan.');
    if (acquisitionDate && depreciationStartDate) {
      const difference = monthIndex(depreciationStartDate) - monthIndex(acquisitionDate);
      if (difference < -1 || difference > 2)
        addError('depreciationStart', 'Mulai disusutkan hanya boleh 1 bulan sebelum sampai 2 bulan sesudah perolehan.');
    }

    if (recordType === 'opening') {
      const depreciationStarted =
        activate &&
        method &&
        method !== 'none' &&
        depreciationStartDate &&
        recordedDate &&
        monthIndex(depreciationStartDate) < monthIndex(recordedDate);
      if (accumulated === null) {
        if (depreciationStarted)
          addError(
            'accumulatedDepreciation',
            'Akumulasi penyusutan wajib diisi karena aset sudah mulai disusutkan (isi 0 bila belum pernah).'
          );
        else accumulated = 0;
      } else if (Number.isNaN(accumulated) || accumulated < 0) {
        addError('accumulatedDepreciation', 'Akumulasi penyusutan harus bilangan bulat IDR nol atau lebih.');
      }
      if (hasValue(values.recordedDate) && !recordedDate)
        addError('recordedDate', 'Tanggal Dicatat tidak valid. Gunakan format DD/MM/YYYY.');
      if (recordedDate && acquisitionDate && recordedDate < acquisitionDate && dateOnly(acquisitionDate) <= today)
        addError('recordedDate', 'Tanggal dicatat tidak boleh sebelum tanggal perolehan.');
      if (recordedDate && dateOnly(recordedDate) > today)
        addError('recordedDate', 'Tanggal dicatat tidak boleh di masa depan.');
      if (hasValue(values.creditAccount))
        addError('creditAccount', 'Dibayar Dari / Terhutang Ke hanya berlaku untuk perolehan baru.');
    } else if (recordType === 'acquisition') {
      if (hasValue(values.accumulatedDepreciation))
        addError('accumulatedDepreciation', 'Akumulasi penyusutan hanya berlaku untuk saldo awal.');
      if (hasValue(values.recordedDate)) addError('recordedDate', 'Tanggal Dicatat hanya berlaku untuk saldo awal.');
    }

    if (activate) {
      if (recordType === 'acquisition' && !creditAccount)
        addError(
          'creditAccount',
          hasValue(values.creditAccount)
            ? 'Akun Dibayar Dari / Terhutang Ke tidak ditemukan atau merupakan akun induk. Pilih akun dari lembar Referensi Akun Bayar.'
            : 'Akun Dibayar Dari / Terhutang Ke wajib dipilih.'
        );
      if (recordType === 'opening' && !context.openingEquityAccount)
        addError('recordType', 'Akun Ekuitas Saldo Awal 3-10000 belum tersedia.');
      if (method && method !== 'none') {
        // without a category there are no defaults; the category error already says what to fix
        if (!deprExpenseAccount && (category || hasValue(values.deprExpenseAccount)))
          addError(
            'deprExpenseAccount',
            hasValue(values.deprExpenseAccount)
              ? 'Akun Beban Penyusutan tidak ditemukan atau merupakan akun induk. Pilih akun dari lembar Referensi Akun Beban.'
              : 'Beban penyusutan wajib diisi untuk kategori ini.'
          );
        if (category && (!Number.isInteger(usefulLife) || usefulLife < 1 || usefulLife > 40))
          addError('usefulLifeYears', 'Masa manfaat harus bilangan bulat 1 sampai 40 tahun.');
      }
      const accountRules = [
        [assetAccount, ['AT'], 'assetAccount', 'Gunakan akun berkategori Aktiva Tetap.'],
        [accumDeprAccount, ['DA'], 'accumDeprAccount', 'Gunakan akun berkategori Akumulasi Penyusutan.'],
        [
          deprExpenseAccount,
          ['BOP'],
          'deprExpenseAccount',
          'Gunakan akun Beban Penyusutan atau Amortisasi berkode 6-500xx.',
        ],
        [creditAccount, ['KB', 'AP'], 'creditAccount', 'Gunakan akun Kas & Bank atau Hutang.'],
      ];
      accountRules.forEach(([account, allowed, field, message]) => {
        if (account && !allowed.includes(String(categoryId(account)))) addError(field, message);
      });
      if (deprExpenseAccount && !String(deprExpenseAccount.accountNumber).startsWith('6-500'))
        addError('deprExpenseAccount', 'Gunakan akun Beban Penyusutan atau Amortisasi berkode 6-500xx.');
      const selectedAccounts = [
        assetAccount,
        method === 'none' ? null : accumDeprAccount,
        method === 'none' ? null : deprExpenseAccount,
        recordType === 'opening' ? context.openingEquityAccount : creditAccount,
      ].filter(Boolean);
      if (
        new Set(selectedAccounts.map(accountId)).size !== selectedAccounts.length &&
        !errors.some((error) => ['creditAccount', 'deprExpenseAccount'].includes(error.field))
      )
        addError('assetAccount', 'Akun aset, lawan transaksi, akumulasi, dan beban harus berbeda.');
      [
        [assetAccount, 'assetAccount'],
        [method === 'none' ? null : accumDeprAccount, 'accumDeprAccount'],
      ].forEach(([account, field]) => {
        if (account && (Number(account.debit) > 0 || Number(account.credit) > 0))
          addWarning(
            field,
            `${accountLabel(
              account
            )} sudah memiliki saldo di menu Saldo Awal. Periksa agar nilai aset atau akumulasinya tidak tercatat dua kali.`
          );
      });
    } else if (activate === false) {
      [
        'creditAccount',
        'deprExpenseAccount',
        'usefulLifeYears',
        'residualValue',
        'depreciationStart',
        'accumulatedDepreciation',
        'recordedDate',
      ].forEach((field) => {
        if (hasValue(values[field]))
          addError(field, `Kolom "${columnTitle(field)}" harus kosong saat Aktifkan diisi Tidak.`);
      });
    }

    if (cost > 0 && accumulated !== null && accumulated > cost - residualValue)
      addError('accumulatedDepreciation', 'Akumulasi penyusutan tidak boleh melebihi nilai perolehan dikurangi nilai sisa.');
    const elapsedDepreciationMonths =
      recordedDate && depreciationStartDate ? Math.max(0, monthIndex(recordedDate) - monthIndex(depreciationStartDate)) : 0;
    const remainingDepreciationMonths = usefulLife ? Math.max(0, usefulLife * 12 - elapsedDepreciationMonths) : null;
    if (
      recordType === 'opening' &&
      activate &&
      method !== 'none' &&
      recordedDate &&
      acquisitionDate &&
      depreciationStartDate &&
      usefulLife
    ) {
      const remainingMonths = remainingDepreciationMonths;
      if (remainingMonths <= 0 && accumulated < cost - residualValue)
        addError('accumulatedDepreciation', 'Masa manfaat aset sudah habis, tetapi akumulasi penyusutannya belum penuh.');
    }
    // Only an asset with depreciation so far continues over its remaining life. With 0 it was never depreciated: it keeps
    // the full schedule from its start month, so the missed months are booked at once as catch-up.
    const continuesDepreciation = recordType === 'opening' && activate && method !== 'none' && accumulated > 0;
    let depreciationRemainderStartDate = null;
    if (continuesDepreciation && depreciationStartDate && recordedDate) {
      depreciationRemainderStartDate =
        monthIndex(depreciationStartDate) > monthIndex(recordedDate) ? depreciationStartDate : recordedDate;
    }

    if (vendorName && !vendor) addError('vendor', 'Vendor tidak ditemukan pada daftar pemasok site ini.');
    tagRows.forEach((tag, index) => {
      if (!tag) addError('tags', `Tag "${tags[index]}" tidak ditemukan pada site ini.`);
    });
    const serial = cleanText(values.serialNumber);
    if (serial) {
      const key = normalized(serial);
      if (existingSerials.has(key)) addError('serialNumber', 'Nomor seri sudah digunakan oleh aset lain.');
      else if (seenSerials.has(key)) addError('serialNumber', 'Nomor seri muncul lebih dari sekali di file.');
      seenSerials.add(key);
    }

    const journalDate = recordType === 'opening' ? recordedDate : acquisitionDate;
    if (journalDate && inActivePeriod(journalDate, context.periods))
      addError(
        recordType === 'opening' ? 'recordedDate' : 'acquisitionDate',
        'Tanggal jurnal berada dalam periode yang dikunci atau ditutup.'
      );

    const payload = {
      name,
      recordType,
      categoryName,
      acquisitionDate,
      acquisitionCost: cost,
      condition,
      brand: cleanText(values.brand) || null,
      modelType: cleanText(values.modelType) || null,
      serialNumber: serial || null,
      warrantyUntil,
      location,
      personInCharge: cleanText(values.personInCharge) || null,
      vendorContactId: vendor ? String(vendor._id || vendor.id) : null,
      tags: tagRows.filter(Boolean).map((tag) => String(tag._id || tag.id)),
      notes: cleanText(values.notes) || null,
      activate,
      assetAccountId: assetAccount ? accountId(assetAccount) : null,
      creditAccountId: creditAccount ? accountId(creditAccount) : null,
      accumDeprAccountId: method !== 'none' && accumDeprAccount ? accountId(accumDeprAccount) : null,
      deprExpenseAccountId: deprExpenseAccount ? accountId(deprExpenseAccount) : null,
      depreciationMethod: method,
      usefulLifeYears: !activate || method === 'none' ? 0 : usefulLife,
      residualValue,
      depreciationStartDate: method !== 'none' && activate ? depreciationStartDate : null,
      accumulatedDepreciation: recordType === 'opening' ? accumulated : 0,
      openingAccumulatedDepreciation: recordType === 'opening' ? accumulated || 0 : 0,
      depreciationRemainderMonths:
        continuesDepreciation && recordedDate && depreciationStartDate && usefulLife ? remainingDepreciationMonths : null,
      depreciationRemainderStartDate,
      recordedDate,
    };
    const tuple = duplicateKey(payload);
    if (recordType !== 'opening' && activate && creditAccount?.isBankAndCash && cost > 0) {
      const id = accountId(creditAccount);
      const remaining = bankRemaining.has(id) ? bankRemaining.get(id) : Number(creditAccount.amount) || 0;
      if (remaining < cost)
        addError('creditAccount', `Saldo akun ${creditAccount.accountNumber} tidak cukup untuk transaksi ini.`);
      else bankRemaining.set(id, remaining - cost);
    }
    if (name && categoryName && acquisitionDate && cost > 0 && location) {
      if (existingTuples.has(tuple) || seenTuples.has(tuple))
        addWarning('name', 'Data mirip dengan aset yang sudah ada. Pastikan aset ini belum dibuat dari faktur pembelian.');
      seenTuples.add(tuple);
    }
    const depreciationStart =
      payload.depreciationStartDate || (acquisitionDate && defaultDepreciationStart(acquisitionDate));
    payload.depreciationStartDate = depreciationStart;
    const catchUp = catchUpFor(payload, lastClosedMonth);
    if (catchUp.amount > 0 && inActivePeriod(parseDate(today), context.periods))
      addError('depreciationStart', 'Periode berjalan dikunci atau ditutup; penyusutan catch-up tidak dapat dijurnal.');
    if (
      errors.length === 0 &&
      activate &&
      method !== 'none' &&
      monthlySchedule(method, cost || 0, residualValue || 0, usefulLife || 0).length === 0
    )
      addError('depreciationMethod', 'Metode penyusutan tidak dapat dihitung.');
    const projectedAccumulated = roundMoney((Number.isFinite(accumulated) ? accumulated : 0) + catchUp.amount, precision);
    const projectedBookValue = Number.isFinite(cost) ? roundMoney(cost - projectedAccumulated, precision) : null;
    let status = 'active';
    if (!activate) status = 'pending';
    else if (
      isFullyDepreciated({
        acquisitionCost: cost,
        residualValue,
        depreciationMethod: method,
        usefulLifeYears: usefulLife,
        accumulatedDepreciation: projectedAccumulated,
      })
    ) {
      status = 'fully_depreciated';
    }

    return {
      rowNumber: row.rowNumber,
      payload,
      preview: {
        row: row.rowNumber,
        code: '',
        name,
        categoryName,
        acquisitionDate: dateOnly(acquisitionDate),
        acquisitionCost: Number.isFinite(cost) ? roundMoney(cost, precision) : null,
        accumulatedDepreciation: projectedAccumulated,
        bookValue: projectedBookValue,
        catchUp: roundMoney(catchUp.amount, precision),
        status,
        errors,
        warnings,
      },
    };
  });
  return codePlan(context.assets, inspected);
};

module.exports = {
  inspectRows,
  parseDate,
  parseMoney,
  parseRecordType,
  parseMethod,
  parseCondition,
  todayJakarta,
  dateOnly,
  codeToken,
  accountLabel,
  accountId,
};
