const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { StockOpname } = require('./stockOpname.model');
const { FROZEN_STATUSES } = require('./opname.rules');
const { Warehouse } = require('../warehouse/warehouse.model');

/**
 * The opname that freezes a warehouse (counting or waiting for approval), or null. One function for every document
 * that moves stock, so the rule is not written again in each of them (O4).
 * @returns {Promise<{id: string, number: string, status: string}|null>}
 */
const frozenBy = async (site, warehouse, session = null) => {
  const opname = await StockOpname.findOne({ site, warehouse, status: { $in: FROZEN_STATUSES } })
    .select('number status')
    .session(session)
    .lean();
  return opname ? { id: String(opname._id), number: opname.number, status: opname.status } : null;
};

/**
 * Refuse a stock movement in a warehouse that is being counted. The books were frozen when the count started, so a
 * movement now would turn into a wrong difference.
 * @throws {ApiError} 409 with the opname in `data.opname`
 */
const assertNotFrozen = async (site, warehouse, session = null) => {
  const opname = await frozenBy(site, warehouse, session);
  if (!opname) return;
  const doc = await Warehouse.findOne({ _id: warehouse }).select('name').lean();
  throw new ApiError(
    httpStatus.CONFLICT,
    `${doc ? doc.name : 'Gudang'} sedang diopname (${opname.number}). Selesaikan atau batalkan opname dulu`,
    { opname: { id: opname.id, number: opname.number } }
  );
};

module.exports = { frozenBy, assertNotFrozen };
