const ApiError = require('../../utils/ApiError');
const { roundMoney } = require('../../utils/money');
const { isHeadAccount } = require('../account/account.hierarchy');
const { PL_CATEGORIES, SCALE } = require('./budget.calc');

const MONTHS = [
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
const MONTH_KEYS = MONTHS.map((_, index) => `m${index + 1}`);
const MAX_BUDGET_AMOUNT = Math.floor(Number.MAX_SAFE_INTEGER / SCALE);
const RARELY_BUDGETED = new Set([
  '4-30001',
  '5-10003',
  '5-10004',
  '8-10001',
  '8-10004',
  '8-10005',
  '8-10006',
  '6-60006',
  '8-20003',
  '4-20012',
  '6-60004',
]);
const SECTIONS = [
  ['PDP', 'Pendapatan usaha'],
  ['HPP', 'Harga pokok penjualan'],
  ['BOP', 'Beban operasional'],
  ['PLN', 'Pendapatan lain-lain'],
  ['BLN', 'Beban lain-lain'],
  ['TAX', 'Beban pajak penghasilan'],
];
const idOf = (account) => String(account._id || account.id);
const labelOf = (account) => `${account.accountNumber} · ${account.name}`;
const sectionOf = (account) =>
  ['8-20002', '8-20003'].includes(account.accountNumber) ? 'TAX' : account.category?.categoryID;
const sectionName = (account) => SECTIONS.find(([key]) => key === sectionOf(account))?.[1] || '';
const eligibleAccounts = (accounts) =>
  accounts
    .filter(
      (account) =>
        !account.deleted && !account.isArchived && !isHeadAccount(account) && PL_CATEGORIES.has(account.category?.categoryID)
    )
    .sort(
      (a, b) =>
        SECTIONS.findIndex(([key]) => key === sectionOf(a)) - SECTIONS.findIndex(([key]) => key === sectionOf(b)) ||
        String(a.accountNumber).localeCompare(String(b.accountNumber))
    );
const hasValue = (value) => value !== null && value !== undefined && String(value).trim() !== '';
const codeOf = (value) =>
  String(value ?? '')
    .split('·')[0]
    .trim();

/** Import accepts plain amounts, with up to two decimal digits in text to disambiguate thousands separators. */
const amountOf = (value) => {
  if (!hasValue(value)) return { value: 0 };
  const text = String(value).trim();
  const parts = text.split(/[.,]/);
  const validText =
    parts.length <= 2 && parts.every((part) => /^\d+$/.test(part)) && (parts.length === 1 || parts[1].length <= 2);
  if (typeof value !== 'number' && !validText)
    return { error: 'Tulis angka positif atau nol tanpa Rp, rumus, atau pemisah ribuan. Desimal teks maksimal 2 digit.' };
  const number = typeof value === 'number' ? value : Number(text.replace(',', '.'));
  if (!Number.isFinite(number) || number < 0 || number > MAX_BUDGET_AMOUNT)
    return { error: `Nominal harus antara 0 dan ${MAX_BUDGET_AMOUNT}.` };
  return { value: roundMoney(number, 0) };
};

/** Divide whole rupiah equally; December receives the remainder. */
const spreadEven = (total) => {
  const each = Math.floor(total / 12);
  return [...Array(11).fill(each), total - each * 11];
};

/** Validate the complete file atomically; only nonempty account rows replace the editor's twelve values. */
const inspectBudgetRows = (rows, accounts, precision) => {
  const byCode = new Map(accounts.map((account) => [String(account.accountNumber), account]));
  const allowed = new Set(eligibleAccounts(accounts).map(idOf));
  const counts = new Map();
  const nonempty = (row) => [...MONTH_KEYS, 'annual'].some((key) => hasValue(row.values[key]));
  rows.filter(nonempty).forEach((row) => {
    const code = codeOf(row.values.account);
    counts.set(code, (counts.get(code) || 0) + 1);
  });
  const lines = [];
  const inspected = rows
    .map((row) => {
      const errors = [...(row.errors || [])];
      const fail = (field, message) => errors.push({ field, message });
      const code = codeOf(row.values.account);
      const account = byCode.get(code);
      const filled = nonempty(row);
      if (!account || !allowed.has(idOf(account)))
        fail(
          'account',
          'Pilih akun laba rugi aktif yang dapat diposting dari Referensi Akun; akun induk tidak diperbolehkan.'
        );
      if (filled && counts.get(code) > 1) fail('account', 'Akun diisi lebih dari satu kali dalam file.');
      const parsed = [...MONTH_KEYS, 'annual'].map((key) => {
        const result = amountOf(row.values[key]);
        if (result.error) fail(key, result.error);
        return result.value || 0;
      });
      const hasMonths = MONTH_KEYS.some((key) => hasValue(row.values[key]));
      const months = hasMonths ? parsed.slice(0, 12) : spreadEven(parsed[12]);
      const annual = months.reduce((sum, amount) => sum + amount, 0);
      if (hasMonths && hasValue(row.values.annual) && parsed[12] !== annual)
        fail('annual', 'Setahun berbeda dengan jumlah bulannya. Isi salah satu atau samakan totalnya.');
      if (!Number.isSafeInteger(annual) || annual > MAX_BUDGET_AMOUNT)
        fail('annual', `Jumlah setahun maksimal ${MAX_BUDGET_AMOUNT} per akun.`);
      if (!errors.length && filled)
        months.forEach((amount, index) => lines.push({ account: idOf(account), month: index + 1, amount }));
      return {
        rowNumber: row.rowNumber,
        values: errors.length
          ? { ...row.values, account: account ? labelOf(account) : code }
          : {
              account: labelOf(account),
              ...Object.fromEntries(MONTH_KEYS.map((key, index) => [key, roundMoney(months[index], precision)])),
              annual: roundMoney(annual, precision),
            },
        errors,
        filled,
      };
    })
    .filter((row) => row.errors.length || row.filled)
    .map(({ filled, ...row }) => row);
  if (!inspected.length) throw new ApiError(400, 'Belum ada akun yang diisi angkanya.');
  return { rows: inspected, lines: inspected.some((row) => row.errors.length) ? [] : lines };
};

module.exports = {
  MONTHS,
  MONTH_KEYS,
  MAX_BUDGET_AMOUNT,
  RARELY_BUDGETED,
  idOf,
  labelOf,
  eligibleAccounts,
  sectionName,
  amountOf,
  spreadEven,
  inspectBudgetRows,
};
