/** Pure: the activity history of a return, built from what is stored on it (no mongoose, so it can be tested). */

const LABEL = {
  CREATED: 'Dibuat',
  POSTED: 'Diterbitkan',
  VOIDED: 'Dibatalkan',
  REFUNDED: 'Dana dikembalikan',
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
  add('VOIDED', ret.voidedAt, ret.voidedBy, { reason: ret.voidReason });

  return events.sort((a, b) => new Date(a.at) - new Date(b.at));
};

module.exports = { buildActivities };
