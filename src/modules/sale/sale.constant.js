/**
 * Sale status constants
 */
const SALE_STATUS = {
  DRAFT: 'DRAFT',
  SENT: 'SENT',
  PARTIAL_PAID: 'PARTIAL_PAID',
  PAID: 'PAID',
  OVERDUE: 'OVERDUE',
  VOID: 'VOID',
};

const DISCOUNT_TYPE = {
  PERCENTAGE: 'percentage',
  NOMINAL: 'nominal',
};

module.exports = { SALE_STATUS, DISCOUNT_TYPE };
