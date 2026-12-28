const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const contactService = require('./contact.service');

module.exports.createContactGroup = catchAsync(async (req, res) => {
  const contactGroup = await contactService.createContactGroup(req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Contact group created successfully', contactGroup);
});

module.exports.getContactGroups = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const contactGroups = await contactService.getContactGroups(siteId);
  return ApiResponse.success(res, httpStatus.OK, 'Get contact groups success', contactGroups);
});

module.exports.updateContactGroup = catchAsync(async (req, res) => {
  const contactGroup = await contactService.updateContactGroupById(req.params.groupId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Contact group updated successfully', contactGroup);
});

module.exports.deleteContactGroup = catchAsync(async (req, res) => {
  const contactGroup = await contactService.deleteContactGroupById(req.params.groupId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Contact group deleted successfully', contactGroup);
});

module.exports.createContact = catchAsync(async (req, res) => {
  const payload = {
    ...req.body,
    site: req.site.id,
  };
  const contact = await contactService.createContact(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Contact created successfully', contact);
});

module.exports.getContacts = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, contactType, sortBy, sortOrder, archived } = req.query;
  const result = await contactService.getContacts(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    contactType,
    sortBy,
    sortOrder,
    archived,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get contacts success', result);
});

module.exports.getSimpleContacts = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search } = req.query;
  const result = await contactService.getSimpleContacts(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get simple contacts success', result);
});

module.exports.getContactDetail = catchAsync(async (req, res) => {
  const contact = await contactService.getContactById(req.params.contactId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get contact detail success', contact);
});

module.exports.getContactDetailByExternalId = catchAsync(async (req, res) => {
  const contact = await contactService.getContactByExternalId(req.params.externalId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get contact detail success', contact);
});

module.exports.archiveContact = catchAsync(async (req, res) => {
  const contact = await contactService.archiveContactById(req.params.contactId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Contact archived successfully', contact);
});

module.exports.unarchiveContact = catchAsync(async (req, res) => {
  const contact = await contactService.unarchiveContactById(req.params.contactId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Contact unarchived successfully', contact);
});

module.exports.updateContact = catchAsync(async (req, res) => {
  const contact = await contactService.updateContactById(req.params.contactId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Contact updated successfully', contact);
});

module.exports.updateContactByExternalId = catchAsync(async (req, res) => {
  const contact = await contactService.updateContactByExternalId(req.params.externalId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Contact updated successfully', contact);
});

module.exports.syncContact = catchAsync(async (req, res) => {
  const payload = {
    ...req.body,
    site: req.site.id,
  };
  const contact = await contactService.syncContact(payload, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Contact synced successfully', contact);
});

module.exports.downloadTemplate = catchAsync(async (req, res) => {
  const buffer = await contactService.getTemplateBuffer(req.site.id);
  res.setHeader('Content-Disposition', 'attachment; filename="contacts-template.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});

module.exports.importContacts = catchAsync(async (req, res) => {
  const result = await contactService.importContacts(req.file, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Contacts imported successfully', result);
});

module.exports.exportContacts = catchAsync(async (req, res) => {
  const siteId = req.site.id;
  const buffer = await contactService.exportContacts(siteId, req.query);
  res.setHeader('Content-Disposition', 'attachment; filename="contacts-export.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});
