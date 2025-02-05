/* eslint-disable no-param-reassign */
const { Addresses } = require('./dtos/addresses');
const { Contact } = require('./dtos/contact');
const { ContactBank } = require('./dtos/contactBank');
const { MasterBank } = require('./dtos/masterBank');
const { MasterContactType } = require('./dtos/masterContactType');
const { MasterIdentityType } = require('./dtos/masterIdentityType');
const { MasterPaymentTerms } = require('./dtos/masterPaymentTerms');

module.exports.getMasterData = async () => {
  const masterContactType = (await MasterContactType.find()) || [];
  const masterIdentityType = (await MasterIdentityType.find()) || [];
  const masterPaymentTerms = (await MasterPaymentTerms.find()) || [];
  const masterBank = (await MasterBank.find()) || [];

  return {
    masterContactType,
    masterIdentityType,
    masterPaymentTerms,
    masterBank,
  };
};

module.exports.createContact = async (body) => {
  const [billingAddress, shippingAddress] = await Promise.all([
    new Addresses(body.billingAddress).save(),
    Addresses(body.isSameBillingShipping ? body.billingAddress : body.shippingAddress).save(),
  ]);
  body.billingAddress = billingAddress.id;
  body.shippingAddress = shippingAddress.id;

  body.banks = await Promise.all(body.banks.map(async (item) => (await new ContactBank(item).save()).id));
  const contact = await Contact.create(body);
  if (!contact) throw new Error('Failed to create contact');
  return contact;
};

module.exports.getContacts = async (filter) => {
  const contacts = await Contact.find(filter);
  return contacts;
};

module.exports.getContact = async (id) => {
  const contact = await Contact.findById(id);
  if (!contact) throw new Error('Contact not found');
  return contact;
};
