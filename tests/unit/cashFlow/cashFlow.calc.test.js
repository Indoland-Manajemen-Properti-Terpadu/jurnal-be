// puppeteer cannot load under Jest; the PDF itself is not tested here
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));

const { buildCashFlow } = require('../../../src/modules/cashFlow/cashFlow.calc');
const { sheetRows } = require('../../../src/modules/cashFlow/cashFlow.export');

const acc = (id, categoryID) => ({ _id: id, category: { categoryID } });
const map = (obj) => new Map(Object.entries(obj));

const accounts = [
  acc('cash', 'KB'),
  acc('ar', 'AR'),
  acc('equipment', 'AT'),
  acc('accDep', 'DA'),
  acc('ap', 'AP'),
  acc('loan', 'KJP'),
  acc('capital', 'EKU'),
  acc('rev', 'PDP'),
  acc('opex', 'BOP'),
];
const openingById = map({ cash: { debit: 1000, credit: 0 }, capital: { debit: 0, credit: 1000 } });
// profit 900 - 400 (of which 100 depreciation) = 500; receivable +300, payable +50, equipment bought for 600,
// loan 200, capital injection 250. Cash: 1000 -> 1000 + (900 - 300) - (400 - 100) - 50... see the balancing cash line
const periodById = map({
  rev: { debit: 0, credit: 900 },
  opex: { debit: 400, credit: 0 },
  accDep: { debit: 0, credit: 100 },
  ar: { debit: 300, credit: 0 },
  ap: { debit: 0, credit: 50 },
  equipment: { debit: 600, credit: 0 },
  loan: { debit: 0, credit: 200 },
  capital: { debit: 0, credit: 250 },
  // 900 + 100 + 50 + 200 + 250 credits against 400 + 300 + 600 debits: cash is the balancing debit
  cash: { debit: 200, credit: 0 },
});

describe('cashFlow.calc', () => {
  const result = buildCashFlow({ accounts, openingById, periodById });
  const line = (section, key) => result[section].lines.find((l) => l.key === key).amount;

  test('operating: profit plus depreciation and working capital movement', () => {
    expect(result.operating.netProfit).toBe(500);
    expect(line('operating', 'depreciation')).toBe(100);
    expect(line('operating', 'receivable')).toBe(-300);
    expect(line('operating', 'payable')).toBe(50);
    expect(result.operating.total).toBe(350);
  });

  test('investing and financing', () => {
    expect(result.investing.total).toBe(-600);
    expect(result.financing.total).toBe(450);
  });

  test('net change equals the movement of the cash accounts', () => {
    expect(result.netChange).toBe(200);
    expect(result.opening).toBe(1000);
    expect(result.closing).toBe(1200);
    expect(result.difference).toBe(0);
  });

  test('export rows end with the closing cash', () => {
    const rows = sheetRows(result);
    expect(rows[rows.length - 1]).toEqual({ kind: 'total', name: 'Kas & Bank Akhir Periode', amount: 1200 });
  });

  test('no postings: everything is 0', () => {
    const empty = buildCashFlow({ accounts, openingById: new Map(), periodById: new Map() });
    expect(empty.closing).toBe(0);
    expect(empty.operating.total).toBe(0);
  });

  test('asset disposal: loss is added back in operating, only the proceeds are investing', () => {
    // sold equipment: cost 600, accumulated depreciation 100, loss 400, cash received 100
    const withDisposal = [...accounts, acc('loss', 'BLN')];
    const period = map({
      equipment: { debit: 0, credit: 600 },
      accDep: { debit: 100, credit: 0 },
      loss: { debit: 400, credit: 0 },
      cash: { debit: 100, credit: 0 },
    });
    const r = buildCashFlow({ accounts: withDisposal, openingById: new Map(), periodById: period, disposalById: period });
    expect(r.operating.netProfit).toBe(-400);
    expect(r.operating.total).toBe(0);
    expect(r.investing.total).toBe(100);
    expect(r.netChange).toBe(100);
    expect(r.difference).toBe(0);
  });
});
