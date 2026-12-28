jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn(async () => 3) }));
jest.mock('../../../src/modules/companyProfile/companyProfile.service', () => ({
  getCompanyForDocuments: jest.fn(async () => ({ name: 'Demo' })),
}));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.expense.service', () => ({
  getExpenses: jest.fn(),
  getExpense: jest.fn(),
}));
jest.mock('../../../src/modules/tag/tag.model', () => ({ Tag: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchase/purchase.signatures', () => ({
  withSignatureQrs: jest.fn(async (_, slots) => slots),
}));
jest.mock('../../../src/modules/purchase/purchase.list.export', () => ({
  toCsv: jest.fn(async () => Buffer.from('csv')),
  toXlsx: jest.fn(async () => Buffer.from('xlsx')),
  toPdf: jest.fn(async () => Buffer.from('pdf')),
}));
jest.mock('../../../src/modules/purchase/purchase.document.export', () => ({
  toCsv: jest.fn(async () => Buffer.from('csv')),
  toXlsx: jest.fn(async () => Buffer.from('xlsx')),
  toPdf: jest.fn(async () => Buffer.from('pdf')),
}));
const settings = require('../../../src/modules/setting/setting.service');
const service = require('../../../src/modules/purchaseBill/purchaseBill.expense.service');
const { Tag } = require('../../../src/modules/tag/tag.model');
const exporters = require('../../../src/modules/purchaseBill/purchaseBill.expense.export');
const renderers = require('../../../src/modules/purchase/purchase.list.export');
const { expense } = require('./purchaseBill.expenseExport.fixtures');

beforeEach(() => {
  jest.clearAllMocks();
  service.getExpenses.mockResolvedValue({
    items: Array.from({ length: 15 }, (_, i) => ({ ...expense, transactionNumber: `EXP/${i}` })),
  });
  service.getExpense.mockResolvedValue(expense);
  const query = {
    setOptions: jest.fn(() => query),
    select: jest.fn(() => query),
    lean: jest.fn(async () => [{ _id: 'tag-a', name: 'Operasional' }]),
  };
  Tag.find.mockReturnValue(query);
});
test('list uses exactly the active filters and reads precision once, without a page loop', async () => {
  const filters = {
    search: 'Kebersihan',
    status: ['pending_verification', 'unpaid'],
    tag: 'tag-a',
    sortBy: 'createdAt',
    sortOrder: 'desc',
  };
  await exporters.exportExpenseList('site-a', { ...filters, page: 2, limit: 10, format: 'csv' }, { id: 'actor' });
  expect(service.getExpenses).toHaveBeenCalledWith('site-a', filters, { id: 'actor' }, { all: true, precision: 3 });
  expect(settings.getDecimalPrecision).toHaveBeenCalledTimes(1);
  expect(renderers.toCsv).toHaveBeenCalledWith(expect.objectContaining({ count: 15, precision: 3 }), { name: 'Demo' });
  expect(Tag.find).toHaveBeenCalledWith({ _id: { $in: ['tag-a'] }, site: 'site-a', deleted: false });
});
test.each(['xlsx', 'csv', 'pdf'])(
  'detail %s uses only its requested ID/site and the document number filename',
  async (format) => {
    const result = await exporters.exportExpenseDocument(expense.id, 'site-a', { id: 'actor' }, format);
    expect(service.getExpense).toHaveBeenCalledWith(expense.id, 'site-a', { id: 'actor' }, { precision: 3 });
    expect(settings.getDecimalPrecision).toHaveBeenCalledTimes(1);
    expect(result.filename).toBe(`EXP-2026-11-0001.${format}`);
  }
);
test('empty list and inaccessible detail do not generate an attachment', async () => {
  service.getExpenses.mockResolvedValueOnce({ items: [] });
  await expect(exporters.exportExpenseList('site-a', {}, null)).rejects.toMatchObject({ statusCode: 400 });
  expect(renderers.toXlsx).not.toHaveBeenCalled();
  service.getExpense.mockRejectedValueOnce(new Error('Biaya tidak ditemukan'));
  await expect(exporters.exportExpenseDocument('foreign', 'site-a', null)).rejects.toThrow('Biaya tidak ditemukan');
});

test('PRO-193 expense export names the selected period, including search across dates', async () => {
  await exporters.exportExpenseList(
    'site-a',
    { period: 'custom', startDate: '2025-01-01', endDate: '2025-12-31', format: 'csv' },
    null
  );
  expect(renderers.toCsv).toHaveBeenCalledWith(
    expect.objectContaining({ period: '2025-01-01 s.d. 2025-12-31', precision: 3 }),
    { name: 'Demo' }
  );
  await exporters.exportExpenseList('site-a', { period: 'this_month', search: 'OLD-001', format: 'csv' }, null);
  expect(renderers.toCsv).toHaveBeenLastCalledWith(expect.objectContaining({ period: 'Semua tanggal (pencarian)' }), {
    name: 'Demo',
  });
});
