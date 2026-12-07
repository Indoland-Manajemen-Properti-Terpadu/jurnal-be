const mockTransferService = { getTransfers: jest.fn() };

jest.mock('../../../src/modules/stock/stockTransfer.service', () => mockTransferService);
jest.mock('../../../src/modules/stock/stock.query.service', () => ({}));
jest.mock('../../../src/modules/stock/stock.export', () => ({ buildStockWorkbook: jest.fn() }));
jest.mock('../../../src/modules/stock/stock.values.guard', () => ({
  assertCanSeeStockValue: jest.fn(),
  hideStockValues: jest.fn(),
}));

const stockController = require('../../../src/modules/stock/stock.controller');

const run = (handler, req) =>
  new Promise((resolve) => {
    const res = { send: jest.fn(), status: jest.fn(() => res) };
    const next = jest.fn();
    res.send.mockImplementation(() => resolve({ res, next }));
    next.mockImplementation(() => resolve({ res, next }));
    handler(req, res, next);
  });

describe('stock.controller getTransfers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTransferService.getTransfers.mockResolvedValue({ results: [] });
  });

  test('passes the authenticated actor so list rows can include per-user approval decisions', async () => {
    const actor = { id: 'user1', accessRole: ['building-manager'] };
    const query = { status: 'PENDING_APPROVAL', page: 1, limit: 100 };
    const { next } = await run(stockController.getTransfers, {
      site: { id: 'site1' },
      user: actor,
      query,
    });

    expect(next).not.toHaveBeenCalled();
    expect(mockTransferService.getTransfers).toHaveBeenCalledWith('site1', query, actor);
  });
});
