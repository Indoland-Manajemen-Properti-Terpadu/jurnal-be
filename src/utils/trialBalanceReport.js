const beginningBalanceDebit = (jtds, acc) => {
  const debit = jtds
    .filter((d) => d.account.id === acc.id && d.transactionType === 'OPENING_BALANCE')
    .reduce((a, b) => {
      a = 0;
      let type = b.account.category.isDebit;
      if (b.account.isContra) {
        type = !type;
      }

      if (type) {
        a += b.debit || 0;
      } else {
        a -= b.credit || 0;
      }
      return a;
    }, 0);

  return debit;
};

const beginningBalanceCredit = (jtds, acc) => {
  const credit = jtds
    .filter((d) => d.account.id === acc.id && d.transactionType === 'OPENING_BALANCE')
    .reduce((a, b) => {
      a = 0;
      let type = !b.account.category.isDebit;
      if (b.account.isContra) {
        type = !type;
      }

      if (type) {
        a += b.debit || 0;
      } else {
        a -= b.credit || 0;
      }
      return a;
    }, 0);

  return credit;
};

const changesBalanceDebit = (jtds, acc) => {
  const debit = jtds
    .filter((d) => d.account.id === acc.id && !d.transactionType === 'OPENING_BALANCE' && d.debit)
    .reduce((a, b) => a + b.debit || 0, 0);
  return debit;
};

const changesBalanceCredit = (jtds, acc) => {
  const credit = jtds
    .filter((d) => d.account.id === acc.id && !d.transactionType === 'OPENING_BALANCE' && d.credit)
    .reduce((a, b) => a + b.credit || 0, 0);
  return credit;
};

const endingBalanceDebit = (beginningBalance, changesBalanceDebit, changesBalanceCredit) => {
  return beginningBalance + changesBalanceDebit - changesBalanceCredit;
};

const endingBalanceCredit = (beginningBalance, changesBalanceDebit, changesBalanceCredit) => {
  return beginningBalance + changesBalanceCredit - changesBalanceDebit;
};

module.exports = {
  beginningBalanceDebit,
  beginningBalanceCredit,
  changesBalanceDebit,
  changesBalanceCredit,
  endingBalanceDebit,
  endingBalanceCredit,
};
