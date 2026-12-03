const httpStatus = require('http-status');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');

/** Find the first bookable day for a BA; a lock refuses posting and closed periods advance it. */
const resolveJournalDate = async (findPeriod, site, incidentDate) => {
  let date = new Date(incidentDate).toISOString().slice(0, 10);
  for (let i = 0; i < 24; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const period = await findPeriod(date, site);
    if (!period) return date;
    if (period.type !== 'CLOSE') {
      throw new ApiError(httpStatus.FORBIDDEN, `Tanggal jurnal berada dalam Lock Period (${period.name})`);
    }
    date = moment(period.endDate).tz('Asia/Jakarta').add(1, 'day').format('YYYY-MM-DD');
  }
  throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ditemukan periode terbuka untuk jurnal pelepasan');
};

module.exports = { resolveJournalDate };
