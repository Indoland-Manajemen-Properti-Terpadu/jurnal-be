/**
 * HTML of the berita acara of a stock opname (pure, no mongoose, unit tested), laid out like the prototype's print:
 * who counted, what the count found, the products with a difference and the value of the adjustment, then the
 * signatures. It shows the books and values, so only reviewers and approvers may print it (see the route).
 */
const L = require('../purchase/purchase.pdfLayout');
const { REASON_LABEL } = require('./opname.rules');
const { OPNAME_STATUS } = require('./stock.constant');

const { escapeHtml, longDate, qty } = L;

const withUnit = (value, unit) => `${qty(value)}${unit ? ` ${unit}` : ''}`;
const signed = (value) => (value > 0 ? `+${qty(value)}` : qty(value));

const statusOf = (status) => {
  if (status === OPNAME_STATUS.POSTED) return { label: 'Diposting', tone: 'success' };
  if (status === OPNAME_STATUS.CANCELLED) return { label: 'Dibatalkan', tone: 'danger' };
  return { label: 'Belum diposting', tone: 'warning' };
};

/** What the opname covered: all products, some categories or chosen products. */
const scopeText = (scope = {}) => {
  if (scope.type === 'category') return `${(scope.categoryIds || []).length} kategori produk`;
  if (scope.type === 'manual') return `${(scope.productIds || []).length} produk pilihan`;
  return 'Semua produk di gudang ini';
};

/**
 * @param {Object} data
 * @param {Object} data.opname - the opname as `describe` returns it for a reviewer (lines with books and values, summary)
 * @param {Object} [data.company]
 * @param {{name: string}} [data.submittedBy] - who sent it for approval
 * @param {{name: string}} [data.approvedBy] - who approved and posted it
 * @param {number} data.precision
 * @returns {string}
 */
const buildOpnameReportHtml = ({ opname, company = {}, submittedBy, approvedBy, precision }) => {
  const money = L.moneyOf(precision);
  const signedMoney = (value) => (value < 0 ? `-${money(-value)}` : money(value));
  const s = opname.summary || {};
  const diffLines = opname.lines.filter((line) => line.diffQty);
  const uncounted = (s.total || 0) - (s.counted || 0);
  const posted = opname.status === OPNAME_STATUS.POSTED;

  const rows = diffLines
    .map((line) => {
      const detail = [REASON_LABEL[line.reason], line.note].filter(Boolean).join(' - ');
      return `<tr>
        <td><div class="name">${escapeHtml(line.name)}</div>${
        detail ? `<div class="spec">${escapeHtml(detail)}</div>` : ''
      }</td>
        <td class="r muted">${escapeHtml(withUnit(line.bookQty, line.unit))}</td>
        <td class="r strong">${escapeHtml(withUnit(line.countedQty, line.unit))}</td>
        <td class="r ${line.diffQty > 0 ? 'ok' : 'bad'}">${escapeHtml(signed(line.diffQty))}</td>
        <td class="r">${escapeHtml(signedMoney(line.diffValue))}</td>
      </tr>`;
    })
    .join('');
  const table = diffLines.length
    ? `<table>
    <thead><tr><th>Produk yang berselisih</th><th class="r">Saldo buku</th><th class="r">Qty hitung</th><th class="r">Selisih</th><th class="r">Nilai</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`
    : `<p class="muted" style="margin-top:6mm">Tidak ada selisih. Seluruh hitungan cocok dengan saldo buku.</p>`;

  return L.page(`
  ${L.head({ company, title: ['BERITA ACARA', 'STOK OPNAME'], number: opname.number, status: statusOf(opname.status) })}
  ${L.metaBox([
    { label: 'Tanggal hitung', value: longDate(opname.date) },
    { label: 'Gudang', value: opname.warehouse && opname.warehouse.name, sub: opname.warehouse && opname.warehouse.code },
    { label: 'Cakupan', value: scopeText(opname.scope) },
    posted
      ? { label: 'Tanggal posting', value: longDate(opname.postedAt) }
      : { label: 'Status', value: 'Penyesuaian belum diposting' },
  ])}
  ${L.cards(
    L.card({
      caption: 'Pelaksanaan',
      title: `${qty(s.counted)} dari ${qty(s.total)} produk dihitung`,
      rows: [
        ['Petugas hitung', opname.counterUser && opname.counterUser.name],
        ['Dibuat oleh', opname.createdBy && opname.createdBy.name],
        ['Belum dihitung', uncounted > 0 ? `${qty(uncounted)} produk` : 'Tidak ada'],
      ],
    }),
    L.card({
      caption: 'Hasil',
      title: `${qty(s.withDiff)} produk berselisih`,
      rows: [
        ['Lebih', `${qty(s.gainQty)} unit - ${money(s.gainValue)}`],
        ['Kurang', `${qty(s.lossQty)} unit - ${money(s.lossValue)}`],
        ['Net', signedMoney(s.netValue)],
      ],
    })
  )}
  ${table}
  <div class="grand-wrap">${L.grand('Nilai penyesuaian persediaan', signedMoney(s.netValue))}</div>
  ${L.note(opname.notes)}
  ${L.signatures([
    { caption: 'Diajukan oleh', name: (submittedBy || opname.createdBy || {}).name, title: 'Accounting' },
    { caption: 'Disetujui oleh', name: posted ? (approvedBy || {}).name : '', title: 'Building Manager' },
  ])}`);
};

module.exports = { buildOpnameReportHtml, scopeText };
