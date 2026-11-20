/** `StockMovement.type`. A reversal has type `REVERSAL` and points to the movement it undoes (`reversalOf`). */
const MOVEMENT_TYPE = {
  RECEIPT: 'RECEIPT',
  PURCHASE_RETURN: 'PURCHASE_RETURN',
  SALE: 'SALE',
  TRANSFER_IN: 'TRANSFER_IN',
  TRANSFER_OUT: 'TRANSFER_OUT',
  ADJUSTMENT_IN: 'ADJUSTMENT_IN',
  ADJUSTMENT_OUT: 'ADJUSTMENT_OUT',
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
  OPENING: 'Saldo awal',
  REVERSAL: 'Pembatalan',
};

/** `StockMovement.sourceType` of the documents that move stock. */
const STOCK_SOURCE = { RECEIPT: 'GoodsReceipt', TRANSFER: 'StockTransfer' };

/** Status of a transfer document. */
const TRANSFER_STATUS = { POSTED: 'POSTED', VOID: 'VOID' };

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
  MOVEMENT_LABEL,
  STOCK_SOURCE,
  TRANSFER_STATUS,
  MOVEMENT_TYPE,
  QTY_PRECISION,
  VALUE_PRECISION,
  COST_PRECISION,
  STOCK_ERROR,
};
