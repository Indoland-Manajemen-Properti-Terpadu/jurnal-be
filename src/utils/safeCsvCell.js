/** Prevent spreadsheet applications from interpreting exported text as a formula. */
const safeCsvCell = (value) => {
  if (typeof value !== 'string') return value;
  return /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
};

module.exports = { safeCsvCell };
