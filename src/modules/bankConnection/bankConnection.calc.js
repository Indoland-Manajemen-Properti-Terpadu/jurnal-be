const moment = require('moment');

/** Mutasibank row -> BankStatement fields. CR is inflow (+), DB is outflow (-). */
const toStatementFields = (row) => {
  const amount = Math.abs(Number(row.amount));
  if (!row.transaction_id || Number.isNaN(amount)) return null;
  const date = moment(row.date, ['YYYY-MM-DD HH:mm:ss', 'YYYY-MM-DD', moment.ISO_8601], true);
  if (!date.isValid()) return null;
  return {
    date: date.startOf('day').toDate(),
    amount: String(row.type).toUpperCase() === 'DB' ? -amount : amount,
    description: String(row.description || '')
      .trim()
      .slice(0, 999),
    reference: `mb:${row.transaction_id}`,
  };
};

module.exports = { toStatementFields };
