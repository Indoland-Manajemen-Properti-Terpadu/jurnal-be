const { roundMoney } = require('../../utils/money');

const CODES = {
  electricity: 'electric_utility',
  water: 'water_utility',
  service_charge: 'ipl_sc',
  sinking_fund: 'ipl_sf',
  pokok: 'outstanding',
  other: 'other_cost',
  other_fees: 'other_cost',
};

const reconcile = (row, sale, productCodes, precision) => {
  if (row.settled) {
    if (roundMoney(sale.remainingAmount, precision) !== 0) {
      throw new Error(`Proapps payment has not settled in accounting: ${row.externalId}`);
    }
    return { components: {}, finePaidAdjustment: 0 };
  }
  const components = {};
  let sourcePrincipal = 0;
  let recordedPrincipal = 0;
  Object.entries(row.components).forEach(([type, value]) => {
    if (['fine', 'late_fine', 'denda'].includes(type)) return;
    const code = CODES[type] || type;
    const items = sale.items.filter((item) => productCodes[String(item.product)] === code);
    const remaining = items.reduce((sum, item) => sum + Math.max(0, item.amount - (item.paidAmount || 0)), 0);
    const difference = roundMoney(value - remaining, precision);
    if ((!row.coveredByInstallment && difference !== 0) || difference < 0 || (!items.length && value > 0)) {
      throw new Error(`Unreconciled ${type} on invoice ${row.externalId}`);
    }
    components[type] = difference;
    sourcePrincipal += Number(value);
    recordedPrincipal += remaining;
  });
  const fineOutstanding = Math.max(0, (sale.lateFeeAmount || 0) - (sale.lateFeePaidAmount || 0));
  const bookPrincipal = roundMoney(sale.remainingAmount - fineOutstanding, precision);
  if (
    roundMoney(bookPrincipal - recordedPrincipal, precision) !== 0 ||
    (!row.coveredByInstallment && roundMoney(sourcePrincipal - bookPrincipal, precision) !== 0)
  ) {
    throw new Error(`Unreconciled principal on invoice ${row.externalId}`);
  }
  const finePaidAdjustment = roundMoney((sale.lateFeePaidAmount || 0) - (row.finePaidRecorded || 0), precision);
  if (finePaidAdjustment < 0 || (finePaidAdjustment > 0 && !row.coveredByInstallment)) {
    throw new Error(`Unreconciled paid fines on invoice ${row.externalId}`);
  }
  const sourceFine = ['fine', 'late_fine', 'denda'].reduce((sum, key) => sum + Number(row.components[key] || 0), 0);
  if (roundMoney(sourceFine - finePaidAdjustment - fineOutstanding, precision) < 0) {
    throw new Error(`Unreconciled fine receivable on invoice ${row.externalId}`);
  }
  let unassignedFine = finePaidAdjustment;
  ['fine', 'late_fine', 'denda'].forEach((key) => {
    components[key] = Math.min(Number(row.components[key] || 0), unassignedFine);
    unassignedFine = roundMoney(unassignedFine - components[key], precision);
  });
  return { components, finePaidAdjustment };
};

module.exports = { reconcile };
