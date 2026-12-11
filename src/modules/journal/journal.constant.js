module.exports.FILE_UPLOAD_FIELD = 'attachments';
module.exports.LIMIT_FILE_UPLOAD = 10;

// Types a user may pick when recording a manual journal (Catat Transaksi form)
module.exports.MANUAL_TRANSACTION_TYPES = ['DEFAULT', 'TRANSFER_MONEY', 'RECEIVE_MONEY', 'SEND_MONEY'];
// Every stored type; OPENING_BALANCE, EXPENSE and CLOSING are set by the system only
module.exports.TRANSACTION_TYPES = [
  'DEFAULT',
  'OPENING_BALANCE',
  'EXPENSE',
  'CLOSING',
  'TRANSFER_MONEY',
  'RECEIVE_MONEY',
  'SEND_MONEY',
];
