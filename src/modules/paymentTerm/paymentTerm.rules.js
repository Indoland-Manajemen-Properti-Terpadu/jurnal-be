/**
 * Pure payment term rules (no mongoose, unit tested): which fields belong to the chosen mechanism, which are required,
 * and the short labels for the settings table. The `default*` values are only the starting values of the quotation/PO
 * form; accounting can still change them per document.
 */
const {
  APPLIES_TO,
  ADVANCE_TYPE,
  BILLING_SPLIT,
  DUE_BASIS,
  PERIOD_UNIT,
  PERIOD_UNIT_LABEL,
  MAINTENANCE_UNIT,
  MAINTENANCE_UNIT_LABEL,
  DUE_BASIS_LABEL,
  SALE_DUE_BASIS_LABEL,
  OPTION_CONTEXT,
  MIN_INSTALLMENTS,
  MIN_PERIODS,
} = require('./paymentTerm.constant');

const isNil = (value) => value === null || value === undefined || value === '';
const isInt = (value) => Number.isInteger(value);
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

/** Every down payment is billed before it is paid, independently of the later billing schedule. */
const isAdvanceBilledApart = (term = {}) =>
  term.advanceType === ADVANCE_TYPE.PARTIAL || term.advanceType === ADVANCE_TYPE.FULL;

/** Mechanism fields that `normalizePaymentTerm` returns (besides the descriptive ones it copies). */
const MECHANISM_FIELDS = [
  'appliesTo',
  'advanceType',
  'billingSplit',
  'hasDueTerm',
  'dueBasis',
  'hasRetention',
  'defaultAdvancePercent',
  'defaultInstallments',
  'defaultGoodsInstallments',
  'advanceOutsideInstallments',
  'defaultDueDays',
  'periodUnit',
  'defaultPeriods',
  'defaultRetentionPercent',
  'defaultMaintenanceMonths',
  'defaultMaintenanceDuration',
  'defaultMaintenanceUnit',
  'days',
];

/**
 * Old clients send only `{ name, days }`: read `days` as the due days (and a due term when it is more than 0) unless the
 * new fields are sent. Returns a new object.
 * @param {Object} payload
 * @returns {Object}
 */
const applyLegacyDays = (payload = {}) => {
  const result = { ...payload };
  if (!isNil(result.days)) {
    if (result.defaultDueDays === undefined) result.defaultDueDays = result.days;
    if (result.hasDueTerm === undefined) result.hasDueTerm = Number(result.days) > 0;
  }
  delete result.days;
  return result;
};

/**
 * Fill the defaults, clear the fields that do not apply to the chosen mechanism and check the required ones. Run it on
 * the whole term (on update: the stored term merged with the payload).
 * @param {Object} input
 * @returns {{ value: Object, errors: string[] }}
 */
