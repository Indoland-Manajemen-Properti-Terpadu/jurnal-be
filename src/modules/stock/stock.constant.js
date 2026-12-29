/** `StockMovement.type`. A reversal has type `REVERSAL` and points to the movement it undoes (`reversalOf`). */
const MOVEMENT_TYPE = {
  RECEIPT: 'RECEIPT',
  PURCHASE_RETURN: 'PURCHASE_RETURN',
  SALE: 'SALE',
  TRANSFER_IN: 'TRANSFER_IN',
  TRANSFER_OUT: 'TRANSFER_OUT',
  ADJUSTMENT_IN: 'ADJUSTMENT_IN',
  ADJUSTMENT_OUT: 'ADJUSTMENT_OUT',
  // stok opname: the physical count found more (gain) or less (loss) than the books
  OPNAME_GAIN: 'OPNAME_GAIN',
  OPNAME_LOSS: 'OPNAME_LOSS',
  OPENING: 'OPENING',
  REVERSAL: 'REVERSAL',
};

/** Label of each movement type on the Mutasi Stok page. */
const MOVEMENT_LABEL = {
  RECEIPT: 'Penerimaan barang',
  PURCHASE_RETURN: 'Retur pembelian',
  SALE: 'Penjualan',
  TRANSFER_IN: 'Pindah masuk',
  TRANSFER_OUT: 'Pindah keluar',
  ADJUSTMENT_IN: 'Penyesuaian masuk',
  ADJUSTMENT_OUT: 'Penyesuaian keluar',
  OPNAME_GAIN: 'Penyesuaian opname (lebih)',
  OPNAME_LOSS: 'Penyesuaian opname (kurang)',
  OPENING: 'Saldo awal',
  REVERSAL: 'Pembatalan',
};

/** `StockMovement.sourceType` of the documents that move stock. */
const STOCK_SOURCE = {
  RECEIPT: 'GoodsReceipt',
  PURCHASE_RETURN: 'PurchaseReturn',
  TRANSFER: 'StockTransfer',
  OPNAME: 'StockOpname',
  OPENING: 'StockOpening',
};

/**
 * Status of a transfer document. A transfer waits for approval and moves stock only when it is approved; a rejected
 * or cancelled one never moved stock, a VOID one that was posted is undone with reversal movements.
 */
const TRANSFER_STATUS = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  POSTED: 'POSTED',
  REJECTED: 'REJECTED',
  VOID: 'VOID',
};

/** Status of a stock opname (see `opname.rules.js`). */
const OPNAME_STATUS = {
  DRAFT: 'draft',
  COUNTING: 'counting',
  PENDING_APPROVAL: 'pending_approval',
  POSTED: 'posted',
  CANCELLED: 'cancelled',
};

/** `sourceType` of the journals a posted opname creates. */
const OPNAME_JOURNAL_SOURCE = 'STOCK_OPNAME';

/** Decimals kept for quantities (same as the purchase documents) and for values. */
const QTY_PRECISION = 4;
const VALUE_PRECISION = 2;
/** Decimals kept for the average cost; the value is what the books use, the cost is for display. */
const COST_PRECISION = 4;

/** Machine readable reasons of a refused movement (`StockError.code`). */
const STOCK_ERROR = {
  INSUFFICIENT_STOCK: 'INSUFFICIENT_STOCK',
  NEGATIVE_VALUE: 'NEGATIVE_VALUE',
  INVALID_QUANTITY: 'INVALID_QUANTITY',
  BACKDATED: 'BACKDATED',
};

module.exports = {
  OPNAME_STATUS,
  OPNAME_JOURNAL_SOURCE,
  MOVEMENT_LABEL,
  STOCK_SOURCE,
  TRANSFER_STATUS,
  MOVEMENT_TYPE,
  QTY_PRECISION,
  VALUE_PRECISION,
  COST_PRECISION,
  STOCK_ERROR,
};
