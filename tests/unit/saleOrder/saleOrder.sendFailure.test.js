jest.mock('../../../src/modules/saleOrder/saleOrder.model', () => ({
  SaleOrder: {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
  },
}));

jest.mock('../../../src/modules/saleQuote/saleQuote.model', () => ({ SaleQuote: {} }));

jest.mock('../../../src/modules/setting/setting.service', () => ({
  getDecimalPrecision: jest.fn(),
}));

jest.mock('../../../src/modules/sale/saleDocument.email', () => ({
  assertEmailConfigured: jest.fn(),
}));

jest.mock('../../../src/config/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
}));

const { SaleOrder } = require('../../../src/modules/saleOrder/saleOrder.model');
const settingService = require('../../../src/modules/setting/setting.service');
const { assertEmailConfigured } = require('../../../src/modules/sale/saleDocument.email');
const { sendSaleOrder } = require('../../../src/modules/saleOrder/saleOrder.service');

const makeOrder = (status) => {
  const fields = {
    _id: 'order-id',
    id: 'order-id',
    status,
    transactionNumber: 'SO/2026/11/0001',
    items: [],
    invoices: [],
    quote: null,
    sale: null,
  };

  return { ...fields, toJSON: () => fields };
};

describe('sendSaleOrder when email cannot be sent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    SaleOrder.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(makeOrder('DRAFT')) });
    SaleOrder.findOneAndUpdate.mockResolvedValue(makeOrder('WAITING_CONFIRMATION'));
    settingService.getDecimalPrecision.mockResolvedValue(2);
    assertEmailConfigured.mockImplementation(() => {
      const error = new Error('Server email (SMTP) belum dikonfigurasi, email tidak dapat dikirim.');
      error.statusCode = 503;
      error.isOperational = true;
      throw error;
    });
  });

  test('moves the order to waiting confirmation and returns the email failure as a warning result', async () => {
    const result = await sendSaleOrder(
      'order-id',
      { emails: ['customer@example.com'], message: 'Silakan ditinjau.' },
      'site-id',
      'user-id'
    );

    expect(SaleOrder.findOneAndUpdate).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'WAITING_CONFIRMATION' }),
      }),
      { new: true }
    );
    expect(SaleOrder.findOneAndUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      assertEmailConfigured.mock.invocationCallOrder[0]
    );
    expect(result).toMatchObject({
      status: 'WAITING_CONFIRMATION',
      emailSent: false,
      emailError: 'Server email (SMTP) belum dikonfigurasi, email tidak dapat dikirim.',
    });
  });
});
