const { APPROVAL_EVENT, approvalEvent } = require('../notification/approvalNotify.events');
const { BILL_TYPE, EXPENSE_STAGE } = require('./purchaseBill.constant');

const expenseApprovalEvent = (doc, changes) => {
  if (doc.type !== BILL_TYPE.EXPENSE) return null;
  const event = approvalEvent(changes);
  if (event) return event;
  if (changes.expenseStageModified && doc.expenseStage === EXPENSE_STAGE.RETURNED) return APPROVAL_EVENT.RETURNED;
  return null;
};

const expenseEventActor = (doc) => {
  const expenseLog = doc.expenseLog || [];
  const lastEvent = expenseLog[expenseLog.length - 1];
  return (lastEvent && lastEvent.by) || doc.rejectedBy || doc.createdBy || null;
};

module.exports = { expenseApprovalEvent, expenseEventActor };
