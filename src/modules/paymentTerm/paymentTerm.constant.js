/** Which purchase documents a term can be picked on: goods (PO), service (SPK) or both. */
const APPLIES_TO = {
  GOODS: 'goods',
  SERVICE: 'service',
  BOTH: 'both',
};

/** Payment before the work/goods: none, part of it (advance %), or all of it (100%). */
const ADVANCE_TYPE = {
  NONE: 'none',
  PARTIAL: 'partial',
  FULL: 'full',
};

/** How the bill is split: once, in several milestones, or per period. */
const BILLING_SPLIT = {
  SINGLE: 'single',
  MILESTONE: 'milestone',
  RECURRING: 'recurring',
};

/** Date the due date is counted from. */
const DUE_BASIS = {
  RECEIPT_DATE: 'receipt_date',
  VENDOR_INVOICE_DATE: 'vendor_invoice_date',
};

const PERIOD_UNIT = {
  MONTHLY: 'monthly',
  QUARTERLY: 'quarterly',
  SEMIANNUAL: 'semiannual',
  YEARLY: 'yearly',
};

const MAINTENANCE_UNIT = { DAY: 'day', MONTH: 'month', YEAR: 'year' };
const MAINTENANCE_UNIT_LABEL = {
  [MAINTENANCE_UNIT.DAY]: 'hari',
  [MAINTENANCE_UNIT.MONTH]: 'bulan',
  [MAINTENANCE_UNIT.YEAR]: 'tahun',
};

const PERIOD_UNIT_LABEL = {
  [PERIOD_UNIT.MONTHLY]: 'bulanan',
  [PERIOD_UNIT.QUARTERLY]: 'triwulanan',
  [PERIOD_UNIT.SEMIANNUAL]: 'semesteran',
  [PERIOD_UNIT.YEARLY]: 'tahunan',
};

const DUE_BASIS_LABEL = {
  [DUE_BASIS.RECEIPT_DATE]: 'penerimaan',
  [DUE_BASIS.VENDOR_INVOICE_DATE]: 'faktur vendor',
};

/** Wording of the due date in a sales document: the date it is counted from is the invoice date. */
const SALE_DUE_BASIS_LABEL = 'tanggal faktur';

/** Query `context` of the options endpoint. */
const OPTION_CONTEXT = { SALE: 'sale' };

const MIN_INSTALLMENTS = 2;
const MIN_PERIODS = 1;

module.exports = {
  APPLIES_TO,
  ADVANCE_TYPE,
  BILLING_SPLIT,
  DUE_BASIS,
  PERIOD_UNIT,
  MAINTENANCE_UNIT,
  MAINTENANCE_UNIT_LABEL,
  PERIOD_UNIT_LABEL,
  DUE_BASIS_LABEL,
  SALE_DUE_BASIS_LABEL,
  OPTION_CONTEXT,
  MIN_INSTALLMENTS,
  MIN_PERIODS,
};
