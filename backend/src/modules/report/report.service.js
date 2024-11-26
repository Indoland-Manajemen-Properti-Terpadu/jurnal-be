
const journal = require('../journal');

module.exports.getReportJournalEntry = async (filter, options) => {
  const data = await journal.service.getJournalTransaction(filter, options)

  return data
}
