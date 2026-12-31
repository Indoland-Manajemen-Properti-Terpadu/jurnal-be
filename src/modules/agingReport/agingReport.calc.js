const moment = require('moment-timezone');
const { computeBalance } = require('../account/account.hierarchy');
const { AGING_BUCKETS, APP_TIMEZONE, bucketOf, daysBetween } = require('../purchaseBill/purchaseBill.aging');
const { roundMoney, roundAll } = require('../../utils/money');

const idOf = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  // BSON ObjectId.id is a Buffer, not the public identifier.
  if (typeof value.toHexString === 'function') return value.toHexString();
  if (value._id && value._id !== value) return idOf(value._id);
  if (typeof value.id === 'string') return value.id;
  return String(value);
};
const number = (value) => Number(value) || 0;
const before = (value, end) => Boolean(value) && (value instanceof Date ? value : new Date(value)) <= end;
// Fine and adjustment journals made before 10 Nov 2026 carry no source: only this system text names their invoice.
const UNSOURCED_ADJUSTMENT =
  /^(?:Penambahan Denda Keterlambatan|Koreksi Pengurangan AR Denda|Penyesuaian (?:Penambahan|Pengurangan) Piutang) .*Invoice (.+)$/;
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
  const contributions = [];
  const contribute = (invoiceId, amount, journalId, reason) => {
    if (amount) contributions.push({ invoiceId: idOf(invoiceId), amount, journalId: idOf(journalId) || null, reason });
  };
  const settlementAmount = (event, fallback, invoiceId, direction = -1) => {
    const journalId = idOf(event.journalTransaction);
    if (journalId && postingByJournal.has(journalId)) return direction * postingByJournal.get(journalId);
    if (journalId)
      warnings.push({
        code: 'MISSING_SETTLEMENT_CONTROL_POSTING',
        invoiceId: idOf(invoiceId),
        journalId,
        message:
          'Pelunasan tidak memiliki mutasi akun kontrol yang valid; memakai nilai dokumen dan ditampilkan sebagai selisih rekonsiliasi.',
      });
    return number(fallback);
  };
  const knownJournalIds = new Set();
  const baseByInvoice = new Map();
  const linkBase = (invoiceId, journalId) => {
    const key = idOf(journalId);
    if (!key || knownJournalIds.has(key)) return;
    knownJournalIds.add(key);
    const journal = journalById.get(key);
    if (!journal) return;
    if (journal.reversedBy) knownJournalIds.add(idOf(journal.reversedBy));
    if (!postingByJournal.has(key)) {
      // postings after the report date are not loaded, so their absence says nothing about the mapping
      if (!before(journal.transactionDate, bounds.end)) return;
      warnings.push({
        code: 'MISSING_INVOICE_CONTROL_POSTING',
        invoiceId,
        message: 'Jurnal faktur tidak memiliki posting akun kontrol yang valid; periksa mapping dokumen.',
      });
      return;
    }
    const balance = before(journal.transactionDate, bounds.end) ? postingByJournal.get(key) || 0 : 0;
    const reversal = journalById.get(idOf(journal.reversedBy));
    const reversed =
      reversal && before(reversal.transactionDate, bounds.end) ? postingByJournal.get(idOf(reversal)) || 0 : 0;
    contribute(invoiceId, balance + reversed, key, 'Faktur dan penyesuaian');
    baseByInvoice.set(invoiceId, (baseByInvoice.get(invoiceId) || 0) + balance + reversed);
  };
  const documentIds = new Set(documents.filter((doc) => doc.kind !== 'RETENTION_RELEASE').map(idOf));
  if (kind === 'receivable') {
    journals
      .filter(
        (journal) => ['SALE', 'SALE_ADJUSTMENT'].includes(journal.sourceType) && documentIds.has(idOf(journal.sourceId))
      )
      .forEach((journal) => linkBase(idOf(journal.sourceId), journal._id));
  }
  documents.forEach((doc) => {
    if (kind === 'payable') linkBase(idOf(doc), doc.journalTransaction);
    else {
      linkBase(idOf(doc), doc.journalTransaction);
      (doc.items || []).forEach((item) => linkBase(idOf(doc), item.journalTransaction));
    }
  });
  if (kind === 'receivable') {
    const idByNumber = new Map(documents.filter((doc) => !doc.deleted).map((doc) => [doc.transactionNumber, idOf(doc)]));
    postings.forEach((row) => {
      const journal = journalById.get(idOf(row.journalId));
      if (!journal || journal.sourceType || journal.reverses) return;
      const invoiceId = idByNumber.get(UNSOURCED_ADJUSTMENT.exec(row.description || '')?.[1]);
      // without a posted base the document value below already holds the adjustment
      if (baseByInvoice.has(invoiceId)) linkBase(invoiceId, journal._id);
    });
  }
  // A fine recognized on payment raises the invoice through its own journal, tagged SALE_PAYMENT. An invoice
  // without a posted base keeps the document value below, which already holds the fine.
  if (kind === 'receivable')
    payments.forEach((payment) => {
      if (baseByInvoice.has(idOf(payment.sale))) linkBase(idOf(payment.sale), payment.lateFeeRecognitionJournal);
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
  const seenPayments = new Set();
  const seenReturns = new Set();
  const seenApplications = new Set();
  const once = (seen, event) => {
    const key = idOf(event.journalTransaction) || idOf(event._id);
    if (!key) return true;
    if (seen.has(key)) {
      warnings.push({
        code: 'DUPLICATE_SETTLEMENT_REFERENCE',
        journalId: idOf(event.journalTransaction),
        message: 'Referensi jurnal pelunasan berulang dihitung satu kali; periksa dokumen duplikat.',
      });
      return false;
    }
    seen.add(key);
    return true;
  };
  payments.forEach((payment) => {
    if (!once(seenPayments, payment)) return;
    markEvent(payment);
    // An unpaid PV (even a VOID draft) has no posting and must never settle a bill.
    if (kind === 'payable' && !payment.journalTransaction) return;
    if (!activeAt(payment, journalById, bounds.end, payment.paymentDate)) return;
    if (kind === 'receivable') {
      const amount = settlementAmount(payment, number(payment.amount) - number(payment.overpaymentAmount), payment.sale);
      add(paid, payment.sale, amount);
      contribute(payment.sale, -amount, payment.journalTransaction, 'Pembayaran faktur');
    } else {
      const items = (payment.items || []).filter((item) => item.bill && documentIds.has(idOf(item.bill)));
      const allocated = items.reduce((sum, item) => sum + number(item.amount), 0);
      const total = settlementAmount(payment, allocated, items[0]?.bill);
      if (Math.abs(total - allocated) > 1e-9)
        warnings.push({
          code: 'PAYMENT_ALLOCATION_MISMATCH',
          journalId: idOf(payment.journalTransaction),
          message: 'Alokasi pembayaran berbeda dari mutasi kontrol; nilai jurnal dibagi menurut proporsi alokasi faktur.',
        });
      items.forEach((item) => {
        const amount = allocated ? (total * number(item.amount)) / allocated : 0;
        add(paid, item.bill, amount);
        contribute(item.bill, -amount, payment.journalTransaction, 'Pembayaran faktur');
      });
    }
  });
  returns.forEach((ret) => {
    if (!once(seenReturns, ret)) return;
    markEvent(ret);
    markEvent({ journalTransaction: ret.refundJournal });
    if (ret.status === 'DRAFT' || (!ret.journalTransaction && !ret.postedAt)) return;
    if (activeAt(ret, journalById, bounds.end, ret.transactionDate)) {
      const invoiceId = kind === 'receivable' ? ret.sale : ret.bill;
      const amount = settlementAmount(
        ret,
        kind === 'receivable' ? ret.appliedToInvoice : ret.finalAmount ?? ret.appliedToBill,
        invoiceId
      );
      add(returned, invoiceId, amount);
      contribute(invoiceId, -amount, ret.journalTransaction, 'Retur faktur');
    }
    if (
      kind === 'payable' &&
      ret.refundJournal &&
      activeAt({ journalTransaction: ret.refundJournal }, journalById, bounds.end, ret.refundDate)
    ) {
      // AP return credit stays on the source invoice until refunded or moved to another bill.
      const amount = settlementAmount({ journalTransaction: ret.refundJournal }, ret.refundAmount, ret.bill, 1);
      add(returned, ret.bill, -amount);
      contribute(ret.bill, amount, ret.refundJournal, 'Refund retur');
    }
    if (kind === 'receivable')
      (ret.applications || []).forEach((application) => {
        markEvent(application);
        if (once(seenApplications, application) && activeAt(application, journalById, bounds.end, application.appliedAt)) {
          const amount = settlementAmount(application, application.amount, application.sale);
          add(credited, application.sale, amount);
          contribute(application.sale, -amount, application.journalTransaction, 'Alokasi kredit pelanggan');
        }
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
        if (once(seenApplications, application) && activeAt(application, journalById, bounds.end, application.appliedAt)) {
          const amount = settlementAmount(application, application.amount, doc._id);
          add(credited, doc._id, amount);
          contribute(doc._id, -amount, application.journalTransaction, 'Alokasi kredit vendor');
          if (application.source === 'RETURN') {
            const origin = returnById.get(idOf(application.sourceId));
            if (origin) {
              add(credited, origin.bill, -amount);
              contribute(origin.bill, amount, application.journalTransaction, 'Pemindahan kredit retur dari faktur sumber');
            }
          }
        }
      });
    });
  const eligibleIds = new Set();
  const invoices = documents.flatMap((doc) => {
    const key = idOf(doc);
    if (doc.status === 'DRAFT' || doc.kind === 'RETENTION_RELEASE' || !before(doc.transactionDate, bounds.end)) return [];
    const hasPosting = baseByInvoice.has(key);
    if (!hasPosting && !activeAt(doc, journalById, bounds.end, doc.transactionDate)) return [];
    eligibleIds.add(key);
    if (!hasPosting)
      warnings.push({
        code: 'MISSING_INVOICE_JOURNAL',
        invoiceId: key,
        message: 'Dokumen legacy tanpa jurnal terhubung; saldo memakai nilai dokumen dan perlu diperiksa.',
      });
    const originalAmount = hasPosting
      ? baseByInvoice.get(key)
      : number(doc.finalAmount) + (kind === 'receivable' ? number(doc.returnedAmount) : 0);
    if (!hasPosting) contribute(key, originalAmount, null, 'Faktur tanpa posting kontrol terhubung');
    // "Sudah Dibayar" of an imported invoice was received before go-live: it has no payment record and no journal
    const initialPaidAmount = number(doc.initialPaidAmount);
    contribute(key, -initialPaidAmount, null, 'Pembayaran sebelum impor faktur');
    const paidAmount = (paid.get(key) || 0) + initialPaidAmount;
    const returnedAmount = returned.get(key) || 0;
    const creditAppliedAmount = credited.get(key) || 0;
    // When the invoice itself has been reversed its settlements are reversed too. A zero base is not an open invoice.
    const balance = originalAmount - paidAmount - returnedAmount - creditAppliedAmount;
    if (balance < 0 && paidAmount + returnedAmount > originalAmount)
      warnings.push({
        code: 'SETTLEMENT_EXCEEDS_INVOICE',
        invoiceId: key,
        message:
          'Pembayaran dan retur melebihi nilai faktur. Nilai negatif dipertahankan; periksa jurnal pelunasan dan faktur sumber.',
      });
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
        referenceNumber: doc.customerRefNumber || doc.vendorInvoiceNumber || doc.referenceNumber || '',
        transactionDate: doc.transactionDate,
        dueDate: doc.dueDate || null,
        party,
        unit,
        daysPastDue,
        agingBucket: bucketOf(daysPastDue),
        metadata: {
          status: doc.status,
          emails: doc.emails || [],
          emailSentAt: doc.emailSentAt || null,
          saleOrderId: idOf(doc.saleOrder) || null,
          outstandingLateFee: Math.max(0, number(doc.lateFeeAmount) - number(doc.lateFeePaidAmount)),
        },
        originalAmount,
        paidAmount,
        returnedAmount,
        creditAppliedAmount,
        remainingAmount: balance,
      },
    ];
  });
  return {
    invoices,
    warnings,
    knownJournalIds,
    contributions: contributions.filter((row) => eligibleIds.has(row.invoiceId)),
  };
};

