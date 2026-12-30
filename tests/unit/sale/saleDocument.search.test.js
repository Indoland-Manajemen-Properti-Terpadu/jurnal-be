const mongoose = require('mongoose');
const { Contact } = require('../../../src/modules/contact/contact.model');
const { baseListFilter } = require('../../../src/modules/sale/saleDocument.common');

jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: { find: jest.fn() } }));

const found = (rows) => ({ setOptions: () => ({ select: () => Promise.resolve(rows) }) });

test('quote and order search matches the document number or the customer name, across all dates', async () => {
  const customer = new mongoose.Types.ObjectId();
  Contact.find.mockReturnValue(found([{ _id: customer }]));

  const filter = await baseListFilter('site-1', { search: 'QA (Tes)', startDate: '2026-12-01' });

  const text = { $regex: 'QA \\(Tes\\)', $options: 'i' };
  expect(Contact.find).toHaveBeenCalledWith({ site: 'site-1', $or: [{ displayName: text }, { companyName: text }] });
  expect(filter).toEqual({ site: 'site-1', $or: [{ transactionNumber: text }, { customer: { $in: [customer] } }] });
});
