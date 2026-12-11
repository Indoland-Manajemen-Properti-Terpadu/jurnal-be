const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/**
 * Date as the reports show it: `31 Okt 2026`.
 * A `YYYY-MM-DD` string is taken as written; a Date is a day of the server time, like the dates of a query.
 * @param {string|Date} value
 * @returns {string}
 */
const formatDateId = (value) => {
  if (typeof value === 'string') {
    const [year, month, dayOfMonth] = value.slice(0, 10).split('-').map(Number);
    return `${dayOfMonth} ${MONTHS[month - 1]} ${year}`;
  }
  const date = new Date(value);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
};

module.exports = { MONTHS, formatDateId };
