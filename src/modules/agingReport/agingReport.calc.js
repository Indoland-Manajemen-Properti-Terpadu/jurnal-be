const moment = require('moment-timezone');
const { computeBalance } = require('../account/account.hierarchy');
const { AGING_BUCKETS, APP_TIMEZONE, bucketOf, daysBetween } = require('../purchaseBill/purchaseBill.aging');
const { roundMoney, roundAll } = require('../../utils/money');

const idOf = (value) => {
  if (!value) return '';
  // BSON ObjectId.id is a Buffer, not the public identifier.
  if (typeof value.toHexString === 'function') return value.toHexString();
  if (value._id && value._id !== value) return idOf(value._id);
  if (typeof value.id === 'string') return value.id;
  return String(value);
};
const number = (value) => Number(value) || 0;
const before = (value, end) => Boolean(value) && new Date(value) <= end;
const emptyBuckets = () => Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, 0]));

/** Strict report date in the business timezone; injectable clock keeps boundary tests deterministic. */
const reportBounds = (asOf, now = new Date()) => {
  const today = moment.tz(now, APP_TIMEZONE).startOf('day');
  const day = asOf ? moment.tz(asOf, 'YYYY-MM-DD', true, APP_TIMEZONE) : today;
  if (!day.isValid()) throw new Error('Per tanggal harus berupa tanggal valid YYYY-MM-DD');
  if (day.isAfter(today, 'day')) throw new Error('Per tanggal tidak boleh melewati hari ini');
  return {
    asOf: day.format('YYYY-MM-DD'),
    start: day.clone().startOf('day').toDate(),
    end: day.clone().endOf('day').toDate(),
  };
};

/** Whether a posted event still affects the books at cut-off, including backdated reversals. */
const activeAt = (event, journals, end, fallbackDate) => {
  const journal = journals.get(idOf(event.journalTransaction));
  if (journal) {
    if (!before(journal.transactionDate, end)) return false;
    const reversal = journals.get(idOf(journal.reversedBy));
    return !reversal || !before(reversal.transactionDate, end);
  }
  if (!before(fallbackDate, end)) return false;
  if (event.deleted && (!event.deletedAt || before(event.deletedAt, end))) return false;
  if (event.status === 'VOID' || event.voided) return Boolean(event.voidedAt) && !before(event.voidedAt, end);
  return true;
};

