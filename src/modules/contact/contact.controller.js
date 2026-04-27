const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const contactService = require('./contact.service');

module.exports.createContact = catchAsync(async (req, res) => {
  const payload = {
    ...req.body,
    site: req.body.site || req.site.id,
  };
  const contact = await contactService.createContact(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Contact created successfully', contact);
});

module.exports.getContacts = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const contacts = await contactService.getContacts(siteId);
  return ApiResponse.success(res, httpStatus.OK, 'Get contacts success', contacts);
});

module.exports.updateContact = catchAsync(async (req, res) => {
  const siteId = req.body.site || req.site.id;
  const contact = await contactService.updateContactById(req.params.contactId, req.body, siteId);
  return ApiResponse.success(res, httpStatus.OK, 'Contact updated successfully', contact);
});

module.exports.downloadTemplate = catchAsync(async (req, res) => {
  const buffer = await contactService.getTemplateBuffer();
  res.setHeader('Content-Disposition', 'attachment; filename="contacts-template.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});

module.exports.importContacts = catchAsync(async (req, res) => {
  const siteId = req.body.siteId || req.site.id;
  const result = await contactService.importContacts(req.file, siteId);
  return ApiResponse.success(res, httpStatus.OK, 'Contacts imported successfully', result);
});

module.exports.exportContacts = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const buffer = await contactService.exportContacts(siteId);
  res.setHeader('Content-Disposition', 'attachment; filename="contacts-export.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});
