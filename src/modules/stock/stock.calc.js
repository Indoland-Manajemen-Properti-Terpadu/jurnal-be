/**
 * Pure stock arithmetic (moving average). No database, so it can be unit tested without mongoose.
 * A balance is `{ quantity, value }`; the average cost is derived from them, never stored as the truth.
 */
const { round } = require('../../utils/math');
const { QTY_PRECISION, VALUE_PRECISION, COST_PRECISION, STOCK_ERROR } = require('./stock.constant');

class StockError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'StockError';
    this.code = code;
  }
}

const num = (value) => Number(value) || 0;

/** Average cost of a balance; 0 when there is no stock. */
const averageCost = ({ quantity, value }) => {
  const qty = num(quantity);
  return qty > 0 ? round(num(value) / qty, COST_PRECISION) : 0;
};

/**
 * Apply a signed movement to a balance. Refuses a balance below zero in quantity or value: stock cannot go negative.
 * @param {{quantity: number, value: number}} balance
 * @param {{quantity: number, value: number}} delta - positive adds, negative takes out
 * @returns {{quantity: number, value: number, avgCost: number}}
 * @throws {StockError}
 */
const applyDelta = (balance, delta) => {
  const quantity = round(num(balance.quantity) + num(delta.quantity), QTY_PRECISION);
  const value = round(num(balance.value) + num(delta.value), VALUE_PRECISION);
  if (quantity < 0) {
    throw new StockError(STOCK_ERROR.INSUFFICIENT_STOCK, 'Stok tidak mencukupi');
  }
  if (value < 0) {
    throw new StockError(STOCK_ERROR.NEGATIVE_VALUE, 'Nilai persediaan tidak boleh negatif');
  }
  return { quantity, value, avgCost: averageCost({ quantity, value }) };
};

/**
 * Take `quantity` out at the average cost. The value is the share of the balance value, so taking out everything
 * takes exactly the whole value and no rounding residue is left behind.
 * @param {{quantity: number, value: number}} balance
 * @param {number} quantity - positive
 * @param {{unitCost?: number}} [options] - take it out at this cost instead (stock opname: the combined average cost
 *   of the count date); never more than the balance holds
 * @returns {{balance: {quantity: number, value: number, avgCost: number}, movement: {quantity: number, unitCost: number, value: number}}}
 *   `movement` is signed (negative quantity and value), ready to store.
 * @throws {StockError}
 */
const issue = (balance, quantity, { unitCost } = {}) => {
  const qty = round(num(quantity), QTY_PRECISION);
  if (!(qty > 0)) throw new StockError(STOCK_ERROR.INVALID_QUANTITY, 'Jumlah harus lebih dari 0');
  const onHand = round(num(balance.quantity), QTY_PRECISION);
  if (qty > onHand) throw new StockError(STOCK_ERROR.INSUFFICIENT_STOCK, 'Stok tidak mencukupi');

  const atCost = unitCost !== undefined && unitCost !== null;
  let takenValue;
  if (qty === onHand) takenValue = round(num(balance.value), VALUE_PRECISION);
  else if (atCost)
    takenValue = Math.min(round(qty * num(unitCost), VALUE_PRECISION), round(num(balance.value), VALUE_PRECISION));
  else takenValue = round((num(balance.value) * qty) / onHand, VALUE_PRECISION);
  const next = applyDelta(balance, { quantity: -qty, value: -takenValue });
  return {
    balance: next,
    movement: { quantity: -qty, unitCost: round(takenValue / qty, COST_PRECISION), value: -takenValue },
  };
};

/**
 * Bring stock in at a given value.
 * @param {{quantity: number, value: number}} balance
 * @param {{quantity: number, value: number}} incoming - positive quantity, value >= 0
 */
const receive = (balance, { quantity, value }) => {
  const qty = round(num(quantity), QTY_PRECISION);
  if (!(qty > 0)) throw new StockError(STOCK_ERROR.INVALID_QUANTITY, 'Jumlah harus lebih dari 0');
  const val = round(num(value), VALUE_PRECISION);
  if (val < 0) throw new StockError(STOCK_ERROR.NEGATIVE_VALUE, 'Nilai persediaan tidak boleh negatif');
  return {
    balance: applyDelta(balance, { quantity: qty, value: val }),
    movement: { quantity: qty, unitCost: round(val / qty, COST_PRECISION), value: val },
  };
};

/**
 * The movement that undoes `movement`, with exactly the same quantity and value (not today's average cost), so the
 * reversed journal and the stock value stay equal.
 * @param {{quantity: number, value: number}} balance
 * @param {{quantity: number, value: number}} movement - the stored (signed) movement being undone
 */
const reverse = (balance, movement) => {
  const quantity = -num(movement.quantity);
  const value = -num(movement.value);
  return {
    balance: applyDelta(balance, { quantity, value }),
    movement: {
      quantity,
      value,
      unitCost: quantity === 0 ? 0 : round(Math.abs(value / quantity), COST_PRECISION),
    },
  };
};

const dayOf = (date) => new Date(date).toISOString().slice(0, 10);

/**
 * Movements are not recalculated into the past, so a movement may not be dated on an earlier day than the latest
 * one of the same product and warehouse. Compared by day: documents carry a date, not a time.
 * @param {Date|string} date
 * @param {Date|string|null} lastDate
 * @returns {boolean}
 */
const isBackdated = (date, lastDate) => !!lastDate && dayOf(date) < dayOf(lastDate);

module.exports = { StockError, averageCost, applyDelta, issue, receive, reverse, isBackdated };
