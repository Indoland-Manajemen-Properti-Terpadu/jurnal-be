const { termImport, methodImport, taxImport, numberImport } = require('./settingsImport.spec');
const { normalizePaymentTerm, isGoodsCompatibleTerm } = require('../paymentTerm/paymentTerm.rules');
const { isHeadAccount } = require('../account/account.hierarchy');
const { FORBIDDEN_TAX_ACCOUNT_CATEGORIES } = require('../tax/tax.rules');
const { taxTypeForExpense } = require('../tax/tax.type');

const KINDS = ['PAYMENT_TERM', 'PAYMENT_METHOD', 'TAX', 'NUMBER_FORMAT'];
const keyOf = (value) =>
  String(value ?? '')
    .trim()
    .toLocaleLowerCase('id-ID');
const eligibleAccounts = (context, categories) =>
  (context.accounts || []).filter(
    (account) =>
      !account.deleted && !account.isArchived && !isHeadAccount(account) && categories(account.category?.categoryID)
  );
const accountOptions = (accounts, separator = ' · ') =>
  accounts.map((account) => ({
    value: account.accountNumber,
    label: `${account.accountNumber}${separator}${account.name}`,
  }));

/** Use the exact prototype fields, options and validation messages with current site references. */
const specOf = (kind, context = {}) => {
  const existing = context.existing || [];
  if (kind === 'PAYMENT_TERM') {
    const spec = termImport(existing.map((term) => ({ label: term.name })));
    const advance = spec.fields.find((field) => field.key === 'dpOut');
    advance.rule =
      'Untuk Jasa (SPK), Termin / milestone, dan uang muka sebagian wajib Ya. Backend menagih uang muka terpisah dan menghitung termin dari sisanya. Tidak/kosong pada kombinasi ini belum didukung.';
    advance.example = 'Ya';
    return spec;
  }
  if (kind === 'PAYMENT_METHOD')
    return methodImport({
      methods: existing,
      depositAccounts: accountOptions(
        eligibleAccounts(context, (category) => category === 'KB'),
        ' - '
      ),
      feeAccounts: accountOptions(
        eligibleAccounts(context, (category) => ['BOP', 'BLN'].includes(category)),
        ' - '
      ),
    });
  if (kind === 'TAX')
    return taxImport({
      taxes: existing,
      accountOptions: accountOptions(
        eligibleAccounts(context, (category) => Boolean(category) && !FORBIDDEN_TAX_ACCOUNT_CATEGORIES[category])
      ),
    });
  if (kind === 'NUMBER_FORMAT')
    return numberImport({
      formats: existing,
      maxStart: Number.MAX_SAFE_INTEGER - 1,
      nextNumber: (format) => `${format.prefix}${String(format.start).padStart(5, '0')}${format.suffix}`,
    });
  throw new Error('Jenis impor pengaturan tidak dikenal');
};

const definitionOf = (spec) => ({
  sheet: spec.template().sheet,
  columns: spec.fields.map((field) => ({ key: field.key, title: field.label, required: field.required })),
});

