/** A receipt is posted when it is made: it has no journal and no stock, it only updates the PO. */
const GR_STATUS = {
  POSTED: 'POSTED',
  VOID: 'VOID',
};

module.exports = { GR_STATUS };
