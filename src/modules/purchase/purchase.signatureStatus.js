const mongoose = require('mongoose');
const { PR_STATUS, PR_STATUS_LABEL, PROCUREMENT_STATUS } = require('../purchaseRequest/purchaseRequest.constant');
const { PO_STATUS, orderStatusLabelOf } = require('../purchaseOrder/purchaseOrder.constant');
const { GR_STATUS, GR_STATUS_LABEL } = require('../goodsReceipt/goodsReceipt.constant');
const { PAYMENT_REQUEST_STATUS, PAYMENT_REQUEST_STATUS_LABEL } = require('../purchasePayment/paymentRequest.constant');
const { PAYMENT_STATUS, paymentStatusLabelOf } = require('../purchasePayment/purchasePayment.constant');

const statusOf = (model, doc) => {
  if (model === 'PurchaseRequest') {
    if (doc.status === PR_STATUS.CANCELLED) {
      return {
        documentStatus: 'CANCELLED',
        documentStatusLabel: 'Dibatalkan',
        documentWarning: 'Dokumen ini telah dibatalkan',
      };
    }
    if (doc.procurement && doc.procurement.status === PROCUREMENT_STATUS.REJECTED) {
      return {
        documentStatus: 'REJECTED',
        documentStatusLabel: 'Pengadaan ditolak',
        documentWarning: 'Pengadaan pada dokumen ini ditolak',
      };
    }
    return {
      documentStatus: doc.status,
      documentStatusLabel: PR_STATUS_LABEL[doc.status] || doc.status,
      documentWarning: null,
    };
  }
  if (model === 'PurchaseOrder') {
    let warning = null;
    if (doc.status === PO_STATUS.VOID) warning = 'Dokumen ini telah dibatalkan';
    if (doc.status === PO_STATUS.REJECTED) warning = 'Pesanan ini ditolak';
    return {
      documentStatus: doc.status,
      documentStatusLabel: orderStatusLabelOf(doc.status, doc.isService),
      documentWarning: warning,
    };
  }
  if (model === 'GoodsReceipt') {
    return {
      documentStatus: doc.status,
      documentStatusLabel: GR_STATUS_LABEL[doc.status] || doc.status,
      documentWarning: doc.status === GR_STATUS.VOID ? 'Dokumen ini telah dibatalkan' : null,
    };
  }
  if (model === 'PurchasePaymentRequest') {
    let warning = null;
    if (doc.status === PAYMENT_REQUEST_STATUS.CANCELLED) warning = 'Dokumen ini telah dibatalkan';
    if (doc.status === PAYMENT_REQUEST_STATUS.REJECTED) warning = 'Pengajuan pembayaran ini ditolak';
    return {
      documentStatus: doc.status,
      documentStatusLabel: PAYMENT_REQUEST_STATUS_LABEL[doc.status] || doc.status,
      documentWarning: warning,
    };
  }
  if (model === 'PurchasePayment') {
    let warning = null;
    if (doc.status === PAYMENT_STATUS.VOID) warning = 'Voucher ini telah dibatalkan';
    if (doc.status === PAYMENT_STATUS.REJECTED) warning = 'Voucher ini ditolak';
    return {
      documentStatus: doc.status,
      documentStatusLabel: paymentStatusLabelOf(doc),
      documentWarning: warning,
    };
  }
  return null;
};

const modelFromNumber = (number) => {
  if (/^FPPBJ\//.test(number)) return 'PurchaseRequest';
  if (/^(PO|SPK)\//.test(number)) return 'PurchaseOrder';
  if (/^(FPB|BAPP)\//.test(number)) return 'GoodsReceipt';
  if (/^PR\//.test(number)) return 'PurchasePaymentRequest';
  if (/^PV\//.test(number)) return 'PurchasePayment';
  return null;
};

const signatureDocumentStatus = async (document, number) => {
  const model = document && document.model ? document.model : modelFromNumber(number);
  if (!['PurchaseRequest', 'PurchaseOrder', 'GoodsReceipt', 'PurchasePaymentRequest', 'PurchasePayment'].includes(model))
    return null;
  const Model = mongoose.models[model];
  if (!Model) return null;
  let doc;
  if (document && document.id && mongoose.Types.ObjectId.isValid(document.id)) {
    doc = await Model.findOne({ _id: document.id })
      .setOptions({ autopopulate: false })
      .select('status procurement.status isService approvalRequired')
      .lean();
  } else if (!document && number) {
    // Older QR tokens identify only the document number. Use it only when the match is unambiguous across sites.
    const matches = await Model.find({ transactionNumber: number })
      .setOptions({ autopopulate: false })
      .select('status procurement.status isService approvalRequired')
      .limit(2)
      .lean();
    if (matches.length !== 1) return null;
    [doc] = matches;
  } else {
    return null;
  }
  return doc
    ? statusOf(model, doc)
    : {
        documentStatus: 'NOT_FOUND',
        documentStatusLabel: 'Tidak ditemukan',
        documentWarning: 'Dokumen sumber tidak tersedia',
      };
};

module.exports = { statusOf, signatureDocumentStatus };
