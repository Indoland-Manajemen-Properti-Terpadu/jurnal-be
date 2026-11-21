const { MOVEMENT_TYPE } = require('./stock.constant');
const { roundMoney } = require('../../utils/money');

const TRANSFER_TYPES = [MOVEMENT_TYPE.TRANSFER_IN, MOVEMENT_TYPE.TRANSFER_OUT];

/**
 * Kartu stok of one product: the movements (oldest first) with the balance after each one.
 * Without a warehouse the balance is the whole stock of the product (the running sums of every movement), with one
 * it is that warehouse's own (`runningQty`/`runningValue` as the ledger recorded them).
 * A transfer between warehouses moves stock but changes no total, so it is left out of "masuk" and "keluar" when
 * the card covers all warehouses.
 * @param {Array} movements - lean StockMovement documents of the product, sorted oldest first, up to the end date
 * @param {Object} range - `from` and `to` (Date or null) and `warehouse` (id or null)
 */
const buildCard = (movements, { from = null, to = null, warehouse = null } = {}) => {
  let qty = 0;
  let value = 0;
  let opening = { quantity: 0, value: 0 };
  let openingTaken = !from;
  let totalIn = 0;
  let totalOut = 0;
  const rows = [];
  movements.forEach((m) => {
    if (to && m.movementDate > to) return;
    qty += m.quantity;
    value += m.value;
    const balanceQty = warehouse ? m.runningQty : qty;
    const balanceValue = warehouse ? m.runningValue : value;
    if (from && m.movementDate < from) {
      opening = { quantity: balanceQty, value: balanceValue };
      return;
    }
    if (!openingTaken) openingTaken = true;
    const counted = warehouse || !TRANSFER_TYPES.includes(m.type);
    if (counted && m.quantity > 0) totalIn += m.quantity;
    if (counted && m.quantity < 0) totalOut += -m.quantity;
    rows.push({ movement: m, balanceQty, balanceValue });
  });
  const last = rows.length > 0 ? rows[rows.length - 1] : null;
  const closing = last ? { quantity: last.balanceQty, value: last.balanceValue } : opening;
  return {
    opening,
    closing,
    totalIn: roundMoney(totalIn, 4),
    totalOut: roundMoney(totalOut, 4),
    rows,
  };
};

module.exports = { buildCard };
