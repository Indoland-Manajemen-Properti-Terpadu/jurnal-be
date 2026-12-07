const mongoose = require('mongoose');
const { GoodsReceipt } = require('./goodsReceipt.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { BILL_STATUS, BILL_PAYABLE_STATUSES } = require('../purchaseBill/purchaseBill.constant');
const { GR_STATUS, GR_DISPLAY_STATUS, GR_DISPLAY_STATUS_LABEL, GR_STATUS_LABEL } = require('./goodsReceipt.constant');

// Compare quantities in units of 0.0001, using the same half-up rounding as purchase quantities.
const roundQty = (value) => {
  const adjusted = { $add: [{ $ifNull: [value, 0] }, Number.EPSILON] };
  return { $floor: { $add: [{ $multiply: [adjusted, 10000] }, 0.5] } };
};

const verifiedQuantityForItem = {
  $sum: {
    $map: {
      input: '$verifiedBillLines',
      as: 'line',
      in: { $cond: [{ $eq: ['$$line._id', '$$item._id'] }, '$$line.quantity', 0] },
    },
  },
};

// A fully prepaid CBD line has already been invoiced on the PO. Its physical receipt line has no
// second bill: posting the receipt transfers the paid advance to inventory and marks its quantity billed.
const coveredByAdvance = {
  $and: [
    { $gt: [{ $ifNull: ['$$item.advanceAmount', 0] }, 0] },
    { $eq: [{ $ifNull: ['$$item.accrualAmount', 0] }, 0] },
    { $gte: [roundQty('$$item.billedQty'), roundQty('$$item.receivedQty')] },
  ],
};

const fullyBilled = {
  $let: {
    vars: { items: { $ifNull: ['$items', []] } },
    in: {
      $and: [
        { $gt: [{ $size: '$$items' }, 0] },
        {
          $allElementsTrue: [
            {
              $map: {
                input: '$$items',
                as: 'item',
                in: {
                  $or: [coveredByAdvance, { $gte: [roundQty(verifiedQuantityForItem), roundQty('$$item.receivedQty')] }],
                },
              },
            },
          ],
        },
      ],
    },
  },
};

const verifiedReceiptBills = (site) => ({
  $lookup: {
    from: PurchaseBill.collection.name,
    localField: '_id',
    foreignField: 'goodsReceipts',
    let: { receipt: '$_id' },
    pipeline: [
      { $match: { site, deleted: false, status: { $in: [...BILL_PAYABLE_STATUSES, BILL_STATUS.PAID] } } },
      { $unwind: '$items' },
      { $match: { $expr: { $eq: ['$items.goodsReceipt', '$$receipt'] } } },
      { $group: { _id: '$items.goodsReceiptItem', quantity: { $sum: '$items.quantity' } } },
    ],
    as: 'verifiedBillLines',
  },
});

const receiptDisplayStatusStages = (site, additionalFields = {}) => [
  verifiedReceiptBills(site),
  {
    $project: {
      ...additionalFields,
      displayStatus: {
        $cond: [
          { $ne: ['$status', GR_STATUS.POSTED] },
          '$status',
          { $cond: [fullyBilled, GR_DISPLAY_STATUS.BILLED, GR_DISPLAY_STATUS.UNBILLED] },
        ],
      },
    },
  },
];

const receiptStatusFields = (displayStatus) => ({
  displayStatus,
  statusLabel: GR_DISPLAY_STATUS_LABEL[displayStatus] || GR_STATUS_LABEL[displayStatus] || '',
});

const receiptStatusFieldsOf = async (receipt, site) => {
  if (receipt.status !== GR_STATUS.POSTED) return receiptStatusFields(receipt.status);
  const siteId = new mongoose.Types.ObjectId(site);
  const [row] = await GoodsReceipt.aggregate([
    { $match: { _id: receipt._id, site: siteId, deleted: false } },
    ...receiptDisplayStatusStages(siteId),
  ]);
  return receiptStatusFields(row?.displayStatus || GR_DISPLAY_STATUS.UNBILLED);
};

const getUnbilledReceiptSummary = async (site) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const [result] = await GoodsReceipt.aggregate([
    { $match: { site: siteId, deleted: false, status: GR_STATUS.POSTED } },
    verifiedReceiptBills(siteId),
    {
      $project: {
        openLines: {
          $filter: {
            input: {
              $map: {
                input: { $ifNull: ['$items', []] },
                as: 'item',
                in: {
                  remaining: { $subtract: [roundQty('$$item.receivedQty'), roundQty(verifiedQuantityForItem)] },
                  received: roundQty('$$item.receivedQty'),
                  amount: { $ifNull: ['$$item.accrualAmount', 0] },
                  coveredByAdvance,
                },
              },
            },
            as: 'line',
            cond: { $and: [{ $gt: ['$$line.remaining', 0] }, { $not: '$$line.coveredByAdvance' }] },
          },
        },
      },
    },
    { $match: { 'openLines.0': { $exists: true } } },
    {
      $project: {
        amount: {
          $sum: {
            $map: {
              input: '$openLines',
              as: 'line',
              in: { $multiply: ['$$line.amount', { $divide: ['$$line.remaining', '$$line.received'] }] },
            },
          },
        },
      },
    },
    { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } },
    { $project: { _id: 0 } },
  ]);
  return result || { count: 0, amount: 0 };
};

module.exports = {
  roundQty,
  receiptDisplayStatusStages,
  receiptStatusFields,
  receiptStatusFieldsOf,
  getUnbilledReceiptSummary,
};