/** Reconstruct invoice balances from dated postings and settlements; never use today's remainingAmount. */
const reconstructInvoices = ({ kind, documents, payments, returns, journals, postings, accountIds, contacts, bounds }) => {
  const journalById = new Map(journals.map((journal) => [idOf(journal), journal]));
  const contactById = new Map(contacts.map((contact) => [idOf(contact), contact]));
  const postingByJournal = new Map();
  postings.forEach((row) => {
    if (!accountIds.has(idOf(row.account))) return;
    const key = idOf(row.journalId);
    const delta = computeBalance(number(row.debit), number(row.credit), { category: { isDebit: kind === 'receivable' } });
    postingByJournal.set(key, (postingByJournal.get(key) || 0) + delta);
  });
  const warnings = [];
  const knownJournalIds = new Set();
  const baseByInvoice = new Map();
  const linkBase = (invoiceId, journalId) => {
    const key = idOf(journalId);
    if (!key || knownJournalIds.has(key)) return;
    knownJournalIds.add(key);
    const journal = journalById.get(key);
    if (!journal) return;
    if (journal.reversedBy) knownJournalIds.add(idOf(journal.reversedBy));
    const balance = before(journal.transactionDate, bounds.end) ? postingByJournal.get(key) || 0 : 0;
    const reversal = journalById.get(idOf(journal.reversedBy));
    const reversed =
      reversal && before(reversal.transactionDate, bounds.end) ? postingByJournal.get(idOf(reversal)) || 0 : 0;
    baseByInvoice.set(invoiceId, (baseByInvoice.get(invoiceId) || 0) + balance + reversed);
  };
  const documentIds = new Set(documents.map(idOf));
  if (kind === 'receivable') {
    journals
      .filter(
        (journal) => ['SALE', 'SALE_ADJUSTMENT'].includes(journal.sourceType) && documentIds.has(idOf(journal.sourceId))
      )
      .forEach((journal) => linkBase(idOf(journal.sourceId), journal._id));
  }
  documents.forEach((doc) => {
    if (kind === 'payable') linkBase(idOf(doc), doc.journalTransaction);
    else (doc.items || []).forEach((item) => linkBase(idOf(doc), item.journalTransaction));
  });
  const markEvent = (event) => {
    if (!event.journalTransaction) return;
    knownJournalIds.add(idOf(event.journalTransaction));
    const journal = journalById.get(idOf(event.journalTransaction));
    if (journal?.reversedBy) knownJournalIds.add(idOf(journal.reversedBy));
  };
  const paid = new Map();
  const returned = new Map();
  const credited = new Map();
  const add = (map, id, amount) => map.set(idOf(id), (map.get(idOf(id)) || 0) + number(amount));
  payments.forEach((payment) => {
    markEvent(payment);
    // An unpaid PV (even a VOID draft) has no posting and must never settle a bill.
    if (kind === 'payable' && !payment.journalTransaction) return;
    if (!activeAt(payment, journalById, bounds.end, payment.paymentDate)) return;
    if (kind === 'receivable') add(paid, payment.sale, number(payment.amount) - number(payment.overpaymentAmount));
    else
      (payment.items || []).forEach((item) => {
        if (item.bill) add(paid, item.bill, item.amount);
      });
  });
  returns.forEach((ret) => {
    markEvent(ret);
    markEvent({ journalTransaction: ret.refundJournal });
    if (ret.status === 'DRAFT' || (!ret.journalTransaction && !ret.postedAt)) return;
    if (activeAt(ret, journalById, bounds.end, ret.transactionDate)) {
      add(
        returned,
        kind === 'receivable' ? ret.sale : ret.bill,
        kind === 'receivable' ? ret.appliedToInvoice : ret.finalAmount ?? ret.appliedToBill
      );
    }
    if (
      kind === 'payable' &&
      ret.refundJournal &&
      activeAt({ journalTransaction: ret.refundJournal }, journalById, bounds.end, ret.refundDate)
    ) {
      // AP return credit stays on the source invoice until refunded or moved to another bill.
      add(returned, ret.bill, -number(ret.refundAmount));
    }
    if (kind === 'receivable')
      (ret.applications || []).forEach((application) => {
        markEvent(application);
        if (activeAt(application, journalById, bounds.end, application.appliedAt))
          add(credited, application.sale, application.amount);
      });
  });
  const returnById = new Map(returns.map((ret) => [idOf(ret), ret]));
  if (kind === 'payable')
    documents.forEach((doc) => {
      (doc.creditApplications || []).forEach((application) => {
        markEvent(application);
        if (application.voided && !application.journalTransaction && !application.voidedAt)
          warnings.push({
            code: 'MISSING_CREDIT_VOID_DATE',
            invoiceId: idOf(doc),
            message: 'Alokasi kredit legacy dibatalkan tanpa tanggal; riwayat sebelum pembatalan tidak dapat dipastikan.',
          });
        if (activeAt(application, journalById, bounds.end, application.appliedAt)) {
          add(credited, doc._id, application.amount);
          if (application.source === 'RETURN') {
            const origin = returnById.get(idOf(application.sourceId));
            if (origin) add(credited, origin.bill, -number(application.amount));
          }
        }
      });
    });
  const invoices = documents.flatMap((doc) => {
    const key = idOf(doc);
    if (doc.status === 'DRAFT' || !before(doc.transactionDate, bounds.end)) return [];
    const hasPosting = baseByInvoice.has(key);
    if (!hasPosting && !activeAt(doc, journalById, bounds.end, doc.transactionDate)) return [];
    if (!hasPosting)
      warnings.push({
        code: 'MISSING_INVOICE_JOURNAL',
        invoiceId: key,
        message: 'Dokumen legacy tanpa jurnal terhubung; saldo memakai nilai dokumen dan perlu diperiksa.',
      });
    const originalAmount = hasPosting
      ? baseByInvoice.get(key)
      : number(doc.finalAmount) + (kind === 'receivable' ? number(doc.returnedAmount) : 0);
    const paidAmount = paid.get(key) || 0;
    const returnedAmount = returned.get(key) || 0;
    const creditAppliedAmount = credited.get(key) || 0;
    // When the invoice itself has been reversed its settlements are reversed too. A zero base is not an open invoice.
    const balance = originalAmount - paidAmount - returnedAmount - creditAppliedAmount;
    if (Math.abs(balance) < 1e-9) return [];
    const contact = contactById.get(idOf(kind === 'receivable' ? doc.customer : doc.vendor));
    const partyId = idOf(kind === 'receivable' ? doc.customer : doc.vendor);
    const party = {
      id: partyId,
      name: contact?.companyName || contact?.displayName || partyId,
      contactNumber: contact?.contactNumber || '',
    };
    const unit = (contact?.contactType || []).includes('Unit') ? party : null;
    const daysPastDue = doc.dueDate ? Math.max(0, daysBetween(doc.dueDate, bounds.start)) : 0;
    return [
      {
        id: key,
        transactionNumber: doc.transactionNumber,
        documentType: doc.documentType || (kind === 'receivable' ? 'sale' : 'purchaseBill'),
        referenceNumber: doc.customerRefNumber || doc.vendorInvoiceNumber || '',
        transactionDate: doc.transactionDate,
        dueDate: doc.dueDate || null,
        party,
        unit,
        daysPastDue,
        agingBucket: bucketOf(daysPastDue),
        originalAmount,
        paidAmount,
        returnedAmount,
        creditAppliedAmount,
        remainingAmount: balance,
      },
    ];
  });
  return { invoices, warnings, knownJournalIds };
};

