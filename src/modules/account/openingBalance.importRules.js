const ApiError = require('../../utils/ApiError');
const { roundMoney } = require('../../utils/money');
const { isHeadAccount } = require('./account.hierarchy');

const MAX_OPENING_AMOUNT = 9999999999999;
const amountOf = (value) => {
  const text = String(value ?? '').trim();
  if (!text) return { value: 0 };
  if (!/^(?:\d+|\d+\.\d{1,2}|\.\d{1,2})$/.test(text))
    return { error: 'Isi angka nol atau positif tanpa pemisah ribuan, maksimal 2 angka desimal (contoh 1000.25).' };
  const amount = Number(text);
  if (!Number.isFinite(amount) || amount > MAX_OPENING_AMOUNT)
    return { error: `Nominal maksimal ${MAX_OPENING_AMOUNT} per akun.` };
  return { value: amount };
};
const idOf = (account) => String(account._id || account.id);
const eligibleAccounts = (accounts) =>
  accounts.filter((account) => !account.deleted && !account.isArchived && !isHeadAccount(account));
const labelOf = (account) => `${account.accountNumber} · ${account.name}`;
const codeOf = (value) =>
  String(value ?? '')
    .split('·')[0]
    .trim();

/** Validate file rows without changing a draft, account snapshot or journal. Zero rows still participate in duplicate checks. */
const inspectOpeningRows = (rows, accounts, precision) => {
  const byCode = new Map(accounts.map((account) => [String(account.accountNumber), account]));
  const eligible = eligibleAccounts(accounts);
  const allowed = new Set(eligible.map(idOf));
  const counts = new Map();
  rows.forEach((row) => {
    const code = codeOf(row.values.accountNumber);
    if (code) counts.set(code, (counts.get(code) || 0) + 1);
  });
  const balances = new Map(eligible.map((account) => [idOf(account), { account: idOf(account), debit: 0, credit: 0 }]));
  let totalDebit = 0;
  let totalCredit = 0;
  const inspected = rows
    .map((row) => {
      const errors = [...(row.errors || [])];
      const fail = (field, message) => errors.push({ field, message });
      const code = codeOf(row.values.accountNumber);
      const account = byCode.get(code);
      if (!code) fail('accountNumber', 'Nomor Akun wajib diisi bila baris memiliki nominal.');
      else if (!account) fail('accountNumber', 'Akun tidak ditemukan pada site ini.');
      else if (!allowed.has(idOf(account)))
        fail('accountNumber', 'Akun induk atau akun yang diarsipkan tidak boleh diisi saldo awal.');
      if (counts.get(code) > 1) fail('accountNumber', 'Akun muncul lebih dari satu kali dalam file.');
      const debit = amountOf(row.values.debit);
      const credit = amountOf(row.values.credit);
      if (debit.error) fail('debit', debit.error);
      if (credit.error) fail('credit', credit.error);
      if (debit.value > 0 && credit.value > 0) fail('credit', 'Isi salah satu saja, Debit atau Kredit.');
      if (!errors.length) {
        balances.set(idOf(account), { account: idOf(account), debit: debit.value, credit: credit.value });
        totalDebit += Math.round(debit.value * 100);
        totalCredit += Math.round(credit.value * 100);
        if (!Number.isSafeInteger(totalDebit) || !Number.isSafeInteger(totalCredit))
          fail('debit', 'Total nominal melampaui batas presisi yang didukung.');
      }
      return {
        rowNumber: row.rowNumber,
        values: {
          accountNumber: account ? labelOf(account) : code,
          debit: debit.error ? String(row.values.debit ?? '') : roundMoney(debit.value, precision),
          credit: credit.error ? String(row.values.credit ?? '') : roundMoney(credit.value, precision),
        },
        errors,
        hasAmount: debit.value > 0 || credit.value > 0,
      };
    })
    .filter((row) => row.errors.length || row.hasAmount)
    .map(({ hasAmount, ...row }) => row);
  if (!inspected.length) throw new ApiError(400, 'Belum ada akun yang diisi Debit atau Kreditnya.');
  return {
    rows: inspected,
    balances: [...balances.values()],
    summary: {
      totalDebit: roundMoney(totalDebit / 100, precision),
      totalCredit: roundMoney(totalCredit / 100, precision),
      difference: roundMoney((totalDebit - totalCredit) / 100, precision),
    },
  };
};

/** Validate the editor snapshot used to prefill a workbook, allowing an entirely empty editor. */
const validateTemplateBalances = (balances, accounts) => {
  const byId = new Map(eligibleAccounts(accounts).map((account) => [idOf(account), account]));
  const seen = new Set();
  return balances.map((balance) => {
    const account = byId.get(String(balance.account));
    if (!account) throw new ApiError(400, 'Daftar akun berubah atau memuat akun induk/arsip. Muat ulang Saldo Awal.');
    if (seen.has(idOf(account))) throw new ApiError(400, 'Akun tidak boleh duplikat pada saldo awal.');
    seen.add(idOf(account));
    const debit = amountOf(balance.debit);
    const credit = amountOf(balance.credit);
    if (debit.error || credit.error) throw new ApiError(400, debit.error || credit.error);
    if (debit.value > 0 && credit.value > 0) throw new ApiError(400, 'Isi salah satu saja, Debit atau Kredit.');
    return { account: idOf(account), debit: debit.value, credit: credit.value };
  });
};
module.exports = {
  MAX_OPENING_AMOUNT,
  amountOf,
  idOf,
  eligibleAccounts,
  labelOf,
  inspectOpeningRows,
  validateTemplateBalances,
};
