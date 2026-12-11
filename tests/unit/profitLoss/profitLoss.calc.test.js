const {
  buildProfitLoss,
  buildRows,
  paginateRows,
  resolvePeriod,
  sectionOf,
} = require('../../../src/modules/profitLoss/profitLoss.calc');

const cat = (categoryID, isDebit) => ({ categoryID, isDebit });
const acc = (id, accountNumber, category, extra = {}) => ({ _id: id, accountNumber, name: id, category, ...extra });

describe('profitLoss.calc', () => {
  test('sectionOf splits tax from other expense by account number', () => {
    expect(sectionOf(acc('a', '8-10002', cat('BLN', true)))).toBe('otherExpense');
    expect(sectionOf(acc('b', '8-20002', cat('BLN', true)))).toBe('tax');
    expect(sectionOf(acc('c', '1-10000', cat('KB', true)))).toBeNull();
  });

  test('builds subtotals and profit lines, skips heads without postings, counts contra accounts', () => {
    const head = acc('head', '4-10000', cat('PDP', false), { subAccount: ['rev1'] });
    const accounts = [
      head,
      acc('rev1', '4-10001', cat('PDP', false)),
      acc('disc', '4-30000', cat('PDP', false), { isContra: true }),
      acc('cogs', '5-10001', cat('HPP', true)),
      acc('opex', '6-10001', cat('BOP', true)),
      acc('oi', '7-10001', cat('PLN', false)),
      acc('oe', '8-10002', cat('BLN', true)),
      acc('tax', '8-20002', cat('BLN', true)),
    ];
    const totalsById = new Map([
      ['rev1', { debit: 0, credit: 1000 }],
      ['disc', { debit: 100, credit: 0 }], // discount posted as debit reduces revenue
      ['cogs', { debit: 200, credit: 0 }],
      ['opex', { debit: 150, credit: 0 }],
      ['oi', { debit: 0, credit: 50 }],
      ['oe', { debit: 20, credit: 0 }],
      ['tax', { debit: 30, credit: 0 }],
    ]);
    const headOf = new Map([['rev1', head]]);

    const { sections, summary } = buildProfitLoss({ accounts, totalsById, headOf });

    const revenue = sections.find((s) => s.key === 'revenue');
    expect(revenue.accounts.map((a) => a.account.id)).toEqual(['rev1', 'disc']);
    expect(revenue.accounts[0].headAccount.accountNumber).toBe('4-10000');
    expect(revenue.total).toBe(900); // 1000 - 100 discount
    expect(summary).toEqual({
      grossRevenue: 1000,
      totalContra: 100,
      netRevenue: 900,
      totalRevenue: 900,
      totalDirectCost: 200,
      grossProfit: 700,
      totalOpex: 150,
      profitAfterOpex: 550,
      totalOtherIncome: 50,
      totalOtherExpense: 20,
      profitNett: 580,
      totalTaxes: 30,
      profitAfterTax: 550,
    });
  });

  test('resolvePeriod presets', () => {
    const now = new Date(2026, 10, 10); // 10 Nov 2026
    const fmt = (p) => {
      const r = resolvePeriod(p, { now });
      return [
        `${r.startDate.getMonth() + 1}/${r.startDate.getDate()}`,
        `${r.endDate.getMonth() + 1}/${r.endDate.getDate()}`,
      ];
    };
    expect(fmt('this_month')).toEqual(['11/1', '11/30']);
    expect(fmt('last_month')).toEqual(['10/1', '10/31']);
    expect(fmt('this_quarter')).toEqual(['10/1', '12/31']);
    expect(fmt('this_year')).toEqual(['1/1', '12/31']);
    const custom = resolvePeriod('custom', { startDate: '2026-02-03', endDate: '2026-02-05' });
    expect(custom.startDate.getDate()).toBe(3);
    expect(custom.endDate.getDate()).toBe(5);
  });

  test('buildRows groups sub accounts under head with SUB TOTAL, then totals and profit rows', () => {
    const head = acc('head', '4-10000', cat('PDP', false), { subAccount: ['r1', 'r2'] });
    const accounts = [
      head,
      acc('r1', '4-10001', cat('PDP', false)),
      acc('r2', '4-10002', cat('PDP', false)),
      acc('solo', '4-30000', cat('PDP', false)),
    ];
    const totalsById = new Map([
      ['r1', { debit: 0, credit: 10 }],
      ['r2', { debit: 0, credit: 5 }],
      ['solo', { debit: 0, credit: 1 }],
    ]);
    const report = buildProfitLoss({
      accounts,
      totalsById,
      headOf: new Map([
        ['r1', head],
        ['r2', head],
      ]),
    });
    const rows = buildRows(report).filter((r) =>
      ['4-10000', '4-10001', '4-10002', '4-30000', 'SUB TOTAL', 'TOTAL PENDAPATAN'].some(
        (k) => (r.account && r.account.accountNumber) === k || r.label === k
      )
    );
    expect(rows.map((r) => [r.type, (r.account && r.account.accountNumber) || r.label, r.amount])).toEqual([
      ['head', '4-10000', null],
      ['account', '4-10001', 10],
      ['account', '4-10002', 5],
      ['subtotal', 'SUB TOTAL', 15],
      ['account', '4-30000', 1],
      ['total', 'TOTAL PENDAPATAN', 16],
    ]);
    const all = buildRows(report);
    expect(all.find((r) => r.label === 'PROFIT/LOSS AFTER TAX').amount).toBe(16);
  });

  test('paginateRows pages rows, no limit = everything', () => {
    const rows = [1, 2, 3, 4, 5];
    expect(paginateRows(rows, 2, 2)).toEqual({
      items: [3, 4],
      pagination: { page: 2, limit: 2, totalRows: 5, totalPages: 3 },
    });
    expect(paginateRows(rows).items).toHaveLength(5);
  });

  test('rows split amounts into debit and credit columns by section side', () => {
    const accounts = [
      acc('rev', '4-10001', cat('PDP', false)),
      acc('disc', '4-30000', cat('PDP', false)),
      acc('cogs', '5-10001', cat('HPP', true)),
    ];
    const totalsById = new Map([
      ['rev', { debit: 0, credit: 1000 }],
      ['disc', { debit: 100, credit: 0 }],
      ['cogs', { debit: 200, credit: 0 }],
    ]);
    const rows = buildRows(buildProfitLoss({ accounts, totalsById, headOf: new Map() }));
    const by = (n) => rows.find((r) => (r.account && r.account.accountNumber) === n || r.label === n);
    expect(by('4-10001')).toMatchObject({ debit: 0, credit: 1000 });
    expect(by('4-30000')).toMatchObject({ debit: 100, credit: 0 }); // discount reduces revenue: opposite column
    expect(by('5-10001')).toMatchObject({ debit: 200, credit: 0 });
    expect(by('TOTAL PENDAPATAN')).toMatchObject({ debit: 0, credit: 900 });
    expect(by('PROFIT/ LOSS GROSS')).toMatchObject({ debit: 0, credit: 700 });
    expect(rows.find((r) => r.type === 'head')).toBeUndefined();
  });

  test('summary splits revenue in gross, contra and net; a contra account is flagged by isContra', () => {
    const accounts = [
      acc('rev', '4-10001', cat('PDP', false)),
      acc('disc', '4-30000', cat('PDP', false), { isContra: true }),
      acc('ret', '4-30001', cat('PDP', false), { isContra: true }),
    ];
    const totalsById = new Map([
      ['rev', { debit: 0, credit: 1000 }],
      ['disc', { debit: 100, credit: 0 }],
      ['ret', { debit: 50, credit: 0 }],
    ]);
    const { summary, sections } = buildProfitLoss({ accounts, totalsById, headOf: new Map() });
    expect(summary).toMatchObject({ grossRevenue: 1000, totalContra: 150, netRevenue: 850, totalRevenue: 850 });
    expect(sections.find((x) => x.key === 'revenue').accounts.map((i) => i.balance)).toEqual([1000, -100, -50]);
  });

  test('tax accounts are listed without the head of the other expenses', () => {
    const head = acc('head', '8-10000', cat('BLN', true), { subAccount: ['other', 'tax'] });
    const accounts = [head, acc('other', '8-10002', cat('BLN', true)), acc('tax', '8-20002', cat('BLN', true))];
    const totalsById = new Map([
      ['other', { debit: 20, credit: 0 }],
      ['tax', { debit: 30, credit: 0 }],
    ]);
    const rows = buildRows(
      buildProfitLoss({
        accounts,
        totalsById,
        headOf: new Map([
          ['other', head],
          ['tax', head],
        ]),
      })
    );
    const taxStart = rows.findIndex((r) => r.type === 'title');
    const taxRows = rows.slice(taxStart);
    expect(taxRows.map((r) => r.type)).toEqual(['title', 'account', 'total', 'profit', 'blank']);
    expect(taxRows[1].parentId).toBeNull();
    // the other expenses keep their head
    const otherRows = rows.slice(0, taxStart);
    expect(otherRows.some((r) => r.type === 'head' && r.account.accountNumber === '8-10000')).toBe(true);
  });

  test('rows carry key, groupId and parentId markers', () => {
    const head = acc('head', '4-10000', cat('PDP', false), { subAccount: ['r1'] });
    const accounts = [head, acc('r1', '4-10001', cat('PDP', false)), acc('solo', '4-30000', cat('PDP', false))];
    const totalsById = new Map([
      ['r1', { debit: 0, credit: 10 }],
      ['solo', { debit: 0, credit: 1 }],
    ]);
    const rows = buildRows(buildProfitLoss({ accounts, totalsById, headOf: new Map([['r1', head]]) }));
    const of = (type) => rows.filter((r) => r.type === type);
    expect(of('head')[0].groupId).toBe('head');
    expect(of('subtotal')[0].groupId).toBe('head');
    expect(of('account').map((r) => r.parentId)).toEqual(['head', null]);
    expect(of('total').map((r) => r.key)).toEqual(['revenue', 'directCost', 'opex', 'otherIncome', 'otherExpense', 'tax']);
    expect(of('profit').map((r) => r.key)).toEqual(['grossProfit', 'profitAfterOpex', 'profitNett', 'profitAfterTax']);
  });

  test('lang gives one language for every text; without lang the texts of the sheet stay', () => {
    const report = buildProfitLoss({
      accounts: [acc('rev', '4-10001', cat('PDP', false))],
      totalsById: new Map(),
      headOf: new Map(),
    });
    const labels = (lang) =>
      buildRows({ ...report, lang })
        .filter((r) => r.key)
        .map((r) => r.label);
    expect(labels()).toEqual(expect.arrayContaining(['TOTAL PENDAPATAN', 'TOTAL OTHER INCOME', 'PROFIT/ LOSS GROSS']));
    expect(labels('id')).toEqual([
      'TOTAL PENDAPATAN',
      'TOTAL BEBAN LANGSUNG',
      'LABA/RUGI KOTOR',
      'TOTAL BEBAN OPERASIONAL',
      'LABA/RUGI SETELAH BEBAN OPERASIONAL',
      'TOTAL PENDAPATAN LAIN-LAIN',
      'TOTAL BEBAN LAIN-LAIN',
      'LABA/RUGI BERSIH',
      'PAJAK',
      'TOTAL PAJAK',
      'LABA/RUGI SETELAH PAJAK',
    ]);
    expect(labels('en')).toContain('NET PROFIT/LOSS');
    expect(labels('en').every((l) => !/PENDAPATAN|BEBAN|LABA/.test(l))).toBe(true);
  });
});