/** An invoice as a report row, with the amounts the document itself holds. */
const documentRow = (doc, contact) => {
  const party = {
    id: idOf(doc.customer),
    name: contact?.companyName || contact?.displayName || idOf(doc.customer),
    contactNumber: contact?.contactNumber || '',
  };
  return {
    id: idOf(doc),
    transactionNumber: doc.transactionNumber,
    documentType: 'sale',
    referenceNumber: doc.customerRefNumber || '',
    transactionDate: doc.transactionDate,
    dueDate: doc.dueDate || null,
    party,
    unit: (contact?.contactType || []).includes('Unit') ? party : null,
    originalAmount: number(doc.finalAmount) + number(doc.returnedAmount),
    paidAmount: number(doc.paidAmount) - number(doc.creditAppliedAmount),
    returnedAmount: number(doc.returnedAmount),
    creditAppliedAmount: number(doc.creditAppliedAmount),
    remainingAmount: number(doc.remainingAmount),
    metadata: {
      status: doc.status,
      emails: doc.emails || [],
      emailSentAt: doc.emailSentAt || null,
      saleOrderId: idOf(doc.saleOrder) || null,
      outstandingLateFee: Math.max(0, number(doc.lateFeeAmount) - number(doc.lateFeePaidAmount)),
    },
  };
};

