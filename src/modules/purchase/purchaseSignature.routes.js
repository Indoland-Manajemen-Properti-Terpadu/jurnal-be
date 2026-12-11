const express = require('express');
const httpStatus = require('http-status');
const config = require('../../config/config');
const ApiResponse = require('../../utils/ApiResponse');
const catchAsync = require('../../utils/catchAsync');
const { readProof } = require('./purchase.signatureProof');
const { signatureDocumentStatus } = require('./purchase.signatureStatus');

const router = express.Router();

// A signed, encrypted QR link grants read access to this one approval record only.
router.get(
  '/:token',
  catchAsync(async (req, res) => {
    const proof = readProof(req.params.token, config.jwt.secret);
    if (!proof)
      return res
        .status(httpStatus.NOT_FOUND)
        .send({ code: httpStatus.NOT_FOUND, message: 'Verifikasi tanda tangan tidak ditemukan' });
    const { document, ...signature } = proof;
    const documentStatus = await signatureDocumentStatus(document, signature.number);
    return ApiResponse.success(res, httpStatus.OK, 'Tanda tangan terverifikasi', { ...signature, ...documentStatus });
  })
);

module.exports = router;