const normalizePaymentTerm = (input = {}) => {
  const errors = [];
  const value = { ...input };

  value.appliesTo = input.appliesTo || APPLIES_TO.BOTH;
  value.advanceType = input.advanceType || ADVANCE_TYPE.NONE;
  value.billingSplit = input.billingSplit || BILLING_SPLIT.SINGLE;
  value.dueBasis = input.dueBasis || DUE_BASIS.VENDOR_INVOICE_DATE;
  value.hasDueTerm = input.hasDueTerm === undefined || input.hasDueTerm === null ? true : Boolean(input.hasDueTerm);
  value.hasRetention = Boolean(input.hasRetention);
  value.advanceOutsideInstallments = Boolean(input.advanceOutsideInstallments);

  if (!Object.values(APPLIES_TO).includes(value.appliesTo)) errors.push('Jenis termin (appliesTo) tidak valid');
  if (!Object.values(ADVANCE_TYPE).includes(value.advanceType)) errors.push('Jenis pembayaran di muka tidak valid');
  if (!Object.values(BILLING_SPLIT).includes(value.billingSplit)) errors.push('Pemecahan tagihan tidak valid');
  if (!Object.values(DUE_BASIS).includes(value.dueBasis)) errors.push('Dasar jatuh tempo tidak valid');

  // advance payment
  if (value.advanceType === ADVANCE_TYPE.NONE) {
    value.defaultAdvancePercent = null;
  } else if (value.advanceType === ADVANCE_TYPE.FULL) {
    value.defaultAdvancePercent = 100;
  } else {
    const percent = input.defaultAdvancePercent;
    if (isNil(percent)) {
      errors.push('Persen uang muka wajib diisi untuk pembayaran di muka sebagian');
    } else if (!isNumber(percent) || percent < 1 || percent > 99) {
      errors.push('Persen uang muka harus antara 1 dan 99');
    }
    value.defaultAdvancePercent = isNil(percent) ? null : percent;
  }

  value.defaultGoodsInstallments =
    value.billingSplit === BILLING_SPLIT.MILESTONE && value.appliesTo !== APPLIES_TO.SERVICE
      ? input.defaultGoodsInstallments ?? null
      : null;
  if (
    value.defaultGoodsInstallments != null &&
    (!isInt(value.defaultGoodsInstallments) || value.defaultGoodsInstallments < 2 || value.defaultGoodsInstallments > 24)
  )
    errors.push('Jumlah termin barang harus antara 2 dan 24');

  // billing split
  if (value.billingSplit === BILLING_SPLIT.MILESTONE) {
    const installments = input.defaultInstallments;
    if (isNil(installments)) {
      errors.push('Jumlah termin wajib diisi untuk tagihan beberapa termin');
    } else if (!isInt(installments) || installments < MIN_INSTALLMENTS) {
      errors.push(`Jumlah termin minimal ${MIN_INSTALLMENTS}`);
    }
    value.defaultInstallments = isNil(installments) ? null : installments;
  } else {
    value.defaultInstallments = null;
  }

  if (value.billingSplit === BILLING_SPLIT.RECURRING) {
    if (isNil(input.periodUnit)) {
      errors.push('Satuan periode wajib diisi untuk tagihan berulang');
    } else if (!Object.values(PERIOD_UNIT).includes(input.periodUnit)) {
      errors.push('Satuan periode tidak valid');
    }
    const periods = input.defaultPeriods;
    if (isNil(periods)) {
      errors.push('Jumlah periode wajib diisi untuk tagihan berulang');
    } else if (!isInt(periods) || periods < MIN_PERIODS) {
      errors.push(`Jumlah periode minimal ${MIN_PERIODS}`);
    }
    value.periodUnit = isNil(input.periodUnit) ? null : input.periodUnit;
    value.defaultPeriods = isNil(periods) ? null : periods;
  } else {
    value.periodUnit = null;
    value.defaultPeriods = null;
  }

  // Every advance is its own vendor bill before payment. Later bills cover only the remaining order value.
  value.advanceOutsideInstallments = isAdvanceBilledApart(value);

  // retention
  if (value.hasRetention && value.billingSplit === BILLING_SPLIT.RECURRING) {
    errors.push('Retensi belum bisa dipakai untuk tagihan berulang');
  }
  if (value.hasRetention) {
    const percent = input.defaultRetentionPercent;
    const duration = isNil(input.defaultMaintenanceDuration)
      ? input.defaultMaintenanceMonths
      : input.defaultMaintenanceDuration;
    const unit = input.defaultMaintenanceUnit || MAINTENANCE_UNIT.MONTH;
    if (isNil(percent)) {
      errors.push('Persen retensi wajib diisi jika ada retensi');
    } else if (!isNumber(percent) || percent < 0 || percent > 100) {
      errors.push('Persen retensi harus antara 0 dan 100');
    }
    if (isNil(duration)) {
      errors.push('Masa pemeliharaan wajib diisi jika ada retensi');
    } else if (!isInt(duration) || duration < 0) {
      errors.push('Masa pemeliharaan tidak boleh negatif');
    }
    if (!Object.values(MAINTENANCE_UNIT).includes(unit)) errors.push('Satuan masa pemeliharaan tidak valid');
    if (
      value.billingSplit === BILLING_SPLIT.SINGLE &&
      value.advanceType === ADVANCE_TYPE.PARTIAL &&
      isNumber(percent) &&
      isNumber(value.defaultAdvancePercent) &&
      percent > 100 - value.defaultAdvancePercent
    ) {
      errors.push('Persen retensi tidak boleh melebihi sisa pelunasan setelah uang muka');
    }
    value.defaultRetentionPercent = isNil(percent) ? null : percent;
    value.defaultMaintenanceDuration = isNil(duration) ? null : duration;
    value.defaultMaintenanceUnit = unit;
    value.defaultMaintenanceMonths = unit === MAINTENANCE_UNIT.MONTH && !isNil(duration) ? duration : null;
  } else {
    value.defaultRetentionPercent = null;
    value.defaultMaintenanceMonths = null;
    value.defaultMaintenanceDuration = null;
    value.defaultMaintenanceUnit = null;
  }

  // due term: without one the due date is the reference date itself (0 days)
  if (value.hasDueTerm) {
    const days = input.defaultDueDays;
    if (isNil(days)) {
      errors.push('Tenggat (hari) wajib diisi jika faktur punya tenggat');
    } else if (!isInt(days) || days < 0) {
      errors.push('Tenggat (hari) tidak boleh negatif');
    }
    value.defaultDueDays = isNil(days) ? null : days;
  } else {
    value.defaultDueDays = 0;
  }

  // `days` is what sales, purchase bills and contacts read for the due date
  value.days = value.hasDueTerm && isInt(value.defaultDueDays) ? value.defaultDueDays : 0;

  return { value, errors };
};

