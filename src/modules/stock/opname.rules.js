const { round } = require('../../utils/math');
const { OPNAME_STATUS } = require('./stock.constant');

/**
 * Pure rules of the stock opname (no mongoose, so they can be unit tested): reasons and their accounts, transitions,
 * what a line is worth and what a posted opname journals.
 */

/** Why a count differs from the books. The reason decides the account of the difference (O10). */
const REASON = {
  RUSAK: 'rusak',
  KEDALUWARSA: 'kedaluwarsa',
  HILANG: 'hilang',
  SALAH_CATAT: 'salah_catat',
  DITEMUKAN: 'ditemukan',
  LAINNYA: 'lainnya',
};

const REASON_LABEL = {
  rusak: 'Rusak',
  kedaluwarsa: 'Kedaluwarsa',
  hilang: 'Hilang',
  salah_catat: 'Salah catat',
  ditemukan: 'Ditemukan',
  lainnya: 'Lainnya',
};

/** Direction a reason can be used for: `loss` (count below the books), `gain` (above), or both. */
const REASON_DIRECTION = {
  rusak: ['loss'],
  kedaluwarsa: ['loss'],
  hilang: ['loss'],
  ditemukan: ['gain'],
  salah_catat: ['loss', 'gain'],
  lainnya: ['loss', 'gain'],
};

/** Account mapping key of a reason (Settings > Persediaan > Akun selisih opname) and its default account number. */
const mappingKeyOf = (reason) => `opname_${reason}`;
const DEFAULT_REASON_ACCOUNT = {
  rusak: '6-60006',
  kedaluwarsa: '6-60006',
  hilang: '8-10006',
  salah_catat: '8-10001',
  ditemukan: '8-10001',
  lainnya: '8-10001',
};

/** Account categories (`CategoryAccount.categoryID`) an account of a reason may come from: expense, other expense, other income. */
const REASON_CATEGORIES = {
  rusak: ['BOP', 'BLN'],
  kedaluwarsa: ['BOP', 'BLN'],
  hilang: ['BOP', 'BLN'],
  ditemukan: ['PLN', 'BLN'],
  salah_catat: ['BOP', 'BLN', 'PLN'],
  lainnya: ['BOP', 'BLN', 'PLN'],
};

/** What each action may start from. */
const TRANSITIONS = {
  start: [OPNAME_STATUS.DRAFT],
  submit: [OPNAME_STATUS.COUNTING],
  approve: [OPNAME_STATUS.PENDING_APPROVAL],
  reject: [OPNAME_STATUS.PENDING_APPROVAL],
  cancel: [OPNAME_STATUS.DRAFT, OPNAME_STATUS.COUNTING, OPNAME_STATUS.PENDING_APPROVAL, OPNAME_STATUS.POSTED],
};

/** The warehouse is frozen from counting until the opname is posted or cancelled. */
const FROZEN_STATUSES = [OPNAME_STATUS.COUNTING, OPNAME_STATUS.PENDING_APPROVAL];

const canTransition = (status, action) => (TRANSITIONS[action] || []).includes(status);

const isCounted = (line) => line.countedQty !== null && line.countedQty !== undefined;

/** Counted minus book: plus is more stock than the books, minus is less. Zero until the line is counted. */
const diffOf = (line) => (isCounted(line) ? round(line.countedQty - line.bookQty, 4) : 0);

const directionOf = (diff) => (diff < 0 ? 'loss' : 'gain');

/** Reasons that fit a difference; none when there is no difference. */
const allowedReasons = (diff) =>
  diff === 0 ? [] : Object.values(REASON).filter((reason) => REASON_DIRECTION[reason].includes(directionOf(diff)));

/** Value of a line's difference at its unit cost (signed). */
const diffValueOf = (line, precision = 2) => round(diffOf(line) * (line.unitCost || 0), precision);

/**
 * What stops an opname from being sent for approval (O7, O8, O6). Empty when it can go.
 * @param {Array<Object>} lines - `{ countedQty, bookQty, unitCost, reason, note }`
 * @returns {{uncounted: number, problems: Array<{index: number, message: string}>}}
 */
