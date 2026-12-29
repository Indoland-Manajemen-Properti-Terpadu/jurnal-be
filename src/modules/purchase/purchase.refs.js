const mongoose = require('mongoose');
const { paymentStatusLabelOf } = require('../purchasePayment/purchasePayment.constant');

/**
 * Small references of linked purchase documents and users for API responses, so the frontend can show "PO/2026/11/0001"
 * or "Andi · Staff" instead of a bare id without extra calls. One query per model and request.
 */

const idOf = (value) => (value && value._id ? value._id : value) || null;
const uniq = (ids) => [...new Set(ids.filter(Boolean).map((id) => String(idOf(id))))];

const FIELDS = {
  PurchaseRequest: 'transactionNumber status purpose',
  PurchaseOrder: 'transactionNumber status isService total reorder.sourceOrder',
  GoodsReceipt: 'transactionNumber status kind transactionDate',
  PurchaseBill: 'transactionNumber status vendorInvoiceNumber dueDate finalAmount remainingAmount',
  PurchasePaymentRequest: 'transactionNumber status kind amount',
  PurchasePayment: 'transactionNumber status transactionDate totalAmount paidAt approvalRequired',
  PurchaseReturn: 'transactionNumber status settlement finalAmount',
  SaleReturn: 'transactionNumber status finalAmount',
  Warehouse: 'code name isActive',
};

/**
 * `{ id, transactionNumber, status, ... }` of documents of one model, by id.
 * @param {string} model - mongoose model name (see FIELDS)
 * @param {Array} ids
 * @param {string} site
 * @returns {Promise<Map<string, Object>>}
 */
const refsOf = async (model, ids, site) => {
  const list = uniq(ids);
  const Model = mongoose.models[model];
  if (!Model || list.length === 0) return new Map();
  const docs = await Model.find({ _id: { $in: list }, site })
    .setOptions({ autopopulate: false })
    .select(FIELDS[model])
    .lean();
  return new Map(
    docs.map(({ _id, ...rest }) => [
      String(_id),
      { id: String(_id), ...rest, ...(model === 'PurchasePayment' ? { statusLabel: paymentStatusLabelOf(rest) } : {}) },
    ])
  );
};

/**
 * `{ id, name, email, title }` of users, by id. A user has no position field: the title is the names of their access
 * roles (e.g. "Staff Housekeeping").
 * @returns {Promise<Map<string, Object>>}
 */
const usersOf = async (ids) => {
  const list = uniq(ids);
  const { User, AccessRole } = mongoose.models;
  if (!User || list.length === 0) return new Map();
  // the raw collection: the User `find` hooks merge permissions and need full documents, not lean ones
  const users = await User.collection
    .find({ _id: { $in: list.map((id) => new mongoose.Types.ObjectId(id)) } })
    .project({ name: 1, email: 1, accessRole: 1 })
    .toArray();
  const roleIds = uniq(users.flatMap((u) => u.accessRole || []));
  const roles =
    AccessRole && roleIds.length
      ? await AccessRole.find({ _id: { $in: roleIds } })
          .setOptions({ autopopulate: false })
          .select('name')
          .lean()
      : [];
  const roleName = new Map(roles.map((r) => [String(r._id), r.name]));
  return new Map(
    users.map((u) => [
      String(u._id),
      {
        id: String(u._id),
        name: u.name,
        email: u.email,
        title: (u.accessRole || [])
          .map((r) => roleName.get(String(r)))
          .filter(Boolean)
          .join(', '),
      },
    ])
  );
};

/** The ref of one id from a map, or null. */
const pick = (map, id) => (id ? map.get(String(idOf(id))) || null : null);

module.exports = { refsOf, usersOf, pick, idOf };
