/**
 * Pure business rules of accounting periods (no database), so they can be unit tested.
 * LOCK only blocks the dates; CLOSE also posts a closing journal, so its dates cannot change and it can only be
 * taken back through a reopen that voids that journal.
 */
const { getRangeError, formatDay } = require('../../utils/reportFilter');

const PERIOD_TYPE = { LOCK: 'LOCK', CLOSE: 'CLOSE' };

/** Fields of a CLOSE period that may still be edited (the dates and status are tied to the closing journal). */
const CLOSE_EDITABLE_FIELDS = ['name', 'notes'];

class PeriodRuleError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PeriodRuleError';
  }
}

const toTime = (value) => new Date(value).getTime();

/**
 * @param {Object} period existing period ({ type })
 * @param {Object} updateBody requested changes
 * @throws {PeriodRuleError}
 */
const assertUpdateAllowed = (period, updateBody) => {
  if (period.type === PERIOD_TYPE.CLOSE) {
    const forbidden = Object.keys(updateBody).filter((key) => !CLOSE_EDITABLE_FIELDS.includes(key));
    if (forbidden.length > 0) {
      throw new PeriodRuleError(
        `Periode Tutup Buku hanya bisa diubah nama dan catatannya (${forbidden.join(
          ', '
        )} tidak boleh diubah). Gunakan Buka Kembali untuk membatalkan penutupan.`
      );
    }
    return;
  }
  if (updateBody.type && updateBody.type !== period.type) {
    throw new PeriodRuleError('Tipe periode tidak dapat diubah. Buat periode baru.');
  }
  const next = { ...period, ...updateBody };
  if (toTime(next.endDate) < toTime(next.startDate)) {
    throw new PeriodRuleError('End date tidak boleh sebelum start date');
  }
};

/** Whether a PATCH of a LOCK period changes what it covers (dates or active flag), so overlap must be checked again. */
const affectsCoverage = (period, updateBody) =>
  (updateBody.startDate !== undefined && toTime(updateBody.startDate) !== toTime(period.startDate)) ||
  (updateBody.endDate !== undefined && toTime(updateBody.endDate) !== toTime(period.endDate)) ||
  (updateBody.isActive === true && period.isActive === false);

/** @throws {PeriodRuleError} a CLOSE period is removed only by reopening it */
const assertDeleteAllowed = (period) => {
  if (period.type === PERIOD_TYPE.CLOSE) {
    throw new PeriodRuleError('Periode Tutup Buku tidak bisa dihapus. Gunakan Buka Kembali (reopen).');
  }
};

/**
 * @param {Object} period period to reopen
 * @param {Array<Object>} activeClosePeriods every active CLOSE period of the site (the period itself included)
 * @throws {PeriodRuleError}
 */
const assertReopenAllowed = (period, activeClosePeriods) => {
  if (period.type !== PERIOD_TYPE.CLOSE) {
    throw new PeriodRuleError('Hanya periode Tutup Buku yang bisa dibuka kembali. Hapus Lock Period untuk membukanya.');
  }
  if (!period.isActive) {
    throw new PeriodRuleError('Periode ini sudah tidak aktif');
  }
  const later = activeClosePeriods.find(
    (other) =>
      String(other.id || other._id) !== String(period.id || period._id) && toTime(other.endDate) > toTime(period.endDate)
  );
  if (later) {
    throw new PeriodRuleError(
      `Buka kembali periode "${later.name}" terlebih dahulu. Hanya Tutup Buku terakhir yang bisa dibuka kembali.`
    );
  }
};

const startOfDay = (value) => {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/**
 * Dates of a new CLOSE period. The books can only be closed for days that are over (the end date is not after
 * today), and the range follows the trial balance limit (max 1 year), since closing is reviewed on that report.
 * @param {Object} data { startDate, endDate }
 * @param {Date} [now]
 * @throws {PeriodRuleError}
 */
const assertCloseDatesAllowed = ({ startDate, endDate }, now = new Date()) => {
  if (startOfDay(endDate) > startOfDay(now)) {
    throw new PeriodRuleError(
      `Tutup Buku hanya bisa untuk tanggal yang sudah lewat. Tanggal akhir ${formatDay(
        endDate
      )} melewati hari ini (${formatDay(now)}).`
    );
  }
  const rangeError = getRangeError(startDate, endDate);
  if (rangeError) throw new PeriodRuleError(rangeError);
};

/**
 * A CLOSE period must not leave petty cash items behind: vouchers not replenished by the period end have their
 * expense outside the general ledger, and advances still out are not settled. Once the dates are closed they can no
 * longer be finished with a date inside the period.
 * @param {Object} check result of the petty cash period end check ({ hasOpenItems, funds })
 * @throws {PeriodRuleError}
 */
const assertNoOpenPettyCashItems = (check) => {
  if (!check || !check.hasOpenItems) return;
  const lines = check.funds.map((fund) => {
    const parts = [];
    if (fund.vouchers.length > 0) parts.push(`${fund.vouchers.length} voucher belum diganti`);
    if (fund.advances.length > 0) parts.push(`${fund.advances.length} kasbon belum selesai`);
    return `${fund.fund.code} ${fund.fund.name} (${parts.join(', ')})`;
  });
  throw new PeriodRuleError(
    `Tutup Buku sampai ${check.date} belum bisa dilakukan karena masih ada item kas kecil yang menggantung: ${lines.join(
      '; '
    )}. Selesaikan reimbursement dan kasbon tersebut terlebih dahulu.`
  );
};

module.exports = {
  PERIOD_TYPE,
  assertNoOpenPettyCashItems,
  assertCloseDatesAllowed,
  CLOSE_EDITABLE_FIELDS,
  PeriodRuleError,
  assertUpdateAllowed,
  affectsCoverage,
  assertDeleteAllowed,
  assertReopenAllowed,
};
