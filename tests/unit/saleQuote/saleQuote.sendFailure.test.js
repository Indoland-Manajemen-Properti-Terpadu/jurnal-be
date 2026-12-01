jest.mock('../../../src/modules/saleQuote/saleQuote.model', () => ({
  SaleQuote: {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
  },
}));

jest.mock('../../../src/modules/setting/setting.service', () => ({
  getDecimalPrecision: jest.fn(),
}));

jest.mock('../../../src/modules/sale/saleDocument.email', () => ({
  assertEmailConfigured: jest.fn(),
}));

const { SaleQuote } = require('../../../src/modules/saleQuote/saleQuote.model');
const settingService = require('../../../src/modules/setting/setting.service');
const { assertEmailConfigured } = require('../../../src/modules/sale/saleDocument.email');
const { sendSaleQuote } = require('../../../src/modules/saleQuote/saleQuote.service');

const makeQuote = (status) => {
  const fields = {
    _id: 'quote-id',
    id: 'quote-id',
    status,
    transactionNumber: 'PNW/2026/11/0001',
    validUntil: new Date('2026-12-15T00:00:00.000Z'),
    total: 1000,
    order: null,
  };

  return { ...fields, toJSON: () => fields };
};

describe('sendSaleQuote when email cannot be sent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const draft = makeQuote('DRAFT');
    const sent = makeQuote('SENT');
    SaleQuote.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(draft) });
    SaleQuote.findOneAndUpdate.mockResolvedValue(sent);
    settingService.getDecimalPrecision.mockResolvedValue(2);
    assertEmailConfigured.mockImplementation(() => {
      const error = new Error('Server email (SMTP) belum dikonfigurasi, email tidak dapat dikirim.');
      error.statusCode = 503;
      error.isOperational = true;
      throw error;
    });
  });

  test('keeps the quote sent and returns the email failure as a warning result', async () => {
    const result = await sendSaleQuote(
      'quote-id',
      { emails: ['customer@example.com'], message: 'Silakan ditinjau.' },
      'site-id',
      'user-id'
    );

    expect(SaleQuote.findOneAndUpdate).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ $set: expect.objectContaining({ status: 'SENT' }) }),
      { new: true }
    );
    expect(SaleQuote.findOneAndUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      assertEmailConfigured.mock.invocationCallOrder[0]
    );
    expect(result).toMatchObject({
      status: 'SENT',
      emailSent: false,
      emailError: 'Server email (SMTP) belum dikonfigurasi, email tidak dapat dikirim.',
    });
  });
});
