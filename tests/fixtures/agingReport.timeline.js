/** Dated accounting events for synthetic month-end regression, independent from any database. */
const timeline = (kind) => {
  const isAr = kind === 'receivable';
  const document = (id, date, amount) => ({
    _id: id,
    transactionNumber: id,
    customer: 'c',
    vendor: 'c',
    status: 'PAID',
    transactionDate: date,
    dueDate: date,
    finalAmount: amount,
    remainingAmount: 0,
    journalTransaction: `j-${id}`,
    items: [{ journalTransaction: `j-${id}` }],
    creditApplications: id === 'one' && !isAr ? [{ amount: 50, appliedAt: '2026-07-01', journalTransaction: 'credit' }] : [],
  });
  const journals = [
    ['j-one', '2026-01-01'],
    ['payment', '2026-03-01'],
    ['return', '2026-05-01'],
    ['credit', '2026-07-01'],
    ['j-two', '2026-10-01'],
  ].map(([id, date]) => ({ _id: id, transactionDate: date }));
  const postings = [
    ['j-one', 1000],
    ['payment', -200],
    ['return', -100],
    ['credit', -50],
    ['j-two', 500],
  ].map(([journalId, amount]) => ({
    journalId,
    account: 'control',
    debit: isAr ? Math.max(0, amount) : Math.max(0, -amount),
    credit: isAr ? Math.max(0, -amount) : Math.max(0, amount),
    transactionDate: journals.find((journal) => journal._id === journalId).transactionDate,
  }));
  return {
    kind,
    documents: [document('one', '2026-01-01', 1000), document('two', '2026-10-01', 500)],
    payments: [
      {
        sale: 'one',
        amount: 200,
        paymentDate: '2026-03-01',
        journalTransaction: 'payment',
        items: [{ bill: 'one', amount: 200 }],
      },
    ],
    returns: [
      {
        sale: 'one',
        bill: 'one',
        status: 'POSTED',
        postedAt: '2026-05-01',
        transactionDate: '2026-05-01',
        journalTransaction: 'return',
        appliedToInvoice: 100,
        appliedToBill: 100,
        applications: isAr ? [{ sale: 'one', amount: 50, appliedAt: '2026-07-01', journalTransaction: 'credit' }] : [],
      },
    ],
    journals,
    postings,
    accountIds: new Set(['control']),
    contacts: [{ _id: 'c', displayName: 'Contoh sintetis' }],
  };
};
module.exports = { timeline };
