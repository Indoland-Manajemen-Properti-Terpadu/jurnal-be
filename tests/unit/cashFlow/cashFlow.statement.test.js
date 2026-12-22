jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));
const XLSX = require('xlsx');
const { buildJournalCashFlow, buildMonthlyCashFlow } = require('../../../src/modules/cashFlow/cashFlow.statement');
const { defaultMapping } = require('../../../src/modules/cashFlow/cashFlow.mapping');
const { purchasePurposes, salePurposes } = require('../../../src/modules/cashFlow/cashFlow.sources');
const exporter = require('../../../src/modules/cashFlow/cashFlow.export');
const validations = require('../../../src/modules/cashFlow/cashFlow.validations');

const acc = (_id, categoryID, accountNumber = _id) => ({ _id, name: _id, accountNumber, category: { categoryID } });
const accounts = [
  acc('bank', 'KB'),
  acc('bank2', 'KB'),
  acc('midtrans', 'KB', '1-10005'),
  acc('transit', 'KB', '1-10099'),
  acc('ar', 'AR'),
  acc('inventory', 'PSD'),
  acc('prepaid', 'ALL'),
  acc('ap', 'AP'),
  acc('taxPayable', 'KLL', '2-50001'),
  acc('asset', 'AT'),
  acc('otherAsset', 'ALN'),
  acc('accDep', 'DA'),
  acc('loan', 'KJP'),
  acc('capital', 'EKU'),
  acc('revenue', 'PDP'),
  acc('ipl', 'PDP', '4-10001'),
  acc('water', 'PDP', '4-10003'),
  acc('expense', 'BOP'),
  acc('depreciation', 'BOP', '6-50000'),
  acc('amortization', 'BOP', '6-50006'),
  acc('gainLoss', 'BLN', '8-10005'),
  acc('fee', 'BLN', '8-10002'),
  acc('interest', 'BLN', '8-10001'),
  acc('incomeTax', 'BLN', '8-20002'),
  acc('fx', 'PLN'),
];
const posting = (account, debit = 0, credit = 0) => ({ account, debit, credit });
const journal = (_id, transactionDetail, extra = {}) => ({
  _id,
  transactionNumber: _id,
  status: 'ACTIVE',
  transactionDate: '2026-11-12',
  transactionDetail,
  ...extra,
});
const openingById = new Map([['bank', { debit: 100, credit: 0 }]]);
const report = (journals, options = {}) =>
  buildJournalCashFlow({ accounts, journals, openingById, detail: 'detailed', ...options });
const line = (result, section, key) => result[section].lines.find((row) => row.key === key);
const bothMethods = (journals, expected, options = {}) => {
  const direct = report(journals, options);
  const indirect = report(journals, { ...options, method: 'indirect' });
  [direct, indirect].forEach((value) => {
    expect(value.operating.total).toBe(expected[0]);
    expect(value.investing.total).toBe(expected[1]);
    expect(value.financing.total).toBe(expected[2]);
    expect(value.difference).toBe(0);
    expect(value.closing).toBe(value.ledgerClosing);
  });
  return { direct, indirect };
};

