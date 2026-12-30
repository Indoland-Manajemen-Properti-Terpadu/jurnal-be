const moment = require('moment-timezone');

const displayDay = (value) => (value ? moment.tz(value, 'Asia/Jakarta').locale('id').format('D MMM YYYY') : '');

const exportPeriod = ({ search, startDate, endDate } = {}) => {
  if (search || (!startDate && !endDate)) return 'Semua tanggal';
  if (!startDate) return `Sampai ${displayDay(endDate)}`;
  if (!endDate) return `Sejak ${displayDay(startDate)}`;
  return `${displayDay(startDate)} - ${displayDay(endDate)}`;
};

module.exports = { exportPeriod, displayDay };
