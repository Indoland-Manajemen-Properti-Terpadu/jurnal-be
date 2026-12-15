const { roundMoney } = require('../../utils/money');
const { STATEMENT_ROW } = require('./profitLoss.calc');

const labels = {
  id: {
    title: 'Laporan Penghasilan Komprehensif',
    income: 'Pendapatan',
    expenses: 'Beban',
    incomeTotal: 'Total pendapatan',
    expensesTotal: 'Total beban',
    result: 'Surplus (defisit) periode berjalan',
    funds: { unrestricted: 'Tanpa pembatasan', restricted: 'Dengan pembatasan', total: 'Total' },
    code: 'Kode',
    account: 'Akun',
    change: 'Perubahan',
    versus: 'dibandingkan',
  },
  en: {
    title: 'Statement of Comprehensive Income',
    income: 'Income',
    expenses: 'Expenses',
    incomeTotal: 'Total income',
    expensesTotal: 'Total expenses',
    result: 'Surplus (deficit) for the period',
    funds: { unrestricted: 'Without restrictions', restricted: 'With restrictions', total: 'Total' },
    code: 'Code',
    account: 'Account',
    change: 'Change',
    versus: 'compared with',
  },
};

// Keep the original P&L amounts as the control total. Split each posting once, before rounding.
const fundPeriod = (report, totals, precision) => {
  const money = (value) => roundMoney(value, precision);
  const split = (total, restricted) => ({
    unrestricted: money(money(total) - money(restricted)),
    restricted: money(restricted),
    total: money(total),
  });
  const income = { accounts: [], total: 0, restricted: 0 };
  const expenses = { accounts: [], total: 0, restricted: 0 };
  let active = false;
  report.sections.forEach((section) => {
    const group = ['revenue', 'otherIncome'].includes(section.key) ? income : expenses;
    group.total += section.total;
    section.accounts.forEach(({ account, balance }) => {
      const posting = totals.get(String(account.id)) || {};
      const reserve = account.accountNumber === '4-20012';
      const debit = (reserve ? posting.debit : posting.restrictedDebit) || 0;
      const credit = (reserve ? posting.credit : posting.restrictedCredit) || 0;
      if (debit || credit) active = true;
      const restricted = account.category.isDebit === false ? credit - debit : debit - credit;
      group.restricted += restricted;
      group.accounts.push({
        id: String(account.id),
        code: account.accountNumber,
        label: account.name,
        category: section.key,
        values: split(balance, restricted),
      });
    });
  });
  return {
    active,
    income: { accounts: income.accounts, values: split(income.total, income.restricted) },
    expenses: { accounts: expenses.accounts, values: split(expenses.total, expenses.restricted) },
    result: split(report.summary.profitAfterTax, income.restricted - expenses.restricted),
  };
};

const buildFunds = (current, compare, reserveBalance, lang, precision) => {
  const copy = labels[lang] || labels.id;
  const rows = [];
  const append = (type, label, values, previous, account = {}) => {
    const changes = {};
    if (compare)
      Object.keys(copy.funds).forEach((key) => {
        const base = previous[key];
        const change = roundMoney(values[key] - base, precision);
        changes[key] = { base, change, percent: base ? change / Math.abs(base) : null };
      });
    rows.push({ type, label, ...account, values, changes });
  };
  ['income', 'expenses'].forEach((key) => {
    const group = current[key];
    const other = compare && compare[key];
    rows.push({ type: STATEMENT_ROW.SECTION, label: copy[key] });
    const previous = new Map((other ? other.accounts : []).map((item) => [item.id, item]));
    const accounts = new Map(group.accounts.map((item) => [item.id, item]));
    const zero = { total: 0, restricted: 0, unrestricted: 0 };
    const union = new Map([...previous, ...accounts]);
    Array.from(union.values())
      .sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }))
      .forEach(({ id, code, label, category }) => {
        append(
          STATEMENT_ROW.ACCOUNT,
          label,
          (accounts.get(id) || {}).values || zero,
          (previous.get(id) || {}).values || zero,
          { id, code, category }
        );
      });
    append(STATEMENT_ROW.TOTAL, copy[`${key}Total`], group.values, other && other.values);
  });
  append(STATEMENT_ROW.GRAND, copy.result, current.result, compare && compare.result);
  return { copy, rows, split: Boolean(reserveBalance || current.active || (compare && compare.active)) };
};

const fundLayout = (report, { mode, hideZero, fund }) => {
  const { copy, rows, split } = report.funds;
  const { current, compare } = report.statement;
  const key = compare && split && ['restricted', 'unrestricted'].includes(fund) ? fund : 'total';
  const columns = [copy.code, copy.account];
  const three = !compare && split;
  if (compare) columns.push(current.label, compare.label, copy.change, '%');
  else if (three) columns.push(...Object.values(copy.funds));
  else columns.push(copy.funds.total);
  const period = compare
    ? `${split ? `${copy.funds[key]} · ` : ''}${current.label} ${copy.versus} ${compare.label}`
    : current.label;
  return {
    columns,
    heading: [report.companyName || '', copy.title, period],
    rows: rows
      .filter((row) => {
        if (row.type !== STATEMENT_ROW.ACCOUNT) return true;
        if (mode === 'ringkas') return false;
        if (!hideZero) return true;
        if (three) return Object.values(row.values).some(Boolean);
        return row.values[key] || (compare && row.changes[key].base);
      })
      .map((row) => {
        if (!row.values) return row;
        const diff = row.changes[key] || {};
        return {
          ...row,
          amount: row.values[key],
          compare: diff.base,
          change: diff.change,
          percent: diff.percent,
          amounts: three ? [row.values.unrestricted, row.values.restricted, row.values.total] : null,
        };
      }),
  };
};

module.exports = { fundPeriod, buildFunds, fundLayout };