describe('journal-based cash flow', () => {
  test('mixed journal preserves 5 million receipts and 3 million payments, net 2 million', () => {
    const j = journal('mixed', [
      posting('bank', 5000000),
      posting('revenue', 0, 5000000),
      posting('expense', 3000000),
      posting('bank', 0, 3000000),
    ]);
    const { direct } = bothMethods([j], [2000000, 0, 0]);
    expect(line(direct, 'operating', 'customerReceipts').amount).toBe(5000000);
    expect(line(direct, 'operating', 'operatingPayments').amount).toBe(-3000000);
  });

  test('unpaid supplier invoice is not cash; subsequent supplier payment is counted exactly once', () => {
    bothMethods(
      [
        journal('invoice', [posting('expense', 80), posting('ap', 0, 80)]),
        journal('payment', [posting('ap', 40), posting('bank', 0, 40)], { sourceType: 'PURCHASE_PAYMENT', sourceId: 'pv' }),
      ],
      [-40, 0, 0]
    );
  });

  test('credit asset acquisition and partial payment are investing only for the paid part', () => {
    const payment = journal('payment', [posting('ap', 40), posting('bank', 0, 40)], {
      purposes: [{ counterpart: 'ap', account: 'asset', amount: 40, document: { type: 'PurchaseBill', id: 'bill' } }],
      documents: [{ type: 'PurchasePayment', id: 'pv', transactionNumber: 'PV-1' }],
      party: 'Vendor',
    });
    const { direct } = bothMethods(
      [journal('acquisition', [posting('asset', 100), posting('ap', 0, 100)]), payment],
      [0, -40, 0]
    );
    expect(line(direct, 'investing', 'fixedAssetPayments').transactions[0]).toMatchObject({
      journalId: 'payment',
      amount: -40,
      party: 'Vendor',
      document: { id: 'bill' },
      documents: [{ id: 'pv', transactionNumber: 'PV-1' }],
    });
  });

  test('mixed asset/operating invoice allocates only the cash actually paid', () => {
    bothMethods(
      [
        journal('pv', [posting('ap', 50), posting('bank', 0, 50)], {
          purposes: [
            { counterpart: 'ap', account: 'asset', amount: 80 },
            { counterpart: 'ap', account: 'expense', amount: 20 },
          ],
        }),
      ],
      [-10, -40, 0]
    );
  });

  test('loan principal and interest have distinct activity classifications', () => {
    bothMethods(
      [
        journal('loan', [posting('bank', 100), posting('loan', 0, 100)]),
        journal('instalment', [posting('loan', 20), posting('interest', 2), posting('bank', 0, 22)]),
        journal('equity', [posting('bank', 50), posting('capital', 0, 50)]),
        journal('distribution', [posting('capital', 10), posting('bank', 0, 10)]),
      ],
      [-2, 0, 120]
    );
  });

  test('internal transfers, including two Ayat Silang legs and a transfer fee, do not inflate receipts', () => {
    const { direct } = bothMethods(
      [
        journal('send', [posting('transit', 50), posting('bank', 0, 50)]),
        journal('receive', [posting('bank2', 50), posting('transit', 0, 50)]),
        journal('bank-transfer', [posting('bank2', 10), posting('fee', 1), posting('bank', 0, 11)]),
      ],
      [-1, 0, 0]
    );
    expect(line(direct, 'operating', 'otherReceipts').amount).toBe(0);
    expect(line(direct, 'operating', 'bankFees').amount).toBe(-1);
  });

  test('pending cash transit is reconciled separately without treating a transfer as a payment', () => {
    const { direct } = bothMethods([journal('send', [posting('transit', 50), posting('bank', 0, 50)])], [0, 0, 0]);
    expect(direct.closing).toBe(50);
    expect(direct.transitChange).toBe(-50);
    expect(direct.summary).toMatchObject({ cashIn: 0, cashOut: 0, cashJournalCount: 0 });
    expect(direct.reconciliation).toMatchObject({
      bankBalance: 100,
      transitAdjustment: -50,
      ledgerClosing: 50,
      matched: true,
    });
  });

  test('Midtrans recognition waits for bank settlement and gross receipts reconcile with withheld fees', () => {
    bothMethods([journal('tenant-paid', [posting('midtrans', 100), posting('ar', 0, 100)])], [0, 0, 0]);
    const { direct } = bothMethods(
      [
        journal('tenant-paid', [posting('midtrans', 100), posting('ar', 0, 100)]),
        journal('settled', [posting('bank', 97), posting('fee', 3), posting('midtrans', 0, 100)]),
      ],
      [97, 0, 0]
    );
    expect(line(direct, 'operating', 'settlement').amount).toBe(100);
    expect(direct.operating.groups.find((group) => group.key === 'customerReceipts').amount).toBe(100);
    expect(line(direct, 'operating', 'bankFees').amount).toBe(-3);
  });

  test('site may include provider balance as cash: later settlement is internal, only fee reduces cash', () => {
    const mappings = [{ ...defaultMapping(accounts.find((account) => account._id === 'midtrans')), role: 'cash' }];
    bothMethods(
      [
        journal('tenant-paid', [posting('midtrans', 100), posting('ar', 0, 100)]),
        journal('settled', [posting('bank', 97), posting('fee', 3), posting('midtrans', 0, 100)]),
      ],
      [97, 0, 0],
      { mappings }
    );
  });

  test('DP and retention follow actual payments and asset purpose; accruals are not counted again', () => {
    const j = (id, amount, date) =>
      journal(id, [posting('prepaid', amount), posting('bank', 0, amount)], {
        transactionDate: date,
        purposes: [{ counterpart: 'prepaid', account: 'asset', amount }],
      });
    const journals = [j('DP', 20, '2026-11-01'), j('settlement', 75, '2026-11-20'), j('retention', 5, '2026-12-15')];
    bothMethods(journals, [0, -100, 0]);
    const months = buildMonthlyCashFlow({ accounts, openingById, journals }, '2026-11-01', '2026-12-31');
    expect(months.map((month) => month.investing.total)).toEqual([-95, -5]);
  });

  test('opening asset/inventory journals 17006 and 17007 never become current investment or operating flows', () => {
    const { indirect } = bothMethods(
      [
        journal(17006, [posting('asset', 20000000), posting('capital', 0, 20000000)], {
          transactionType: 'OPENING_BALANCE',
        }),
        journal(17007, [posting('inventory', 1562500), posting('capital', 0, 1562500)], {
          transactionDetail: [{ ...posting('inventory', 1562500), isOpeningBalance: true }, posting('capital', 0, 1562500)],
        }),
      ],
      [0, 0, 0]
    );
    expect(indirect.closing).toBe(100);
  });

  test('opening cash recorded on the period start belongs to opening, not receipts', () => {
    const { direct } = bothMethods(
      [journal('opening', [posting('bank', 500), posting('capital', 0, 500)], { transactionType: 'OPENING_BALANCE' })],
      [0, 0, 0]
    );
    expect(direct.opening).toBe(600);
    expect(direct.closing).toBe(600);
    const independentlyReconciled = report(
      [journal('opening', [posting('bank', 500), posting('capital', 0, 500)], { transactionType: 'OPENING_BALANCE' })],
      { ledgerPeriodById: new Map([['bank', { debit: 500, credit: 0 }]]) }
    );
    expect(independentlyReconciled).toMatchObject({ opening: 600, ledgerClosing: 600, difference: 0 });
  });

  test('depreciation and amortization each adjust only their actual expense once', () => {
    const { indirect } = bothMethods(
      [
        journal('depreciation', [posting('depreciation', 12), posting('accDep', 0, 12)]),
        journal('amortization', [posting('amortization', 3), posting('accDep', 0, 3)]),
      ],
      [0, 0, 0]
    );
    expect(indirect.operating.profitBeforeTax).toBe(-15);
    expect(line(indirect, 'operating', 'depreciation').amount).toBe(12);
    expect(line(indirect, 'operating', 'amortization').amount).toBe(3);
  });

  test('asset disposal removes its gain from operating, only actual proceeds are investing', () => {
    const { indirect } = bothMethods(
      [
        journal(
          'disposal',
          [posting('bank', 30), posting('accDep', 25), posting('asset', 0, 50), posting('gainLoss', 0, 5)],
          { sourceType: 'ASSET_DISPOSAL' }
        ),
      ],
      [0, 30, 0]
    );
    expect(indirect.operating.profitBeforeTax).toBe(5);
    expect(line(indirect, 'operating', 'disposalLoss').amount).toBe(-5);
  });

  test('tax accrual starts from pretax profit, actual tax payment is disclosed once', () => {
    const { indirect } = bothMethods(
      [
        journal('tax-accrual', [posting('incomeTax', 15), posting('taxPayable', 0, 15)]),
        journal('tax-paid', [posting('taxPayable', 15), posting('bank', 0, 15)]),
      ],
      [-15, 0, 0]
    );
    expect(indirect.operating.profitBeforeTax).toBe(0);
    expect(indirect.operating.netProfit).toBe(-15);
    expect(line(indirect, 'operating', 'incomeTaxPaid').amount).toBe(-15);
  });

  test('unrealized cash exchange effect follows net change and is reconciled separately', () => {
    const mappings = [{ ...defaultMapping(accounts.find((account) => account._id === 'fx')), indirect: 'exchange' }];
    const { direct } = bothMethods([journal('revalue', [posting('bank', 4), posting('fx', 0, 4)])], [0, 0, 0], { mappings });
    expect(direct.exchangeEffect).toBe(4);
    expect(direct.closing).toBe(104);
  });

  test('draft/deleted/cancelled journals are excluded and an empty period retains the opening balance', () => {
    bothMethods(
      ['DRAFT', 'VOID'].map((status) => journal(status, [posting('bank', 50), posting('revenue', 0, 50)], { status })),
      [0, 0, 0]
    );
    const value = report([], { showZero: false });
    expect(value.operating.lines).toEqual([]);
    expect(value.closing).toBe(100);
  });

  test('unbalanced source data remains a visible difference, rather than an adjustment that forces a match', () => {
    ['direct', 'indirect'].forEach((method) => {
      const value = report([journal('broken', [posting('bank', 100), posting('revenue', 0, 90)])], { method });
      expect(value.difference).toBe(10);
      expect(value.warnings).toContainEqual({ code: 'UNBALANCED_JOURNAL', journalId: 'broken', amount: 10 });
    });
  });

  test('historical asset acquisition with opening accumulated depreciation is entirely noncash', () => {
    const { indirect } = bothMethods(
      [
        journal('existing-asset', [posting('asset', 50), posting('accDep', 0, 20), posting('capital', 0, 30)], {
          sourceType: 'ASSET_PURCHASE',
        }),
      ],
      [0, 0, 0]
    );
    expect(line(indirect, 'operating', 'depreciation').amount).toBe(0);
    expect(line(indirect, 'operating', 'nonCash').amount).toBe(0);
  });

  test('noncash write-off is added back once and removed from receivable movement', () => {
    const mappings = [{ ...defaultMapping(accounts.find((account) => account._id === 'expense')), indirect: 'nonCash' }];
    const { indirect } = bothMethods([journal('write-off', [posting('expense', 10), posting('ar', 0, 10)])], [0, 0, 0], {
      mappings,
    });
    expect(line(indirect, 'operating', 'nonCash').amount).toBe(10);
    expect(line(indirect, 'operating', 'receivable').amount).toBe(0);
  });

  test('later disposal reversal reverses proceeds and gain using the original classification', () => {
    const original = journal(
      'sale',
      [posting('bank', 30), posting('accDep', 25), posting('asset', 0, 50), posting('gainLoss', 0, 5)],
      { sourceType: 'ASSET_DISPOSAL', transactionDate: '2026-10-12', status: 'VOID', reversedBy: 'reverse' }
    );
    const reversal = journal(
      'reverse',
      original.transactionDetail.map((entry) => ({ ...entry, debit: entry.credit, credit: entry.debit })),
      { sourceType: 'ASSET_DISPOSAL', status: 'REVERSAL', reverses: 'sale' }
    );
    bothMethods([original, reversal], [0, 0, 0]);
    bothMethods([reversal], [0, -30, 0]);
  });

  test('realized FX on settlement stays with the receipt; only cash revaluation is exchange effect', () => {
    const mappings = [{ ...defaultMapping(accounts.find((account) => account._id === 'fx')), indirect: 'exchange' }];
    const { direct } = bothMethods(
      [journal('realized-fx', [posting('bank', 102), posting('ar', 0, 100), posting('fx', 0, 2)])],
      [102, 0, 0],
      { mappings }
    );
    expect(direct.exchangeEffect).toBe(0);
  });

  test('heads are excluded from cash scope; only the postable descendant contributes', () => {
    const withHead = [...accounts, { ...acc('head', 'KB'), subAccount: ['bank'] }];
    const result = report([journal('receipt', [posting('bank', 10), posting('revenue', 0, 10)])], { accounts: withHead });
    expect(result.closing).toBe(110);
    expect(result.cashAccounts.some((account) => account.id === 'head')).toBe(false);
  });

  test('precision is applied after raw totals, with details using the same site precision', () => {
    const journals = [1, 2, 3].map((id) => journal(id, [posting('bank', 0.0044), posting('revenue', 0, 0.0044)]));
    expect(report(journals).netChange).toBe(0.01);
    expect(report(journals, { precision: 3 }).netChange).toBe(0.013);
    expect(line(report(journals, { precision: 4 }), 'operating', 'customerReceipts').transactions[0].amount).toBe(0.0044);
  });
});