const submitProblems = (lines) => {
  const problems = [];
  let uncounted = 0;
  lines.forEach((line, index) => {
    if (!isCounted(line)) {
      uncounted += 1;
      return;
    }
    const diff = diffOf(line);
    if (diff === 0) return;
    if (!line.reason) problems.push({ index, message: 'Pilih alasan selisih' });
    else if (!allowedReasons(diff).includes(line.reason))
      problems.push({ index, message: 'Arah selisih berubah, pilih alasan lagi' });
    else if (line.reason === REASON.LAINNYA && !String(line.note || '').trim()) {
      problems.push({ index, message: 'Tulis catatan untuk alasan Lainnya' });
    }
    if (diff > 0 && !(line.unitCost > 0))
      problems.push({ index, message: 'Isi harga satuan, produk ini belum punya harga rata-rata' });
  });
  return { uncounted, problems };
};

/**
 * Totals of an opname for the summary tab and the approval dialog.
 * @returns {{counted: number, total: number, withDiff: number, gainQty: number, lossQty: number, gainValue: number, lossValue: number, netValue: number}}
 */
const summarize = (lines, precision = 2) => {
  const diffs = lines.map((line) => ({ diff: diffOf(line), value: diffValueOf(line, precision) }));
  const gains = diffs.filter((d) => d.diff > 0);
  const losses = diffs.filter((d) => d.diff < 0);
  const sum = (list, key) =>
    round(
      list.reduce((total, d) => total + Math.abs(d[key]), 0),
      key === 'value' ? precision : 4
    );
  const gainValue = sum(gains, 'value');
  const lossValue = sum(losses, 'value');
  return {
    counted: lines.filter(isCounted).length,
    total: lines.length,
    withDiff: gains.length + losses.length,
    gainQty: sum(gains, 'diff'),
    lossQty: sum(losses, 'diff'),
    gainValue,
    lossValue,
    netValue: round(gainValue - lossValue, precision),
  };
};

/**
 * The movements and journals a posted opname makes: one per line whose difference is not zero (O9, O10).
 * More stock: Dr inventory / Cr reason account. Less stock: Dr reason account / Cr inventory.
 * @param {Array<Object>} lines
 * @param {(reason: string) => string} accountOf - account of a reason
 * @param {(line: Object) => string} inventoryOf - inventory account of the line's product
 * @param {number} precision
 */
const postingPlan = (lines, accountOf, inventoryOf, precision = 2) =>
  lines
    .map((line, index) => ({ line, index, diff: diffOf(line) }))
    .filter(({ diff }) => diff !== 0)
    .map(({ line, index, diff }) => ({
      index,
      product: line.product,
      reason: line.reason,
      direction: directionOf(diff),
      quantity: Math.abs(diff),
      unitCost: line.unitCost || 0,
      value: round(Math.abs(diff) * (line.unitCost || 0), precision),
      reasonAccount: accountOf(line.reason),
      inventoryAccount: inventoryOf(line),
    }));

/**
 * Preview of the journal per account before posting: what each reason account and the inventory accounts get.
 * @returns {Array<{account: string, debit: number, credit: number, reasons: string[], count: number}>}
 */
const journalPreview = (plan, precision = 2) => {
  const byAccount = new Map();
  const post = (account, debit, credit, reason) => {
    const key = String(account);
    const entry = byAccount.get(key) || { account, debit: 0, credit: 0, reasons: new Set(), count: 0 };
    entry.debit = round(entry.debit + debit, precision);
    entry.credit = round(entry.credit + credit, precision);
    if (reason) entry.reasons.add(reason);
    entry.count += 1;
    byAccount.set(key, entry);
  };
  plan.forEach((p) => {
    const gain = p.direction === 'gain';
    post(p.inventoryAccount, gain ? p.value : 0, gain ? 0 : p.value, null);
    post(p.reasonAccount, gain ? 0 : p.value, gain ? p.value : 0, p.reason);
  });
  return [...byAccount.values()].map((entry) => ({ ...entry, reasons: [...entry.reasons] }));
};

/**
 * What a counter (the Gudang role) may see of a line: never the books, the difference, the cost or the value (blind count).
 */
const blindLine = (line) => ({
  product: line.product,
  countedQty: line.countedQty,
  needsRecount: !!line.needsRecount,
  isFound: !!line.isFound,
  countedAt: line.countedAt,
});

module.exports = {
  REASON,
  REASON_LABEL,
  REASON_DIRECTION,
  REASON_CATEGORIES,
  DEFAULT_REASON_ACCOUNT,
  FROZEN_STATUSES,
  mappingKeyOf,
  canTransition,
  isCounted,
  diffOf,
  diffValueOf,
  directionOf,
  allowedReasons,
  submitProblems,
  summarize,
  postingPlan,
  journalPreview,
  blindLine,
};
