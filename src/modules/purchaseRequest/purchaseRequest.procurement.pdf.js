const L = require('../purchase/purchase.pdfLayout');
const { termDetail } = require('../purchaseOrder/purchaseOrder.pdf');

const idOf = (value) => String((value && (value._id || value.id)) || value || '');
const moneyOf = (precision) => L.moneyOf(precision);
const ROUTE_LABEL = { BIDDING: 'Bidding', SINGLE: 'Vendor tunggal' };

/** HTML of the procurement / vendor quotation comparison for an FPPBJ. */
const buildProcurementHtml = ({ request, procurementView, company = {}, departmentName = '', precision = 2 }) => {
  const money = moneyOf(precision);
  const proc = request.procurement || {};
  const requestItems = request.items || [];
  const quoteTotals = new Map((procurementView.quotes || []).map((q) => [q.id, q]));
  const sections = (proc.quotes || [])
    .map((quote) => {
      const id = idOf(quote._id);
      const totals = quoteTotals.get(id) || {};
      const vendor = quote.vendor && typeof quote.vendor === 'object' ? quote.vendor : {};
      const winner = idOf(proc.winner) === idOf(quote.vendor);
      const rows = requestItems
        .map((item, index) => {
          const line = (quote.lines || []).find((candidate) => idOf(candidate.requestItem) === idOf(item._id));
          if (!line) return '';
          const price = line.finalPrice == null ? line.unitPrice : line.finalPrice;
          const taxRate = line.tax && typeof line.tax === 'object' ? line.tax.rate : null;
          return `<tr>
            <td class="no">${index + 1}</td>
            <td><div class="name">${L.escapeHtml(item.description || (item.product && item.product.name) || '-')}</div>${
            item.specification ? `<div class="spec">${L.escapeHtml(item.specification)}</div>` : ''
          }</td>
            <td class="r">${L.escapeHtml(L.qty(item.quantity))}</td>
            <td>${L.escapeHtml((item.unit && item.unit.name) || '-')}</td>
            <td class="r">${L.escapeHtml(money(price))}</td>
            <td class="r">${taxRate == null ? '-' : `${L.escapeHtml(taxRate)}%`}</td>
            <td class="r">${L.escapeHtml(money(Number(price) * Number(item.quantity)))}</td>
          </tr>`;
        })
        .join('');
      const schedule = quote.termSnapshot
        ? [quote.termSnapshot.name, termDetail(quote.termSnapshot)].filter(Boolean).join(' · ')
        : '-';
      const attachments = (quote.attachments || [])
        .map((file) => (file && typeof file === 'object' ? file.fileName : ''))
        .filter(Boolean)
        .join(', ');
      const totalRows = [
        ['Subtotal', money(totals.subtotal)],
        ...(totals.discountAmount > 0 ? [['Diskon', `-${money(totals.discountAmount)}`]] : []),
        ...(totals.taxAmount > 0 ? [['Pajak', money(totals.taxAmount)]] : []),
        ...(totals.shippingAmount > 0 ? [['Ongkos kirim', money(totals.shippingAmount)]] : []),
      ];
      return `<section class="quote${winner ? ' winner' : ''}">
        <div class="quote-head"><div><div class="name">${L.escapeHtml(
          vendor.companyName || vendor.displayName || 'Vendor'
        )}</div>
          <div class="spec">${L.escapeHtml(quote.quotationNumber || 'Nomor penawaran tidak dicantumkan')}${
        winner ? ' · VENDOR TERPILIH' : ''
      }</div></div>
          <div class="quote-total">${L.escapeHtml(money(totals.total || 0))}</div></div>
        <div class="spec">Berlaku sampai ${L.escapeHtml(quote.validUntil ? L.longDate(quote.validUntil) : '-')} ·
          Waktu penyerahan ${L.escapeHtml(quote.leadDays == null ? '-' : `${quote.leadDays} hari`)} ·
          Termin ${L.escapeHtml(schedule)}</div>
        ${quote.warranty ? `<div class="spec">Garansi: ${L.escapeHtml(quote.warranty)}</div>` : ''}
        ${quote.description ? `<div class="spec">Catatan vendor: ${L.escapeHtml(quote.description)}</div>` : ''}
        <table><thead><tr><th class="no">No</th><th>Barang atau jasa</th><th class="r">Qty</th><th>Satuan</th><th class="r">Harga satuan</th><th class="r">Pajak</th><th class="r">Jumlah</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="7">Tidak ada rincian harga.</td></tr>'}</tbody></table>
        ${L.sumRows(totalRows)}
        ${
          quote.scores
            ? `<div class="spec">Nilai: harga ${quote.scores.price || '-'} · spesifikasi ${
                quote.scores.spec || '-'
              } · penyerahan ${quote.scores.delivery || '-'} · termin ${quote.scores.term || '-'}</div>`
            : ''
        }
        ${attachments ? `<div class="spec">Lampiran: ${L.escapeHtml(attachments)}</div>` : ''}
      </section>`;
    })
    .join('');
  const routeReason = proc.route === 'SINGLE' ? proc.singleReason : proc.reason;
  const negotiationFiles = (proc.negotiationAttachments || [])
    .map((file) => (file && typeof file === 'object' ? file.fileName : ''))
    .filter(Boolean);

  return L.page(`
  ${L.watermark(L.inactiveWatermark(request.status, proc.status))}
  ${L.head({
    company,
    companyLines: [company.address, 'Dokumen internal'].filter(Boolean),
    title: 'DOKUMEN PENGADAAN',
    number: procurementView.biddingNumber || request.transactionNumber,
    status: { label: procurementView.statusLabel || 'Draf', tone: 'warning' },
  })}
  ${L.metaBox([
    { label: 'No. permintaan', value: request.transactionNumber },
    { label: 'Tanggal', value: L.longDate(request.transactionDate) },
    { label: 'Jalur', value: ROUTE_LABEL[proc.route], empty: 'Belum dipilih' },
    { label: 'Departemen', value: departmentName },
  ])}
  ${L.cards(
    L.card({
      caption: 'Keperluan',
      title: request.purpose,
      rows: [
        ['Alasan pemilihan', routeReason],
        ['Catatan', request.memo],
      ],
    }),
    L.card({
      caption: 'Hasil pengadaan',
      title:
        proc.winner && typeof proc.winner === 'object'
          ? proc.winner.companyName || proc.winner.displayName
          : 'Belum ada vendor terpilih',
      rows: [
        ['Nilai pengadaan', money(procurementView.estimatedValue || 0)],
        ['Jumlah penawaran', `${(proc.quotes || []).length}`],
        ['Alasan negosiasi', proc.negotiationNote],
        ['Berkas negosiasi', negotiationFiles.join(', ')],
      ],
    })
  )}
  ${sections || L.note('Belum ada penawaran vendor.')}
  ${L.note('Nilai penawaran dihitung dari harga barang/jasa, diskon, pajak, dan ongkos kirim sesuai data pengadaan.')}
  `);
};

module.exports = { buildProcurementHtml };