describe('source purposes and report contract', () => {
  test('vendor payment uses purchase bill item proportions, not full invoice value', () => {
    const purposes = purchasePurposes({
      items: [
        {
          amount: 40,
          kind: 'SETTLEMENT',
          bill: {
            _id: 'bill',
            payableAccount: 'ap',
            transactionNumber: 'BILL-1',
            items: [
              { account: 'asset', amount: 80 },
              { account: 'expense', amount: 20 },
            ],
          },
        },
      ],
    });
    expect(purposes.map((purpose) => purpose.amount)).toEqual([32, 8]);
    expect(purposes[0]).toMatchObject({ counterpart: 'ap', account: 'asset', document: { id: 'bill' } });
  });
  test('customer payment uses explicitly paid invoice items', () => {
    expect(
      salePurposes({
        items: [{ saleItem: 'water-item', amount: 20 }],
        sale: {
          _id: 'sale',
          items: [
            { _id: 'ipl-item', accountReceivable: 'ar', salesAccount: 'ipl', amount: 100 },
            { _id: 'water-item', accountReceivable: 'ar', salesAccount: 'water', amount: 50 },
          ],
        },
      })
    ).toEqual([expect.objectContaining({ counterpart: 'ar', account: 'water', amount: 20 })]);
  });

  test('unresolved purchase items retain their AP classification rather than inflating known asset purposes', () => {
    const purposes = purchasePurposes({
      items: [
        {
          amount: 40,
          kind: 'SETTLEMENT',
          bill: {
            _id: 'bill',
            payableAccount: 'ap',
            items: [
              { account: 'asset', amount: 80 },
              { product: null, amount: 20 },
            ],
          },
        },
      ],
    });
    bothMethods([journal('partial-source', [posting('ap', 40), posting('bank', 0, 40)], { purposes })], [-8, -32, 0]);
  });
  test('validation has shared defaults for JSON and all exports, and rejects wrong-direction mapping', () => {
    const value = validations.getCashFlow.query.validate({ startDate: '2026-11-01', endDate: '2026-11-30' });
    expect(value.error).toBeUndefined();
    expect(value.value).toMatchObject({ method: 'direct', comparison: 'none', detail: 'summary', showZero: false });
    const entry = { ...defaultMapping(accounts[0]), account: '507f1f77bcf86cd799439011', inflow: 'bankFees' };
    expect(validations.updateMappings.body.validate({ entries: [entry] }).error).toBeDefined();
  });
});

