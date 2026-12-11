const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { PaymentTerm } = require('./paymentTerm.model');

const INACTIVE_TERM_MESSAGE = 'Syarat pembayaran sudah nonaktif, pilih syarat pembayaran lain';

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * A payment term turned off cannot be picked again on a sales document; the term a document already holds stays valid.
 * @param {string|ObjectId} termId term the request sends
 * @param {string|ObjectId} site
 * @param {string|ObjectId|Object} [currentTermId] term the stored document holds (on update)
 */
const assertActivePaymentTerm = async (termId, site, currentTermId) => {
  if (!termId || String(idOf(termId)) === String(idOf(currentTermId) || '')) return;
  const term = await PaymentTerm.findOne({ _id: idOf(termId), site }, 'isActive');
  if (!term) throw new ApiError(httpStatus.BAD_REQUEST, 'Syarat pembayaran tidak ditemukan');
  if (term.isActive === false) throw new ApiError(httpStatus.BAD_REQUEST, INACTIVE_TERM_MESSAGE);
};

module.exports = { assertActivePaymentTerm, INACTIVE_TERM_MESSAGE };
