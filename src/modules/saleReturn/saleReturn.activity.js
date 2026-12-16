/** Pure: the activity history of a return, built from what is stored on it (no mongoose, so it can be tested). */

const LABEL = {
  CREATED: 'Dibuat',
  UPDATED: 'Diubah',
  POSTED: 'Diterbitkan',
  SUBMITTED: 'Diajukan untuk persetujuan',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  VOIDED: 'Dibatalkan',
  REFUNDED: 'Dana dikembalikan',
  REFUND_REQUESTED: 'Refund diajukan',
  CREDIT_APPLIED: 'Kredit dipakai',
  CREDIT_UNAPPLIED: 'Pemakaian kredit dibatalkan',
};

/** `{ id, name }` of a user that is populated (has `name`) or only an id; `null` when nobody is recorded. */
const actor = (user) => {
  if (!user) return null;
  if (user.name !== undefined) return { id: String(user.id || user._id), name: user.name || null };
  return { id: String(user), name: null };
};

/**
 * Who did what and when, oldest first. A refund that was undone leaves no trace (its fields are cleared), and so does
 * a credit use made before `voidedAt` / `voidedBy` were kept: it shows as applied, with `voided: true`.
 * @param {Object} ret - a return whose `createdBy`, `postedBy`, `voidedBy`, `refundedBy` and the `appliedBy` /
 *   `voidedBy` of its applications may be populated users
 * @returns {Array<{type: string, label: string, at: Date, by: ({id: string, name: string|null}|null), amount?: number,
 *   saleNumber?: string, reason?: string, voided?: boolean}>}
 */
const buildActivities = (ret) => {
  const events = [];
  const add = (type, at, by, extra = {}) => {
    if (at) events.push({ type, label: LABEL[type], at, by: actor(by), ...extra });
  };

  add('CREATED', ret.createdAt, ret.createdBy);
  (ret.decisionHistory || []).forEach((entry) => add(entry.type, entry.at, entry.by, { reason: entry.note }));
  add('POSTED', ret.postedAt, ret.postedBy);
  (ret.applications || []).forEach((application) => {
    add('CREDIT_APPLIED', application.appliedAt, application.appliedBy, {
      amount: application.amount,
      saleNumber: application.saleNumber,
      voided: Boolean(application.voided),
    });
    if (application.voided) {
      add('CREDIT_UNAPPLIED', application.voidedAt, application.voidedBy, {
        amount: application.amount,
        saleNumber: application.saleNumber,
      });
    }
  });
  add('REFUNDED', ret.refundedAt, ret.refundedBy, { amount: ret.refundAmount });
  (ret.refundRequests || []).forEach((refund) => {
    add('REFUND_REQUESTED', refund.requestedAt, refund.requestedBy, {
      amount: refund.amount,
      requestNumber: refund.requestNumber,
    });
    if (refund.status === 'PAID') {
      add('REFUNDED', refund.paidAt, refund.paidBy, {
        amount: refund.amount,
        requestNumber: refund.requestNumber,
        voucherNumber: refund.voucherNumber,
      });
    }
  });
  add('VOIDED', ret.voidedAt, ret.voidedBy, { reason: ret.voidReason });

  return events.sort((a, b) => new Date(a.at) - new Date(b.at));
};

module.exports = { buildActivities };