/** Build cards, grouped matrix and drill-down from the same raw invoice rows. */
const buildMatrix = (invoices, { groupBy = 'party', search = '', partyId, precision }) => {
  const needle = search.trim().toLocaleLowerCase('id-ID');
  const filtered = invoices.filter(
    (row) =>
      (!partyId || row.party.id === partyId) &&
      (!needle ||
        [row.party.name, row.party.contactNumber, row.transactionNumber, row.referenceNumber].some((value) =>
          String(value || '')
            .toLocaleLowerCase('id-ID')
            .includes(needle)
        ))
  );
  const groups = new Map();
  const totals = { ...emptyBuckets(), total: 0 };
  let overdue = 0;
  let overdueCount = 0;
  let over90Count = 0;
  const round = (value) => roundMoney(value, precision);
  const roundInvoice = (row) => ({
    ...row,
    ...roundAll(
      {
        originalAmount: row.originalAmount,
        paidAmount: row.paidAmount,
        returnedAmount: row.returnedAmount,
        creditAppliedAmount: row.creditAppliedAmount,
        remainingAmount: row.remainingAmount,
      },
      precision
    ),
  });
  filtered.forEach((invoice) => {
    let key = invoice.party.id;
    let { name } = invoice.party;
    if (groupBy === 'invoice') {
      key = invoice.id;
      name = invoice.transactionNumber;
    }
    if (groupBy === 'unit') {
      key = invoice.unit?.id || 'unassigned';
      name = invoice.unit?.name || 'Tanpa unit';
    }
    const row = groups.get(key) || {
      id: key,
      name,
      party: groupBy === 'unit' ? invoice.unit : invoice.party,
      invoiceCount: 0,
      ...emptyBuckets(),
      total: 0,
      invoices: [],
    };
    row[invoice.agingBucket] += invoice.remainingAmount;
    row.total += invoice.remainingAmount;
    row.invoiceCount += 1;
    row.invoices.push(invoice);
    groups.set(key, row);
    totals[invoice.agingBucket] += invoice.remainingAmount;
    totals.total += invoice.remainingAmount;
    if (invoice.daysPastDue > 0) {
      overdue += invoice.remainingAmount;
      overdueCount += 1;
    }
    if (invoice.daysPastDue > 90) over90Count += 1;
  });
  const percent = (value) => (totals.total === 0 ? 0 : round((value / totals.total) * 100));
  return {
    rows: [...groups.values()]
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
      .map((row) => ({
        ...row,
        ...roundAll(
          Object.fromEntries([...AGING_BUCKETS.map(({ key }) => key), 'total'].map((key) => [key, row[key]])),
          precision
        ),
        invoices: row.invoices
          .sort(
            (a, b) => new Date(a.dueDate) - new Date(b.dueDate) || a.transactionNumber.localeCompare(b.transactionNumber)
          )
          .map(roundInvoice),
      })),
    invoices: filtered.map(roundInvoice),
    totals: roundAll(totals, precision),
    percentages: Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, percent(value)])),
    summary: {
      total: round(totals.total),
      invoiceCount: filtered.length,
      partyCount: new Set(filtered.map((row) => row.party.id)).size,
      overdue: { amount: round(overdue), count: overdueCount },
      over90: { amount: round(totals.over90), count: over90Count, percent: percent(totals.over90) },
    },
  };
};

module.exports = { idOf, number, before, reportBounds, activeAt, reconstructInvoices, buildMatrix };