describe('cash flow exports', () => {
  const journals = [
    journal('receipt', [posting('bank', 5.1234), posting('revenue', 0, 5.1234)], { transactionDate: '2026-11-15' }),
    journal('payment', [posting('expense', 3.3333), posting('bank', 0, 3.3333)], { transactionDate: '2026-12-15' }),
  ];
  const value = { ...report(journals, { precision: 4 }), startDate: '2026-11-10', endDate: '2026-12-20' };
  value.months = buildMonthlyCashFlow(
    { accounts, openingById, journals, precision: 4, detail: 'detailed', showZero: false },
    value.startDate,
    value.endDate
  );

  test('monthly columns carry forward opening cash and clip partial months', () => {
    expect(value.months.map((month) => month.opening)).toEqual([100, 105.1234]);
    expect(value.months.map((month) => month.closing)).toEqual([105.1234, 101.7901]);
    expect(value.months[0].startDate).toBe('2026-11-10');
    expect(value.months[1].endDate).toBe('2026-12-20');
  });
  test('PDF/HTML contains each heading once, distinct month columns, and journal details', () => {
    const html = exporter.toHtml(value, '<Site>');
    expect(html.match(/Arus Kas dari Aktivitas Operasi/g)).toHaveLength(1);
    expect(html).toContain('Nov 2026');
    expect(html).toContain('Des 2026');
    expect(html).toContain('5,1234');
    expect(html).toContain('&lt;Site&gt;');
    expect(html).toContain('Rincian Jurnal');
    expect(html).not.toContain('Laba Bersih');
  });
  test('Excel and CSV preserve report columns, precision, details and closing balances', async () => {
    const wb = XLSX.read(exporter.toXlsx(value, 'Site'), { type: 'buffer', cellNF: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets['Arus kas'], { header: 1 });
    expect(rows).toContainEqual(['Kode', 'Nama akun', 'Nov 2026', 'Des 2026', 'Total']);
    expect(rows).toContainEqual(['', 'Kas dan setara kas akhir periode', 105.1234, 101.7901, 101.7901]);
    expect(wb.SheetNames).toContain('Rincian Jurnal');
    const csv = await exporter.toCsv(value);
    expect(csv).toContain('Kode,Nama akun,Nov 2026,Des 2026,Total');
    expect(csv).toContain('Kas dan setara kas akhir periode,105.1234,101.7901,101.7901');
    expect(exporter.detailRows(value)).toHaveLength(2);
  });
  test('zero filtering retains a row that nets to zero over two months, without repeating headings', () => {
    const reversing = [
      journal('receipt', [posting('bank', 10), posting('ar', 0, 10)], { transactionDate: '2026-11-15' }),
      journal('refund', [posting('ar', 10), posting('bank', 0, 10)], { transactionDate: '2026-12-15' }),
    ];
    const params = { accounts, openingById, journals: reversing, method: 'indirect', showZero: false };
    const full = { ...buildJournalCashFlow(params), months: buildMonthlyCashFlow(params, '2026-11-01', '2026-12-31') };
    const rows = exporter.reportRows(full);
    expect(rows.find((row) => row.name.includes('Penurunan Piutang')).values).toEqual([10, -10, 0]);
    expect(rows.filter((row) => row.kind === 'section')).toHaveLength(3);
  });
});
