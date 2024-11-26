
const journal = require('../journal');

module.exports.getReportJournalEntry = async (filter) => {
  const data = await journal.service.getJournalTransaction(filter)

  return data
}