/** Operational exception: future AR invoices remain visible in today's workbench, outside historical aging. */
const futureInvoiceRows = (documents, contacts, bounds) => {
  const contactById = new Map(contacts.map((contact) => [idOf(contact), contact]));
  return documents
    .filter(
      (doc) =>
        !['DRAFT', 'VOID'].includes(doc.status) &&
        !doc.deleted &&
        doc.transactionDate &&
        !before(doc.transactionDate, bounds.end) &&
        number(doc.remainingAmount) !== 0
    )
    .map((doc) => ({
      ...documentRow(doc, contactById.get(idOf(doc.customer))),
      daysPastDue: 0,
      agingBucket: null,
      excludedFromAging: true,
    }));
};

/** Apply report row filters before grouping, without rounding invoice values. */
const filterInvoices = (invoices, { search = '', partyId, bucket } = {}) => {
  const needle = search.trim().toLocaleLowerCase('id-ID');
  return invoices.filter(
    (row) =>
      (!partyId || row.party.id === partyId) &&
      (!bucket || row.agingBucket === bucket) &&
      (!needle ||
        [row.party.name, row.party.contactNumber, row.transactionNumber, row.referenceNumber].some((value) =>
          String(value || '')
            .toLocaleLowerCase('id-ID')
            .includes(needle)
        ))
  );
};

