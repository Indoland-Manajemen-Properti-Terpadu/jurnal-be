const { isHeadAccount } = require('../account/account.hierarchy');
const { idOf } = require('./agingReport.calc');

/** What the reports read of an account; its running balance is not one of them. */
const ACCOUNT_FIELDS = ['accountNumber', 'name', 'category', 'isContra', 'headAccount', 'subAccount', 'level', 'deleted'];

/** Expand configuration roots; only leaf accounts will be posted into reconciliation. */
const expandAccountIds = (accounts, initial) => {
  const ids = new Set(initial.filter(Boolean).map(idOf));
  let previousSize;
  do {
    previousSize = ids.size;
    accounts.forEach((account) => {
      if (ids.has(idOf(account.headAccount))) ids.add(idOf(account));
      if (ids.has(idOf(account))) (account.subAccount || []).forEach((child) => ids.add(idOf(child)));
    });
  } while (ids.size > previousSize);
  return ids;
};

/** Resolve trade controls without trusting an incorrectly configured contact/document account. */
const selectAccounts = (kind, accounts, mappings, documents, contacts) => {
  const isAr = kind === 'receivable';
  const keys = isAr ? ['accounts_receivable', 'late_fee_receivable'] : ['accounts_payable'];
  const configured = mappings.filter((mapping) => keys.includes(mapping.key)).map((mapping) => mapping.account);
  const referenced = isAr
    ? documents.flatMap((doc) => (doc.items || []).map((item) => item.accountReceivable))
    : documents.map((doc) => doc.payableAccount);
  const contactAccounts = contacts.map((contact) =>
    isAr ? contact.mappingAccount?.arAccount : contact.mappingAccount?.apAccount
  );
  const info = [
    ['purchase_retention_payable', ['2-10151', '2-10160'], 'Hutang retensi (tidak termasuk umur)'],
    ['purchase_unbilled_payable', ['2-10150'], 'Barang diterima belum ditagih (tidak termasuk umur)'],
  ];
  const informational = info.map(([key, codes, label]) => {
    const roots = mappings.filter((mapping) => mapping.key === key).map((mapping) => mapping.account);
    // Include former default accounts as well, so historical balances do not disappear on remapping.
    const ids = expandAccountIds(accounts, [
      ...roots,
      ...accounts.filter((account) => codes.includes(account.accountNumber)).map((account) => account._id),
    ]);
    const leafAccounts = accounts.filter((account) => ids.has(idOf(account)) && !isHeadAccount(account));
    return {
      key,
      label,
      code: accounts.find((account) => idOf(account) === idOf(roots[0]))?.accountNumber || codes[0],
      ids: new Set(leafAccounts.map(idOf)),
      excludedIds: ids,
    };
  });
  const excluded = expandAccountIds(accounts, [
    ...mappings
      .filter((mapping) =>
        ['petty_cash_advance', 'petty_cash_employee_receivable', 'sales_unbilled_receivable'].includes(mapping.key)
      )
      .map((mapping) => mapping.account),
    ...accounts
      .filter((account) => /^(1-10110|1-10205|2-100\d{2})(?:[-.]|$)/.test(account.accountNumber))
      .map((account) => account._id),
  ]);
  informational.forEach(({ excludedIds }) => excludedIds.forEach((id) => excluded.add(id)));
  const legacy = accounts.filter((account) =>
    isAr
      ? /^1-1010\d(?:[-.]|$)/.test(account.accountNumber)
      : /^(2-20100|2-20200|2-10200)(?:[-.]|$)/.test(account.accountNumber)
  );
  const candidates = expandAccountIds(accounts, [...configured, ...referenced, ...contactAccounts, ...legacy.map(idOf)]);
  const category = isAr ? 'AR' : 'AP';
  const valid = (account) =>
    account.category?.categoryID === category &&
    !isHeadAccount(account) &&
    !accounts.some((child) => idOf(child.headAccount) === idOf(account)) &&
    !excluded.has(idOf(account));
  const selected = new Set(accounts.filter((account) => candidates.has(idOf(account)) && valid(account)).map(idOf));
  const rejectedAccounts = accounts.filter((account) => candidates.has(idOf(account)) && !valid(account));
  return { selected, informational, rejectedAccounts };
};
module.exports = { ACCOUNT_FIELDS, selectAccounts, expandAccountIds };
