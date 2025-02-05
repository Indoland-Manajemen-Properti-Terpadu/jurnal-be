const { pick } = require('lodash');
const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const { createContact, getMasterData, getContacts } = require('./services');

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
  const options = pick(req.query, ['sortBy', 'limit', 'page']);

  const contacts = await getContacts(filter, options);
  res.status(httpStatus.OK).send(contacts);
});
