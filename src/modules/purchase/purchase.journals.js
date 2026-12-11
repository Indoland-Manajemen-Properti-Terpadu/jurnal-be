/**
 * The journals of purchase documents as their detail screens show them (see `purchase.journalView.js`): one query
 * per model for all the journals of a document, with the reversal of a voided journal after it.
 */
const { JournalTransaction } = require('../journal/journal.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { Account } = require('../account/account.model');
const common = require('./purchase.common');
const { journalViewOf } = require('./purchase.journalView');

const key = (value) => String((value && value._id) || value || '');

const findJournals = (ids, site) =>
  JournalTransaction.find({ _id: { $in: ids }, site })
    .setOptions({ autopopulate: false })
    .select('transactionNumber referenceNumber transactionDate status notes reversedBy transactionDetail')
    .lean();

/**
 * @param {Array<{id: *, role: string, label: string}>} entries - the journals of the document and what each is for
 * @param {string} site
 * @returns {Promise<Array<Object>>} in the order of `entries`, each voided one followed by its reversal
 */
const journalsOf = async (entries, site) => {
  const wanted = entries.filter((e) => e.id);
  if (wanted.length === 0) return [];
  const journals = await findJournals(
    wanted.map((e) => e.id),
    site
  );
  const reversals = await findJournals(journals.map((j) => j.reversedBy).filter(Boolean), site);
  const all = [...journals, ...reversals];
  const [details, precision] = await Promise.all([
    JournalTransactionDetail.find({ _id: { $in: all.flatMap((j) => j.transactionDetail || []) } })
      .setOptions({ autopopulate: false })
      .select('account description debit credit')
      .lean(),
    common.getPrecision(site),
  ]);
  const accounts = await Account.find({ _id: { $in: details.map((d) => d.account).filter(Boolean) }, site })
    .setOptions({ autopopulate: false })
    .select('accountNumber name')
    .lean();
  const detailById = new Map(details.map((d) => [key(d), d]));
  const accountById = new Map(accounts.map((a) => [key(a), a]));
  const byId = new Map(all.map((j) => [key(j), j]));
  return wanted.flatMap(({ id, role, label }) => {
    const journal = byId.get(key(id));
    if (!journal) return [];
    const views = [journalViewOf(journal, detailById, accountById, { role, label }, precision)];
    const reversal = journal.reversedBy && byId.get(key(journal.reversedBy));
    if (reversal) {
      views.push(
        journalViewOf(reversal, detailById, accountById, { role: 'REVERSAL', label: `Jurnal balik ${label}` }, precision)
      );
    }
    return views;
  });
};

module.exports = { journalsOf };