/**
 * Short labels for the settings table: the payment (advance) column and the billing column.
 * @param {Object} term
 * @param {string} [context] `sale`: the due date is counted from the invoice date, whatever `dueBasis` says
 * @returns {{ paymentLabel: string, billingLabel: string, dueLabel: string }}
 */
const buildSummary = (term = {}, context) => {
  let paymentLabel = 'Tanpa uang muka';
  if (term.advanceType === ADVANCE_TYPE.FULL) paymentLabel = 'Penuh di muka (100%)';
  if (term.advanceType === ADVANCE_TYPE.PARTIAL) {
    paymentLabel = isNil(term.defaultAdvancePercent) ? 'Uang muka' : `Uang muka ${term.defaultAdvancePercent}%`;
  }

  let billingLabel = 'Sekali tagih';
  if (term.billingSplit === BILLING_SPLIT.MILESTONE) {
    billingLabel = isNil(term.defaultInstallments) ? 'Beberapa termin' : `${term.defaultInstallments} termin`;
    if (isAdvanceBilledApart(term)) billingLabel += ' (di luar uang muka)';
    if (term.hasRetention) {
      const duration = isNil(term.defaultMaintenanceDuration)
        ? term.defaultMaintenanceMonths
        : term.defaultMaintenanceDuration;
      const maintenance = isNil(duration)
        ? ''
        : ` selama ${duration} ${MAINTENANCE_UNIT_LABEL[term.defaultMaintenanceUnit] || 'bulan'}`;
      billingLabel += ` + retensi ${
        isNil(term.defaultRetentionPercent) ? '' : `${term.defaultRetentionPercent}%`
      }${maintenance}`;
    }
  }
  if (term.billingSplit === BILLING_SPLIT.RECURRING) {
    const unit = PERIOD_UNIT_LABEL[term.periodUnit] || '';
    billingLabel = `${isNil(term.defaultPeriods) ? '' : `${term.defaultPeriods} `}periode ${unit}`.trim();
  }
  if (term.billingSplit === BILLING_SPLIT.SINGLE && term.hasRetention) {
    const duration = isNil(term.defaultMaintenanceDuration)
      ? term.defaultMaintenanceMonths
      : term.defaultMaintenanceDuration;
    const maintenance = isNil(duration)
      ? ''
      : ` selama ${duration} ${MAINTENANCE_UNIT_LABEL[term.defaultMaintenanceUnit] || 'bulan'}`;
    billingLabel += ` + retensi ${
      isNil(term.defaultRetentionPercent) ? '' : `${term.defaultRetentionPercent}%`
    }${maintenance}`;
  }

  const basis =
    context === OPTION_CONTEXT.SALE
      ? SALE_DUE_BASIS_LABEL
      : DUE_BASIS_LABEL[term.dueBasis] || DUE_BASIS_LABEL[DUE_BASIS.VENDOR_INVOICE_DATE];
  const dueLabel =
    term.hasDueTerm === false
      ? 'Tanpa tenggat'
      : `${isNil(term.defaultDueDays) ? 0 : term.defaultDueDays} hari dari ${basis}`;

  return { paymentLabel, billingLabel, dueLabel };
};

/**
 * Terms shown in the dropdown of a document type: active ones made for that type or for both.
 * @param {string} [appliesTo] goods | service
 * @returns {string[]|null} appliesTo values to match, or null for all
 */
const optionAppliesTo = (appliesTo) => {
  if (!appliesTo || appliesTo === APPLIES_TO.BOTH) return null;
  return [appliesTo, APPLIES_TO.BOTH];
};

/** Goods keep their physical quantity on one PO line, including when a partial advance is paid separately. */
const isGoodsCompatibleTerm = (term) =>
  !term ||
  !term.billingSplit ||
  term.billingSplit === BILLING_SPLIT.SINGLE ||
  ([BILLING_SPLIT.MILESTONE, BILLING_SPLIT.RECURRING].includes(term.billingSplit) &&
    (!term.advanceType || term.advanceType === ADVANCE_TYPE.NONE) &&
    !term.hasRetention);

/**
 * Mongo filter for the terms a sales document can use: one bill, no advance, no retention. A sale has no instalment
 * or retention flow, so the other mechanisms would only be a label. A stored term without the field counts as simple.
 */
const SIMPLE_TERM_FILTER = {
  advanceType: { $in: [ADVANCE_TYPE.NONE, null] },
  billingSplit: { $in: [BILLING_SPLIT.SINGLE, null] },
  hasRetention: { $ne: true },
};

module.exports = {
  SIMPLE_TERM_FILTER,
  MECHANISM_FIELDS,
  applyLegacyDays,
  normalizePaymentTerm,
  buildSummary,
  optionAppliesTo,
  isGoodsCompatibleTerm,
  isAdvanceBilledApart,
};
