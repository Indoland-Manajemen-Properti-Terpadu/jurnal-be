/**
 * Flat rows of the balance sheet for the exports (PDF, Excel, CSV), so all of them show the same lines.
 * Pure (no mongoose). The input is the report of `balanceSheetService.getBalanceSheet`.
 */
const { GROUP, OVERDRAFT_CATEGORY_NAME } = require('./balanceSheet.calc');
const { formatDateId } = require('../../utils/formatDateId');

const ROW = {
  SECTION: 'section',
  GROUP: 'group',
  CATEGORY: 'category',
  HEAD: 'head',
  ACCOUNT: 'account',
  TOTAL: 'total',
  GRAND: 'grand',
  BLANK: 'blank',
  WARNING: 'warning',
};

const rangeLabel = (startDate, endDate) => `${formatDateId(startDate)} s.d. ${formatDateId(endDate)}`;

/** Heading line under the title: `1 Okt 2026 s.d. 31 Okt 2026 dibandingkan 1 Sep 2026 s.d. 30 Sep 2026`. */
const periodLabel = (report) =>
  report.comparison
    ? `${rangeLabel(report.startDate, report.endDate)} dibandingkan ${rangeLabel(
        report.comparison.startDate,
        report.comparison.endDate
      )}`
    : rangeLabel(report.startDate, report.endDate);

/** Amount columns: the report date, with a comparison also the comparison date, the change and its percentage. */
const columnsOf = (report) => {
  const columns = [{ key: 'balance', title: formatDateId(report.endDate) }];
  if (report.comparison) {
    columns.push(
      { key: 'compareBalance', title: formatDateId(report.comparison.endDate) },
      { key: 'change', title: 'Perubahan' },
      { key: 'changePercent', title: '%' }
    );
  }
  return columns;
};

/** `+103%`, `-202%`, `0%`; empty when there is nothing to compare with. */
const formatPercent = (value) => {
  if (value === null || value === undefined) return '';
  const rounded = Math.round(value);
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
};

/** Note under the table. */
const footerNote = (report, exportedAt = null) => {
  const parts = [
    `Dihitung dari ${report.journalCount} jurnal sampai ${formatDateId(report.endDate)}.`,
    report.negativeFormat === 'minus' ? 'Angka bertanda minus berarti negatif.' : 'Angka dalam kurung berarti minus.',
  ];
  const hasOverdraft = [...report.liabilities, ...report.categories].some((item) => item.reclassified);
  if (hasOverdraft)
    parts.push(`Rekening bank bersaldo minus disajikan sebagai ${OVERDRAFT_CATEGORY_NAME} (liabilitas jangka pendek).`);
  if (exportedAt) parts.push(`Diekspor ${formatDateId(exportedAt)}.`);
  return parts.join(' ');
};

const amountsOf = (item) => ({
  balance: item.balance,
  compareBalance: item.compareBalance,
  change: item.change,
  changePercent: item.changePercent,
});

const GROUP_TITLE = {
  [GROUP.CURRENT_ASSETS]: 'Aset lancar',
  [GROUP.NON_CURRENT_ASSETS]: 'Aset tidak lancar',
  [GROUP.DEPRECIATION]: 'Depresiasi & amortisasi',
  [GROUP.CURRENT_LIABILITIES]: 'Jangka pendek',
  [GROUP.LONG_TERM_LIABILITIES]: 'Jangka panjang',
};

/** Rows of the accounts of one group, nested under their head accounts. */
const accountRows = (lines, headById) => {
  const rows = [];
  const emitted = new Set();
  lines.forEach((line) => {
    const heads = (line.headPath || []).filter((head) => headById.has(String(head.accountId)));
    heads.forEach((head, index) => {
      const key = String(head.accountId);
      if (emitted.has(key)) return;
      emitted.add(key);
      const total = headById.get(key);
      rows.push({
        type: ROW.HEAD,
        depth: index,
        code: head.accountNumber,
        label: head.accountName,
        amounts: amountsOf(total),
      });
    });
    rows.push({
      type: ROW.ACCOUNT,
      depth: heads.length,
      code: line.accountNumber || '',
      label: line.accountName,
      amounts: amountsOf(line),
    });
  });
  return rows;
};

