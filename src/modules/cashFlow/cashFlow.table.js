const moment = require('moment');
const { roundMoney } = require('../../utils/money');
const { GROUPS } = require('./cashFlow.mapping');
const { indirectDefinitions, RAW } = require('./cashFlow.statement');

const labelOf = (value) =>
  value.label ||
  [value.startDate, value.endDate]
    .map((d) => moment(d).toDate().toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }))
    .join(' – ');
const periodsOf = (report) => report.months || report.years || (report.compare ? [report, report.compare] : [report]);
const column = (value, key) => ({ key, label: labelOf(value), startDate: value.startDate, endDate: value.endDate });
const sections = [
  ['operating', 'Operasi'],
  ['investing', 'Investasi'],
  ['financing', 'Pendanaan'],
];

/** Align both the grouped and account views by stable keys, computing changes before currency rounding. */
const buildTable = (report) => {
  const periods = periodsOf(report);
  const split = !!(report.months || report.years);
  const sources = split ? [...periods, report] : periods;
  const columns = periods.map((value, i) => column(value, value.key || (i ? 'compare' : 'current')));
  if (split) columns.push({ key: 'total', label: 'Total' });
  if (report.compare) columns.push({ key: 'change', label: 'Perubahan' }, { key: 'changePercent', label: '%' });
  const rows = [];
  const round = (value) => roundMoney(value, report.precision);
  const append = (kind, key, name, amounts, extra = {}) => {
    const values = amounts.map(round);
    if (report.compare) {
      const delta = amounts[0] - amounts[1];
      values.push(round(delta), values[1] ? Math.round((delta / Math.abs(amounts[1])) * 100) : null);
    }
    rows.push({ kind, key, name, values, ...extra });
  };
  const amountOf = (line) => line?.[RAW] ?? line?.amount ?? 0;
  const accounts = (parent, lists) => {
    if (report.detail !== 'detailed') return;
    const all = new Map(lists.flat().map((account) => [account.id, account]));
    const byPeriod = lists.map((list) => new Map(list.map((acc) => [acc.id, acc])));
    [...all.values()]
      .sort((a, b) => String(a.accountNumber).localeCompare(String(b.accountNumber)))
      .forEach((account) => {
        const amounts = byPeriod.map((map) => amountOf(map.get(account.id)));
        if (report.showZero || amounts.some((value) => round(value)))
          append('account', `${parent}.${account.id}`, account.name, amounts, {
            parent,
            accountId: account.id,
            code: account.accountNumber,
          });
      });
  };
  const totals = (key, name, kind = 'subtotal', optional = false) => {
    const amounts = sources.map(
      (value) => value[RAW]?.[key] ?? value.operating[key] ?? value[key]?.total ?? value[key] ?? 0
    );
    if (!optional || report.showZero || amounts.some((v) => round(v))) append(kind, key, name, amounts);
  };
  sections.forEach(([section, title], index) => {
    rows.push({
      kind: 'section',
      key: `${section}Header`,
      name: `${String.fromCharCode(65 + index)}. Arus Kas dari Aktivitas ${title}`,
      values: columns.map(() => null),
    });
    const indirect = section === 'operating' && report.method === 'indirect';
    if (indirect) {
      totals('profitBeforeTax', 'Laba (rugi) sebelum pajak', 'line');
      accounts(
        'profitBeforeTax',
        sources.map((value) => value.operating.profitAccounts || [])
      );
    }
    const definitions = indirect
      ? indirectDefinitions.map(([key, label]) => ({ key, label }))
      : GROUPS.filter((group) => group.section === section);
    const maps = sources.map(
      (value) => new Map((indirect ? value[section].lines : value[section].groups).map((line) => [line.key, line]))
    );
    definitions.forEach(({ key, label }) => {
      if (indirect && key === 'receivable') totals('beforeWorkingCapital', 'Kas sebelum perubahan modal kerja');
      if (indirect && key === 'incomeTaxPaid') totals('generated', 'Kas yang dihasilkan operasi');
      const lines = maps.map((map) => map.get(key));
      const amounts = lines.map(amountOf);
      const lists = lines.map((line) => line?.accounts || []);
      if (!report.showZero && !amounts.some((value) => round(value)) && !lists.flat().some((account) => account.amount))
        return;
      append('line', key, label, amounts);
      accounts(key, lists);
    });
    totals(section, `Kas bersih dari aktivitas ${title.toLowerCase()}`);
  });
  totals('transitChange', 'Perubahan Ayat Silang Bank', 'line', true);
  totals('netChange', 'Kenaikan (penurunan) bersih kas dan setara kas');
  totals('opening', 'Kas dan setara kas awal periode', 'line');
  totals('exchangeEffect', 'Pengaruh perubahan kurs', 'line', true);
  totals('closing', 'Kas dan setara kas akhir periode', 'total');
  return { columns, rows };
};

/** Flatten only the selected columns. The total column must never repeat the same journals. */
const detailRows = (report, { lineKey, accountId } = {}) => {
  const result = [];
  periodsOf(report).forEach((value) => {
    const append = (key, label, entries = [], group) => {
      if (lineKey && lineKey !== key && lineKey !== group) return;
      entries
        .filter((entry) => !accountId || entry.account?.id === accountId)
        .forEach((entry) => {
          result.push({ period: labelOf(value), key, group, label, ...entry });
        });
    };
    append('profitBeforeTax', 'Laba (rugi) sebelum pajak', value.operating.profitTransactions);
    sections.forEach(([section]) =>
      value[section].lines.forEach((line) => append(line.key, line.label, line.transactions, line.group))
    );
    append('transitChange', 'Perubahan Ayat Silang Bank', value.transitTransactions);
    append('exchangeEffect', 'Pengaruh perubahan kurs', value.exchangeTransactions);
  });
  return result;
};

module.exports = { buildTable, periodsOf, labelOf, detailRows };
