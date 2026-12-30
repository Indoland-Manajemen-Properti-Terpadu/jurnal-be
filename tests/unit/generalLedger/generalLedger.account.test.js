const { getAccountLedgerPage } = require('../../../src/modules/generalLedger/generalLedger.account');

const site = 'site-1';
const accountId = 'revenue';
const account = { category: { isDebit: false }, isContra: false };
const day = (value) => new Date(`${value}T12:00:00`);
const detail = (id, date, debit, credit, extra = {}) => ({
  _id: id,
  account: accountId,
  site,
  deleted: false,
  transactionDate: day(date),
  createdAt: day(date),
  description: `Line ${id}`,
  debit,
  credit,
  balance: 999999, // stale stored snapshot must never become the response balance
  ...extra,
});
const journal = (id, date, ids, extra = {}) => ({
  id,
  site,
  deleted: false,
  transactionDate: day(date),
  transactionDetail: ids,
  status: 'ACTIVE',
  referenceNumber: `REF-${id}`,
  ...extra,
});
const inSets = new WeakMap();
const matches = (row, filter) =>
  Object.entries(filter).every(([key, value]) => {
    if (value && value.$in) {
      if (!inSets.has(value.$in)) inSets.set(value.$in, new Set(value.$in.map(String)));
      return [].concat(row[key]).some((id) => inSets.get(value.$in).has(String(id)));
    }
    if (value && value.$gte) return row[key] >= value.$gte && row[key] <= value.$lte;
    return row[key] === value;
  });

// A projected lean query returns only the requested fields, while awaiting the full query materializes documents.
// This makes accidental all-history hydration observable without loading mongoose or connecting to a database.
const fixture = (details, journals) => {
  let hydrated = 0;
  let serialized = 0;
  const fullReads = [];
  const leanReads = [];
  const JournalTransactionDetail = {
    find: jest.fn((filter, projection, options) => {
      const rows = details.filter((row) => matches(row, filter));
      const query = {
        lean: async () => {
          leanReads.push({ filter, projection, options });
          return rows.map((row) =>
            Object.fromEntries(['_id', ...Object.keys(projection)].map((field) => [field, row[field]]))
          );
        },
        then: (resolve) => {
          fullReads.push({ filter, projection, options });
          hydrated += rows.length;
          resolve(
            rows.map(({ _id, ...row }) => ({
              toJSON: () => {
                serialized++;
                return { id: _id, ...row };
              },
            }))
          );
        },
      };
      return query;
    }),
  };
  const JournalTransaction = {
    paginate: jest.fn(async (filter, options) => {
      const limit = Number(options.limit) > 0 ? Number(options.limit) : 10;
      const page = Number(options.page) > 0 ? Number(options.page) : 1;
      const selected = journals.filter((row) => matches(row, filter));
      options.sortBy
        .split(',')
        .reverse()
        .forEach((sort) => {
          const [field, order] = sort.split(':');
          const valueOf = (row) => (field === '_id' ? row.id : row[field]);
          selected.sort((a, b) => {
            const left = valueOf(a);
            const right = valueOf(b);
            const comparison = left < right ? -1 : Number(left > right);
            return order === 'desc' ? -comparison : comparison;
          });
        });
      return {
        results: selected.slice((page - 1) * limit, page * limit).map((row) => ({ toJSON: () => row })),
        page,
        limit,
        totalPages: Math.ceil(selected.length / limit),
        totalResults: selected.length,
      };
    }),
  };
  return {
    JournalTransaction,
    JournalTransactionDetail,
    leanReads,
    fullReads,
    counts: () => ({ hydrated, serialized }),
    load: (options = {}, overrides = {}) =>
      getAccountLedgerPage({
        JournalTransaction,
        JournalTransactionDetail,
        account,
        filter: { site, transactionDetail: { account: accountId } },
        options,
        precision: 3,
        ...overrides,
      }),
  };
};

test('PRO-80: 20,000 postings require one minimal lean scan and only 10 full documents for a page', async () => {
  const count = 20000;
  const details = Array.from({ length: count }, (_, i) =>
    detail(`d${i}`, '2026-12-28', 0, 0.125, { createdAt: new Date(day('2026-12-28').getTime() + i) })
  );
  const journals = details.map((row, i) => journal(`j${i}`, '2026-12-28', [row._id], { transactionNumber: i }));
  const model = fixture(details, journals);
  const result = await model.load({ sortBy: 'transactionNumber:desc', page: 3, limit: 10 });

  expect(result).toMatchObject({ page: 3, limit: 10, totalPages: 2000, totalResults: count, precision: 3 });
  expect(result.results).toHaveLength(10);
  expect(result.results[0]).toMatchObject({ id: 'j19979', credit: 0.125, balance: 2497.5 });
  expect(result.results[9]).toMatchObject({ id: 'j19970', balance: 2496.375 });
  expect(model.counts()).toEqual({ hydrated: 10, serialized: 10 });
  expect(model.leanReads).toEqual([
    {
      filter: { site, account: accountId, deleted: false },
      projection: { debit: 1, credit: 1, transactionDate: 1, createdAt: 1 },
      options: { autopopulate: false },
    },
  ]);
  expect(model.fullReads).toHaveLength(1);
  expect(model.fullReads[0].filter._id.$in).toHaveLength(10);
  // The journal count/page match still covers every posting, without a hidden history cap.
  expect(model.JournalTransaction.paginate.mock.calls[0][0].transactionDetail.$in).toHaveLength(count);
});

