const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const { approvalView, canDecide } = require('../approval/approval.engine');
const service = require('./assetReport.service');
const { buildSignatures } = require('./assetReport.signatures');
const { printAssetReport } = require('./assetReport.print');
const { filesOf } = require('./assetReport.upload');

// the document as the screen needs it: with who can decide, and the signature blocks (the PDF shows the same ones)
// A BA always needs distinct people, even if the site's purchase segregation setting is disabled.
const decisionOptions = () => ({ segregation: true });

const withView = async (doc, req) => {
  const view = { ...doc.toJSON(), ...approvalView(doc, req.user, await decisionOptions(req)) };
  return { ...view, signatures: buildSignatures(view) };
};

module.exports.createAssetReport = catchAsync(async (req, res) => {
  const { attachments, signature, documentFile } = filesOf(req);
  const doc = await service.createAssetReport(req.body, req.site.id, req.user.id, attachments, signature, documentFile);
  return ApiResponse.success(res, httpStatus.CREATED, 'Berita acara diajukan', await withView(doc, req));
});

module.exports.getAssetReports = catchAsync(async (req, res) => {
  const result = await service.getAssetReports(req.site.id, req.query);
  // the list shows the Setujui and Tolak buttons, so each row says whether this user can decide now
  const options = await decisionOptions(req);
  const data = result.data.map((doc) => ({ ...doc.toJSON(), canDecide: canDecide(doc, req.user, options) }));
  return ApiResponse.success(res, httpStatus.OK, 'Daftar berita acara aset', { ...result, data });
});

module.exports.getAssetReport = catchAsync(async (req, res) => {
  const doc = await service.getAssetReportById(req.params.reportId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail berita acara aset', await withView(doc, req));
});

module.exports.approveAssetReport = catchAsync(async (req, res) => {
  const doc = await service.approveAssetReport(
    req.params.reportId,
    req.site.id,
    req.user,
    req.body.note,
    filesOf(req).signature,
    req.body.verifiedDocument
  );
  return ApiResponse.success(res, httpStatus.OK, 'Berita acara disetujui', await withView(doc, req));
});

module.exports.rejectAssetReport = catchAsync(async (req, res) => {
  const doc = await service.rejectAssetReport(req.params.reportId, req.site.id, req.user, req.body.reason);
  return ApiResponse.success(res, httpStatus.OK, 'Berita acara ditolak', await withView(doc, req));
});

module.exports.cancelAssetReport = catchAsync(async (req, res) => {
  const doc = await service.cancelAssetReport(req.params.reportId, req.site.id, req.user);
  return ApiResponse.success(res, httpStatus.OK, 'Berita acara dibatalkan', await withView(doc, req));
});

module.exports.uploadAttachments = catchAsync(async (req, res) => {
  const doc = await service.addAssetReportAttachments(req.params.reportId, req.site.id, filesOf(req).attachments);
  return ApiResponse.success(res, httpStatus.OK, 'Lampiran berhasil diunggah', await withView(doc, req));
});

module.exports.printAssetReport = catchAsync(async (req, res) => {
  const doc = await service.getAssetReportById(req.params.reportId, req.site.id);
  const { buffer, filename, contentType } = await printAssetReport(doc.toJSON(), req.site.id);
  res.set({
    'Content-Type': contentType,
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});
