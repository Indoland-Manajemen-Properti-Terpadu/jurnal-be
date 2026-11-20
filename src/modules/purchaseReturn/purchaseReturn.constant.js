/** A return is posted (journal made) by someone other than its maker when separation of duties is on. */
const RETURN_STATUS = {
  DRAFT: 'DRAFT',
  POSTED: 'POSTED',
  VOID: 'VOID',
};

const RETURN_STATUS_LABEL = {
  [RETURN_STATUS.DRAFT]: 'Draf',
  [RETURN_STATUS.POSTED]: 'Diposting',
  [RETURN_STATUS.VOID]: 'Dibatalkan',
};

/**
 * How a return is settled:
 *   DEDUCT  takes it off what the bill still owes (what the bill cannot take stays as credit);
 *   CREDIT  keeps all of it as vendor credit for later bills;
 *   REFUND  the vendor pays it back: kept as credit until the refund is recorded.
 */
const RETURN_SETTLEMENT = {
  DEDUCT: 'DEDUCT',
  CREDIT: 'CREDIT',
  REFUND: 'REFUND',
};

const RETURN_SETTLEMENT_LABEL = {
  [RETURN_SETTLEMENT.DEDUCT]: 'Potong hutang faktur',
  [RETURN_SETTLEMENT.CREDIT]: 'Kredit vendor',
  [RETURN_SETTLEMENT.REFUND]: 'Refund dari vendor',
};

module.exports = { RETURN_STATUS, RETURN_STATUS_LABEL, RETURN_SETTLEMENT, RETURN_SETTLEMENT_LABEL };
