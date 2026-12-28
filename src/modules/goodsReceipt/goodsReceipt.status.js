const mongoose = require('mongoose');
const { GoodsReceipt } = require('./goodsReceipt.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { BILL_STATUS, BILL_PAYABLE_STATUSES } = require('../purchaseBill/purchaseBill.constant');
const { ADVANCE_TYPE } = require('../paymentTerm/paymentTerm.constant');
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

// The PO identifies a zero-value physical CBD line even on an older partial receipt where advanceAmount is still 0.
const billingOrder = (site) => ({
  $lookup: {
    from: PurchaseOrder.collection.name,
    localField: 'purchaseOrder',
    foreignField: '_id',
    pipeline: [
      { $match: { site, deleted: false } },
      { $project: { 'termSnapshot.advanceType': 1, 'items._id': 1, 'items.amount': 1, 'items.billOnly': 1 } },
    ],
    as: 'billingOrder',
  },
});

const coveredByAdvance = {
  $let: {
    vars: {
      order: { $arrayElemAt: ['$billingOrder', 0] },
      orderItem: {
        $arrayElemAt: [
          {
            $filter: {
              input: { $ifNull: [{ $arrayElemAt: ['$billingOrder.items', 0] }, []] },
              as: 'orderItem',
              cond: { $eq: ['$$orderItem._id', '$$item.purchaseOrderItem'] },
            },
          },
          0,
        ],
      },
    },
    in: {
      $and: [
        { $eq: ['$$order.termSnapshot.advanceType', ADVANCE_TYPE.FULL] },
        { $eq: ['$$orderItem.amount', 0] },
        { $ne: ['$$orderItem.billOnly', true] },
        { $gt: [roundQty('$$item.receivedQty'), 0] },
        { $eq: [{ $ifNull: ['$$item.accrualAmount', 0] }, 0] },
        { $gte: [roundQty('$$item.billedQty'), roundQty('$$item.receivedQty')] },
      ],
    },
  },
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

const fullyCoveredByAdvance = {
  $let: {
    vars: { items: { $ifNull: ['$items', []] } },
    in: {
      $and: [
        { $gt: [{ $size: '$$items' }, 0] },
        { $allElementsTrue: [{ $map: { input: '$$items', as: 'item', in: coveredByAdvance } }] },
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
  billingOrder(site),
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
      coveredByAdvance: fullyCoveredByAdvance,
    },
  },
];

const receiptStatusFields = (displayStatus, advanceCovered = false) => ({
  displayStatus,
  statusLabel:
    displayStatus === GR_DISPLAY_STATUS.BILLED && advanceCovered
      ? 'Dicakup faktur uang muka'
      : GR_DISPLAY_STATUS_LABEL[displayStatus] || GR_STATUS_LABEL[displayStatus] || '',
  billingSource: displayStatus === GR_DISPLAY_STATUS.BILLED && advanceCovered ? 'ADVANCE_BILL' : null,
});

const receiptStatusFieldsOf = async (receipt, site) => {
  if (receipt.status !== GR_STATUS.POSTED) return receiptStatusFields(receipt.status);
  const siteId = new mongoose.Types.ObjectId(site);
  const [row] = await GoodsReceipt.aggregate([
    { $match: { _id: receipt._id, site: siteId, deleted: false } },
    ...receiptDisplayStatusStages(siteId),
  ]);
  return receiptStatusFields(row?.displayStatus || GR_DISPLAY_STATUS.UNBILLED, row?.coveredByAdvance);
};

const getUnbilledReceiptSummary = async (site, dateFilter = {}) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const [result] = await GoodsReceipt.aggregate([
    { $match: { site: siteId, deleted: false, status: GR_STATUS.POSTED, ...dateFilter } },
    verifiedReceiptBills(siteId),
    billingOrder(siteId),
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