/** An invoice as the API states it: rounded amounts, without the internal metadata. */
const roundInvoice = ({ metadata, ...row }, precision) => ({
  ...row,
  status: metadata?.status,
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
const byDueDate = (a, b) =>
  new Date(a.dueDate) - new Date(b.dueDate) || a.transactionNumber.localeCompare(b.transactionNumber);

/** The group an invoice belongs to: its party, its unit, or the invoice itself. */
const groupOf = (invoice, groupBy) => {
  if (groupBy === 'invoice') return { id: invoice.id, name: invoice.transactionNumber, party: invoice.party };
  if (groupBy === 'unit')
    return { id: invoice.unit?.id || 'unassigned', name: invoice.unit?.name || 'Tanpa unit', party: invoice.unit };
  return { id: invoice.party.id, name: invoice.party.name, party: invoice.party };
};

/** Raw groups (largest total first) with the raw totals and counts of the same invoices; nothing is rounded here. */
const groupInvoices = (invoices, groupBy = 'party') => {
  const groups = new Map();
  const totals = { ...emptyBuckets(), total: 0 };
  const counts = emptyBuckets();
  let overdue = 0;
  let overdueCount = 0;
  invoices.forEach((invoice) => {
    const { id, name, party } = groupOf(invoice, groupBy);
    const row = groups.get(id) || { id, name, party, invoiceCount: 0, ...emptyBuckets(), total: 0, invoices: [] };
    row[invoice.agingBucket] += invoice.remainingAmount;
    row.total += invoice.remainingAmount;
    row.invoiceCount += 1;
    row.invoices.push(invoice);
    groups.set(id, row);
    totals[invoice.agingBucket] += invoice.remainingAmount;
    totals.total += invoice.remainingAmount;
    counts[invoice.agingBucket] += 1;
    if (invoice.daysPastDue > 0) {
      overdue += invoice.remainingAmount;
      overdueCount += 1;
    }
  });
  return {
    groups: [...groups.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
    totals,
    counts,
    overdue: { amount: overdue, count: overdueCount },
  };
};

const roundGroup = (row, precision) => ({
  ...row,
  ...roundAll(
    Object.fromEntries([...AGING_BUCKETS.map(({ key }) => key), 'total'].map((key) => [key, row[key]])),
    precision
  ),
});
const percentagesOf = (totals, precision) =>
  Object.fromEntries(
    Object.entries(totals).map(([key, value]) => [
      key,
      totals.total === 0 ? 0 : roundMoney((value / totals.total) * 100, precision),
    ])
  );
const summaryOf = (invoices, { totals, counts, overdue }, precision) => ({
  total: roundMoney(totals.total, precision),
  invoiceCount: invoices.length,
  partyCount: new Set(invoices.map((row) => row.party.id)).size,
  overdue: { amount: roundMoney(overdue.amount, precision), count: overdue.count },
  over90: {
    amount: roundMoney(totals.over90, precision),
    count: counts.over90,
    percent: percentagesOf(totals, precision).over90,
  },
});

/** Build cards, grouped matrix and drill-down from the same raw invoice rows. */
const buildMatrix = (invoices, { groupBy = 'party', search = '', partyId, precision }) => {
  const filtered = filterInvoices(invoices, { search, partyId });
  const grouped = groupInvoices(filtered, groupBy);
  return {
    rows: grouped.groups.map((row) => ({
      ...roundGroup(row, precision),
      invoices: row.invoices.sort(byDueDate).map((invoice) => roundInvoice(invoice, precision)),
    })),
    invoices: filtered.map((invoice) => roundInvoice(invoice, precision)),
    totals: roundAll(grouped.totals, precision),
    percentages: percentagesOf(grouped.totals, precision),
    summary: summaryOf(filtered, grouped, precision),
  };
};

module.exports = {
  idOf,
  number,
  before,
  reportBounds,
  activeAt,
  reconstructInvoices,
  documentRow,
  futureInvoiceRows,
  filterInvoices,
  roundInvoice,
  byDueDate,
  groupOf,
  groupInvoices,
  roundGroup,
  percentagesOf,
  summaryOf,
  buildMatrix,
};
