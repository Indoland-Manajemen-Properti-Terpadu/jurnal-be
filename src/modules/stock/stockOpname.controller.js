const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { isUnrestricted } = require('../../utils/permissionRights');
const service = require('./stockOpname.service');
const { printOpnameReport } = require('./stockOpname.print');

const ok = (res, message, data) => ApiResponse.success(res, httpStatus.OK, message, data);

/** The books, differences, costs and values are for reviewers and approvers; a counter gets a blind count (O12). */
const canSeeValues = (user) =>
  menuAccess.can(user, [MENU.STOCK_OPNAME_REVIEW, MENU.STOCK_OPNAME_APPROVAL], ACCESS_METHOD.READ);
const canReview = (user) => menuAccess.can(user, MENU.STOCK_OPNAME_REVIEW, ACCESS_METHOD.UPDATE);
const canApprove = (user) => menuAccess.can(user, MENU.STOCK_OPNAME_APPROVAL, ACCESS_METHOD.UPDATE);
const isSuperAdmin = (user) => isUnrestricted(user) && !user.isApiToken;

const view = async (req, doc) =>
  service.describe(req.site.id, doc, {
    canSeeValues: canSeeValues(req.user),
    canApprove: canApprove(req.user),
    isSuperAdmin: isSuperAdmin(req.user),
    userId: req.user.id,
  });

module.exports.createOpname = catchAsync(async (req, res) => {
  const doc = await service.createOpname(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Draf opname dibuat', await view(req, doc));
});

module.exports.getOpnames = catchAsync(async (req, res) =>
  ok(
    res,
    'Daftar stok opname',
    await service.getOpnames(req.site.id, req.query, {
      canSeeValues: canSeeValues(req.user),
      canApprove: canApprove(req.user),
      isSuperAdmin: isSuperAdmin(req.user),
      userId: req.user.id,
    })
  )
);

module.exports.getRunning = catchAsync(async (req, res) =>
  ok(res, 'Opname berjalan', await service.getRunning(req.site.id, req.query.warehouseId))
);

module.exports.getOpname = catchAsync(async (req, res) =>
  ok(res, 'Detail stok opname', await view(req, await service.getOpname(req.params.opnameId, req.site.id)))
);

module.exports.updateOpname = catchAsync(async (req, res) => {
  const doc = await service.updateOpname(req.params.opnameId, req.body, req.site.id, {
    id: req.user.id,
    canReview: canReview(req.user),
  });
  return ok(res, 'Opname disimpan', await view(req, doc));
});

module.exports.startOpname = catchAsync(async (req, res) =>
  ok(
    res,
    'Hitungan dimulai, gudang dibekukan',
    await view(req, await service.startOpname(req.params.opnameId, req.site.id, req.user.id))
  )
);

module.exports.submitOpname = catchAsync(async (req, res) =>
  ok(
    res,
    'Opname dikirim ke Building Manager',
    await view(req, await service.submitOpname(req.params.opnameId, req.site.id, req.user.id))
  )
);

module.exports.approveOpname = catchAsync(async (req, res) =>
  ok(
    res,
    'Opname diposting',
    await view(req, await service.approveOpname(req.params.opnameId, req.body.note, req.site.id, req.user))
  )
);

module.exports.rejectOpname = catchAsync(async (req, res) =>
  ok(
    res,
    'Opname ditolak dan dikembalikan ke petugas',
    await view(req, await service.rejectOpname(req.params.opnameId, req.body.reason, req.site.id, req.user))
  )
);

module.exports.cancelOpname = catchAsync(async (req, res) =>
  ok(
    res,
    'Opname dibatalkan',
    await view(req, await service.cancelOpname(req.params.opnameId, req.body.reason, req.site.id, req.user.id))
  )
);

module.exports.getJournalPreview = catchAsync(async (req, res) =>
  ok(res, 'Pratinjau jurnal opname', await service.getJournalPreview(req.params.opnameId, req.site.id))
);

module.exports.getReasonAccounts = catchAsync(async (req, res) =>
  ok(res, 'Akun selisih opname', await service.getReasonAccounts(req.site.id))
);

module.exports.setReasonAccounts = catchAsync(async (req, res) =>
  ok(res, 'Akun selisih opname disimpan', await service.setReasonAccounts(req.site.id, req.body.accounts))
);

module.exports.deleteOpname = catchAsync(async (req, res) => {
  await service.deleteOpname(req.params.opnameId, req.site.id, req.user.id);
  return ok(res, 'Draf opname dihapus', null);
});

module.exports.printOpnameReport = catchAsync(async (req, res) => {
  const { buffer, filename } = await printOpnameReport(req.params.opnameId, req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});