const payloadOf = (kind, record, context) => {
  const accountId = (code) => {
    const account = context.accounts?.find((item) => item.accountNumber === code);
    return account ? String(account._id) : null;
  };
  if (kind === 'PAYMENT_METHOD')
    return {
      name: record.name,
      defaultAccount: accountId(record.account),
      adminFee: record.fee,
      feeAccount: accountId(record.feeAccount),
    };
  if (kind === 'TAX')
    return {
      name: record.name,
      taxType: taxTypeForExpense({ name: record.name }),
      rate: record.rate,
      purchaseImpact: record.effect,
      dppNumerator: record.dpp?.num || 1,
      dppDenominator: record.dpp?.den || 1,
      salesAccount: accountId(record.salesAccount),
      purchaseAccount: accountId(record.purchaseAccount),
      isActive: true,
    };
  if (kind === 'NUMBER_FORMAT')
    return {
      type: record.type,
      prefix: record.prefix,
      suffix: record.suffix,
      startNumber: record.start,
      currentNumber: record.start,
      status: record.active ? 'active' : 'inactive',
    };
  const values = record.defaults;
  return normalizePaymentTerm({
    name: record.label,
    appliesTo: { barang: 'goods', jasa: 'service', both: 'both' }[record.scope],
    description: record.hint,
    usageExample: record.example,
    advanceType: record.advance,
    billingSplit: { none: 'single', terms: 'milestone', periods: 'recurring' }[record.split],
    defaultInstallments: values.terms ?? values.goodsTerms,
    defaultGoodsInstallments: values.goodsTerms ?? null,
    periodUnit: { bulan: 'monthly', triwulan: 'quarterly', semester: 'semiannual', tahun: 'yearly' }[values.period],
    defaultPeriods: values.periods,
    advanceOutsideInstallments: record.dpOutOfSchedule,
    defaultAdvancePercent: values.dpPct,
    hasRetention: record.retention,
    defaultRetentionPercent: values.retentionPct,
    defaultMaintenanceMonths: values.retentionMonths,
    defaultMaintenanceDuration: values.retentionMonths,
    defaultMaintenanceUnit: record.retention ? 'month' : null,
    hasDueTerm: record.due,
    defaultDueDays: values.dueDays,
    dueBasis: record.dueFrom === 'receipt' ? 'receipt_date' : 'vendor_invoice_date',
    isActive: true,
  }).value;
};

/** Inspect every row without writes; return only serializable resolved payloads for approval. */
const inspectRows = (kind, rows, context = {}) => {
  const spec = specOf(kind, context);
  const checked = spec.check(
    rows.map((row) => ({
      n: row.rowNumber,
      cells: Object.fromEntries(spec.fields.map((field) => [field.key, String(row.values[field.key] ?? '').trim()])),
    }))
  );
  return checked.map((row, index) => {
    const errors = [
      ...(rows[index].errors || []),
      ...row.errors.map((message) => ({
        field:
          [...spec.fields].sort((a, b) => b.label.length - a.label.length).find((field) => message.includes(field.label))
            ?.key || 'file',
        message,
      })),
    ];
    spec.fields.forEach((field) => {
      const value = String(rows[index].values[field.key] ?? '');
      if (/^\s*=/.test(value) && !errors.some((error) => error.field === field.key))
        errors.push({ field: field.key, message: 'Gunakan nilai, bukan rumus Excel.' });
    });
    if (
      kind === 'PAYMENT_TERM' &&
      row.values.scope === 'Jasa (SPK)' &&
      row.values.split === 'Termin / milestone' &&
      row.values.advance === 'Sebagian (uang muka %)' &&
      row.values.dpOut !== 'Ya'
    )
      errors.push({
        field: 'dpOut',
        message:
          'Backend menagih uang muka terpisah dan menghitung termin dari sisanya. Isi Uang Muka di Luar Termin dengan Ya; Tidak atau kosong belum didukung.',
      });
    if (kind === 'TAX' && row.values.dpp && !row.values.dpp.split('/').every((part) => Number.isSafeInteger(Number(part))))
      errors.push({
        field: 'dpp',
        message: 'Pembilang dan penyebut DPP harus bilangan bulat positif dalam batas angka aman.',
      });
    let payload = null;
    if (!errors.length) {
      const [record] = spec.build([row]);
      payload = payloadOf(kind, record, context);
      if (kind === 'PAYMENT_TERM') {
        if (['goods', 'both'].includes(payload.appliesTo) && !isGoodsCompatibleTerm(payload))
          errors.push({
            field: 'scope',
            message:
              'Backend belum mendukung termin barang dengan uang muka atau retensi pada penagihan bertahap. Gunakan syarat terpisah untuk barang dan jasa.',
          });
        normalizePaymentTerm(payload).errors.forEach((message) => errors.push({ field: 'file', message }));
      }
    }
    return { rowNumber: row.n, values: row.values, errors, payload };
  });
};

module.exports = { KINDS, keyOf, specOf, definitionOf, inspectRows };
