const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { REPORT_STATUS, REPORT_TYPE, REPORT_DOCUMENT_SOURCE } = require('./assetReport.constant');

module.exports.createAssetReport = {
  body: Joi.object().keys({
    assetId: Joi.string().custom(objectId).required(),
    type: Joi.string()
      .valid(...Object.values(REPORT_TYPE))
      .required(),
    documentSource: Joi.string()
      .valid(...Object.values(REPORT_DOCUMENT_SOURCE))
      .default(REPORT_DOCUMENT_SOURCE.GENERATED),
    companyDocumentNumber: Joi.string().trim().max(100).allow('', null),
    uploadedDocumentConfirmed: Joi.boolean().default(false),
    incidentDate: Joi.date().iso().required(),
    description: Joi.string().trim().min(10).max(5000).required(),
    // sale price, insurance claim or compensation received; 0 when there is none
    proceedsAmount: Joi.number().min(0).default(0),
    proceedsAccount: Joi.string().custom(objectId).allow(null, ''),
    gainLossAccount: Joi.string().custom(objectId).allow(null, ''),
  }),
};

// the files come as multipart `attachments`; this route only has the id
module.exports.addAttachments = {
  params: Joi.object().keys({ reportId: Joi.string().custom(objectId).required() }),
};

module.exports.getAssetReports = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    status: Joi.string().valid(...Object.values(REPORT_STATUS)),
    type: Joi.string().valid(...Object.values(REPORT_TYPE)),
    search: Joi.string().trim().allow(''),
    assetId: Joi.string().custom(objectId),
  }),
};

module.exports.getAssetReport = {
  params: Joi.object().keys({ reportId: Joi.string().custom(objectId).required() }),
};

// Generated BA uses `signature`; an uploaded BA requires explicit verification instead.
module.exports.approveAssetReport = {
  params: Joi.object().keys({ reportId: Joi.string().custom(objectId).required() }),
  body: Joi.object().keys({
    note: Joi.string().trim().max(1000).allow('', null),
    verifiedDocument: Joi.boolean(),
  }),
};

module.exports.rejectAssetReport = {
  params: Joi.object().keys({ reportId: Joi.string().custom(objectId).required() }),
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(1000).required() }),
};
