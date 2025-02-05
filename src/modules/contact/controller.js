const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const { createContact, getMasterData, getContacts, getContact } = require('./services');

module.exports.getMasterData = catchAsync(async (req, res) => {
  const masterData = await getMasterData();
  res.status(httpStatus.OK).send(masterData);
});

module.exports.createContact = catchAsync(async (req, res) => {
  const body = { ...req.body, site: req.site.id };
  const contact = await createContact(body);
  res.status(httpStatus.CREATED).send(contact);
});

module.exports.getContacts = catchAsync(async (req, res) => {
  const filter = { site: req.site.id };

  const contacts = await getContacts(filter);
  res.status(httpStatus.OK).send(contacts);
});

module.exports.getDetailContact = catchAsync(async (req, res) => {
  const { contactId } = req.params;

  const contact = await getContact(contactId);
  res.status(httpStatus.OK).send(contact);
});