describe('nested head accounts', () => {
  // 6-00000 > 6-10000 > (6-11000 > 6-11001, 6-11002), 6-10001
  const top = acc('top', '6-00000', cat('BOP', true), { subAccount: ['mid'] });
  const mid = acc('mid', '6-10000', cat('BOP', true), { subAccount: ['low', 'm1'] });
  const low = acc('low', '6-11000', cat('BOP', true), { subAccount: ['l1', 'l2'] });
  const accounts = [
    top,
    mid,
    low,
    acc('l1', '6-11001', cat('BOP', true)),
    acc('l2', '6-11002', cat('BOP', true)),
    acc('m1', '6-10001', cat('BOP', true)),
  ];
  const paths = { l1: [top, mid, low], l2: [top, mid, low], m1: [top, mid], low: [top, mid], mid: [top] };
  const headPathOf = (id) => paths[id] || [];
  const totalsById = new Map([
    ['l1', { debit: 10.4, credit: 0 }],
    ['l2', { debit: 20.4, credit: 0 }],
    ['m1', { debit: 5.4, credit: 0 }],
  ]);

  test('items carry the whole head path and the direct head', () => {
    const { sections } = buildProfitLoss({ accounts, totalsById, headPathOf });
    const opex = sections.find((s) => s.key === 'opex');
    const l1 = opex.accounts.find((a) => a.account.id === 'l1');
    expect(l1.headPath.map((h) => h.accountNumber)).toEqual(['6-00000', '6-10000', '6-11000']);
    expect(l1.headAccount.accountNumber).toBe('6-11000');
    expect(opex.total).toBeCloseTo(36.2);
  });

  test('rows nest heads with a subtotal per level (precision 0)', () => {
    const rows = buildRows({ ...buildProfitLoss({ accounts, totalsById, headPathOf }), precision: 0 });
    const start = rows.findIndex((r) => r.type === 'head' && r.groupId === 'top');
    const block = rows.slice(start, start + 10);
    expect(block.map((r) => [r.type, r.groupId || r.key || (r.account && r.account.id), r.depth])).toEqual([
      ['head', 'top', 0],
      ['head', 'mid', 1],
      ['account', 'm1', 2],
      ['head', 'low', 2],
      ['account', 'l1', 3],
      ['account', 'l2', 3],
      ['subtotal', 'low', 2],
      ['subtotal', 'mid', 1],
      ['subtotal', 'top', 0],
      ['total', 'opex', 0],
    ]);
    expect(block[3].parentId).toBe('mid');
    expect(block[4].parentId).toBe('low');
    // subtotals add up raw balances: 10.4 + 20.4 = 30.8 → 31, the whole tree 36.2 → 36
    expect(block[6].amount).toBe(31);
    expect(block[8].amount).toBe(36);
  });
});