/**
 * @param {Object} report result of `getBalanceSheet`
 * @returns {Array<{type: string, depth: number, code: string, label: string, amounts: Object|null}>}
 */
const buildRows = (report) => {
  const { totals } = report;
  const lines = [
    ...report.assets.currentAssets,
    ...report.assets.nonCurrentAssets,
    ...report.assets.depreciationAmortization,
    ...report.liabilities,
    ...report.equity,
  ];
  const headById = new Map(report.headAccounts.map((head) => [String(head.accountId), head]));
  const groupBody = (group) => {
    if (report.filters.summary) {
      return report.categories
        .filter((category) => category.group === group)
        .map((category) => ({
          type: ROW.CATEGORY,
          depth: 1,
          code: '',
          label: category.categoryName || category.categoryId,
          amounts: amountsOf(category),
        }));
    }
    return accountRows(
      lines.filter((line) => line.group === group),
      headById
    );
  };

  const rows = [];
  const addGroups = (groups) =>
    groups.forEach(({ group, total }) => {
      const body = groupBody(group);
      if (body.length === 0 && total.balance === 0 && !total.compareBalance) return;
      rows.push({ type: ROW.GROUP, depth: 0, code: '', label: GROUP_TITLE[group], amounts: amountsOf(total) });
      rows.push(...body);
    });

  rows.push({ type: ROW.SECTION, depth: 0, code: '', label: 'Aset (Aktiva)', amounts: null });
  addGroups([
    { group: GROUP.CURRENT_ASSETS, total: totals.currentAssets },
    { group: GROUP.NON_CURRENT_ASSETS, total: totals.nonCurrentAssets },
    { group: GROUP.DEPRECIATION, total: totals.depreciationAmortization },
  ]);
  rows.push({ type: ROW.TOTAL, depth: 0, code: '', label: 'Total aset', amounts: amountsOf(totals.assets) });
  rows.push({ type: ROW.BLANK });

  rows.push({ type: ROW.SECTION, depth: 0, code: '', label: 'Liabilitas (Kewajiban)', amounts: null });
  addGroups([
    { group: GROUP.CURRENT_LIABILITIES, total: totals.currentLiabilities },
    { group: GROUP.LONG_TERM_LIABILITIES, total: totals.longTermLiabilities },
  ]);
  rows.push({ type: ROW.TOTAL, depth: 0, code: '', label: 'Total liabilitas', amounts: amountsOf(totals.liabilities) });
  rows.push({ type: ROW.BLANK });

  rows.push({
    type: ROW.SECTION,
    depth: 0,
    code: '',
    label: report.entityMode === 'nonprofit' ? 'Aset neto' : 'Ekuitas (Modal)',
    amounts: null,
  });
  rows.push(...groupBody(GROUP.EQUITY));
  rows.push({
    type: ROW.TOTAL,
    depth: 0,
    code: '',
    label: report.entityMode === 'nonprofit' ? 'Total aset neto' : 'Total ekuitas',
    amounts: amountsOf(totals.equity),
  });
  rows.push({ type: ROW.BLANK });
  rows.push({
    type: ROW.GRAND,
    depth: 0,
    code: '',
    label: report.entityMode === 'nonprofit' ? 'Total liabilitas + aset neto' : 'Total liabilitas + ekuitas',
    amounts: amountsOf(totals.liabilitiesAndEquity),
  });
  (report.warnings || []).forEach((warning) => {
    const key = warning.period === 'comparison' ? 'compareBalance' : 'balance';
    rows.push({
      type: ROW.WARNING,
      depth: 0,
      code: warning.accountNumber,
      label: [warning.status, warning.date, warning.accountName].filter(Boolean).join(' · '),
      amounts: { [key]: warning.balance },
    });
  });
  return rows;
};

module.exports = { ROW, GROUP_TITLE, buildRows, columnsOf, periodLabel, formatDateId, formatPercent, footerNote };