test('pages and day filters retain all earlier balances, same-account lines, ordinary voids and reversals', async () => {
  const details = [
    detail('future', '2027-01-01', 0, 900),
    detail('reversal', '2026-12-28', 2.125, 0, { createdAt: day('2026-12-29') }),
    detail('sale', '2026-12-28', 0, 2.125),
    detail('same-cr', '2026-12-27', 0, 1),
    detail('same-dr', '2026-12-27', 1, 0),
    detail('opening', '2026-01-01', 0, 10.125, { transactionType: 'OPENING_BALANCE' }),
    detail('ignored-deleted', '2026-01-01', 0, 100, { deleted: true }),
    detail('ignored-site', '2026-01-01', 0, 100, { site: 'site-2' }),
    detail('ignored-account', '2026-01-01', 0, 100, { account: 'other' }),
  ];
  const journals = [
    journal('future', '2027-01-01', ['future']),
    journal('reversal', '2026-12-28', ['reversal'], { status: 'REVERSAL', notes: 'Historical reversal note' }),
    journal('sale', '2026-12-28', ['sale'], { status: 'VOID' }),
    journal('same', '2026-12-27', ['same-dr', 'same-cr', 'ignored-account']),
    journal('opening', '2026-01-01', ['opening'], { transactionType: 'OPENING_BALANCE' }),
  ];
  const model = fixture(details, journals);
  const first = await model.load({ limit: 2 });
  const second = await model.load({ limit: 2, page: 2 });
  const dated = await model.load({ transactionDate: '2026-12-28', limit: 1, page: 2 });

  expect(first.results.map((row) => row.balance)).toEqual([910.125, 12.25]);
  expect(second.results.map((row) => row.balance)).toEqual([10.125, 10.125]);
  expect(second.results[0]).toMatchObject({ status: 'REVERSAL', notes: 'Historical reversal note' });
  expect(second.results[1]).toMatchObject({ debit: 1, credit: 1 });
  expect(second.results[1].transactionDetail.map((row) => row.id)).toEqual(['same-dr', 'same-cr']);
  expect(dated.totalResults).toBe(2);
  expect(dated.results[0]).toMatchObject({ id: 'reversal', debit: 2.125, credit: 0, balance: 10.125 });
  expect(dated.results[0].transactionDetail[0].balance).toBe(10.125);
  const datedQuery = model.JournalTransaction.paginate.mock.calls[2][0];
  expect(datedQuery.transactionDetail.$in).toEqual(['reversal', 'sale']);
  expect(datedQuery.transactionDate.$gte.getHours()).toBe(0);
  expect(datedQuery.transactionDate.$lte.getHours()).toBe(23);
});

test.each([
  [{ category: { isDebit: true } }, -1.2],
  [{ category: { isDebit: false } }, 1.2],
  [{ category: { isDebit: true }, isContra: true }, 1.2],
  [{ category: { isDebit: false }, isContra: true }, -1.2],
])('normal/contra direction and raw totals precede rounding at precision 1: %p', async (accountOverride, balance) => {
  const model = fixture(
    [detail('a', '2026-12-28', 0, 0.44), detail('b', '2026-12-28', 0, 0.44), detail('c', '2026-12-28', 0.1, 0.44)],
    [journal('j', '2026-12-28', ['a', 'b', 'c'])]
  );
  const result = await model.load({}, { account: accountOverride, precision: 1 });
  expect(result.precision).toBe(1);
  expect(result.results[0]).toMatchObject({ debit: 0.1, credit: 1.3, balance });
  expect(result.results[0].transactionDetail.map((row) => row.credit)).toEqual([0.4, 0.4, 0.4]);
});

test('opening replacements and their audit rows net out exactly as before; only the current opening remains', async () => {
  const details = [
    detail('old', '2026-01-01', 0, 85),
    detail('reverse', '2026-01-01', 85, 0),
    detail('new', '2026-02-01', 0, 75),
  ];
  const journals = [
    journal('old', '2026-01-01', ['old'], { transactionType: 'OPENING_BALANCE', status: 'VOID' }),
    journal('reverse', '2026-01-01', ['reverse'], { transactionType: 'OPENING_BALANCE', status: 'REVERSAL' }),
    journal('new', '2026-02-01', ['new'], { transactionType: 'OPENING_BALANCE' }),
  ];
  const result = await fixture(details, journals).load();
  expect(result.totalResults).toBe(3); // account history remains an audit trail; report exclusion is tested separately
  expect(result.results.find((row) => row.id === 'new').balance).toBe(75);
});

test('empty accounts and pages past the end do not hydrate any details', async () => {
  const empty = fixture([], []);
  expect((await empty.load()).results).toEqual([]);
  expect(empty.fullReads).toHaveLength(0);
  const model = fixture([detail('a', '2026-12-28', 0, 1)], [journal('j', '2026-12-28', ['a'])]);
  const result = await model.load({ page: 9 });
  expect(result).toMatchObject({ results: [], totalResults: 1, totalPages: 1, page: 9 });
  expect(model.counts().hydrated).toBe(0);
});
