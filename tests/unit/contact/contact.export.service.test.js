jest.mock('mongoose', () => ({
  Types: {
    ObjectId: class ObjectId {
      constructor(value) {
        this.value = value;
      }

      static isValid(value) {
        return /^[a-f0-9]{24}$/i.test(value);
      }

      toString() {
        return this.value;
      }
    },
  },
}));
jest.mock('../../../src/modules/contact/contact.model', () => ({
  Contact: {
    find: jest.fn(),
    countDocuments: jest.fn(),
    schema: { path: () => ({ caster: { enumValues: ['Pelanggan', 'Supplier', 'Karyawan', 'Unit', 'Lainnya'] } }) },
  },
}));
jest.mock('../../../src/modules/contact/contactGroup.model', () => ({ ContactGroup: { find: jest.fn() } }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/setting/setting.model', () => ({ AccountMapping: {} }));
jest.mock('../../../src/modules/paymentTerm/paymentTerm.model', () => ({ PaymentTerm: {} }));
jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: {} }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: {} }));
jest.mock('../../../src/modules/setting/setting.service', () => ({}));
jest.mock('../../../src/utils/multer', () => ({}));

const { Contact } = require('../../../src/modules/contact/contact.model');
const { ContactGroup } = require('../../../src/modules/contact/contactGroup.model');
const { Account } = require('../../../src/modules/account/account.model');
const service = require('../../../src/modules/contact/contact.service');
const controller = require('../../../src/modules/contact/contact.controller');
const { id, context } = require('../product/import.fixtures');
const { readRows } = require('../../../src/modules/productImport/productImport.file');
const { DEFINITIONS } = require('../../../src/modules/productImport/productImport.columns');

const query = (rows) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  populate: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(rows),
  skip: jest.fn().mockReturnThis(),
  limit: jest.fn().mockResolvedValue(rows),
});

test('controller forwards filters; export queries the same conditions as the list and ignores pagination', async () => {
  const contacts = [
    {
      displayName: 'Mitra',
      contactType: ['Supplier'],
      emails: ['mitra@example.com'],
      mappingAccount: { arAccount: id(9), apAccount: id(13), defaultPaymentTerm: 45 },
    },
  ];
  const contactQuery = query(contacts);
  Contact.find.mockReturnValue(contactQuery);
  Contact.countDocuments.mockResolvedValue(1);
  ContactGroup.find.mockReturnValue(query(context.contactGroups));
  Account.find.mockReturnValue(query(context.accounts));
  const filters = {
    search: 'Mitra',
    contactType: 'Supplier',
    archived: true,
    sortBy: 'displayName',
    sortOrder: 'asc',
    page: 2,
    limit: 1,
  };
  const res = { setHeader: jest.fn() };
  const buffer = await new Promise((resolve, reject) => {
    res.send = resolve;
    controller.exportContacts({ site: { id: id(20) }, query: filters }, res, reject);
  });
  const exportFilter = Contact.find.mock.calls[0][0];
  expect(String(exportFilter.site)).toBe(id(20));
  expect(exportFilter).toMatchObject({ contactType: { $in: ['Supplier'] }, deleted: { $in: [true, false] } });
  expect(exportFilter.$or[0].displayName.test('Mitra')).toBe(true);
  expect(contactQuery.sort).toHaveBeenCalledWith({ displayName: 1 });
  expect(contactQuery.skip).not.toHaveBeenCalled();
  expect(contactQuery.limit).not.toHaveBeenCalled();
  expect(String(Account.find.mock.calls[0][0].site)).toBe(id(20));
  expect(String(ContactGroup.find.mock.calls[0][0].site)).toBe(id(20));
  const rows = readRows(buffer, 'contacts-export.xlsx', DEFINITIONS.CONTACT);
  expect(rows[0].values).toMatchObject({
    displayName: 'Mitra',
    termDays: 45,
    arAccount: '1-20001 · Piutang',
    apAccount: '2-10001 · Hutang',
  });
  await service.getContacts(id(20), filters);
  expect(Contact.find.mock.calls[1][0]).toEqual(exportFilter);
  expect(contactQuery.skip).toHaveBeenCalledWith(1);
  expect(contactQuery.limit).toHaveBeenCalledWith(1);
});
