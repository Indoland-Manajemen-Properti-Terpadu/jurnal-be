/* ExcelJS cells are deliberately styled in place. */
/* eslint-disable no-param-reassign */
const ExcelJS = require('exceljs');
const { stringify } = require('csv');
const { formatMoney, roundMoney, excelMoneyFormat } = require('../../utils/money');
const { safeCsvCell } = require('../../utils/safeCsvCell');
const { htmlToPdf } = require('../../utils/htmlToPdf');
const L = require('./purchase.pdfLayout');

const dateText = (value, time = false) => {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return (
    new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
      ...(time ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
    }).format(parsed) + (time ? ' WIB' : '')
  );
};

/** Resolve a typed cell without treating bank numbers, document references or quantities as money. */
const cellOf = (input, column = {}) => {
  if (input && typeof input === 'object' && !(input instanceof Date)) {
    const nested = cellOf(input.value, { ...column, type: input.type || column.type });
    return { ...nested, sub: input.sub ?? nested.sub };
  }
  return { value: input ?? '', type: column.type || 'text' };
};

const display = (input, model, column) => {
  const cell = cellOf(input, column);
  let { value } = cell;
  if (cell.type === 'money' && typeof value === 'number') value = `Rp ${formatMoney(value, model.precision)}`;
  if (cell.type === 'quantity' && typeof value === 'number')
    value = value.toLocaleString('id-ID', { maximumFractionDigits: 6 });
  if (cell.type === 'date') value = dateText(value);
  return [value, cell.sub == null ? '' : display(cell.sub, model)].filter((part) => part !== '').join('\n');
};

const csvValue = (input, model, column) => {
  const cell = cellOf(input, column);
  if (cell.sub) return display(cell, model, column);
  if (cell.type === 'money' && typeof cell.value === 'number') return roundMoney(cell.value, model.precision);
  if (cell.type === 'date') return dateText(cell.value);
  return cell.value;
};

/** Ordered rows retain every section of the prototype instead of reducing a detail to a list row. */
const rowsOf = (model) => {
  const rows = [
    [model.company.name || ''],
    [model.company.address || ''],
    [[model.company.npwp && `NPWP ${model.company.npwp}`, model.company.phone].filter(Boolean).join(' · ')],
    [],
    [model.title],
    [model.number],
    ['Status', model.status || model.doc.status],
    [],
  ];
  model.blocks.forEach((block) => {
    if (block.type === 'strip') block.cells.forEach((cell) => rows.push([cell.label, csvValue(cell, model)]));
    if (block.type === 'panels')
      block.panels.forEach((part) => {
        rows.push([part.caption, part.title || '']);
        part.rows.forEach(([label, value]) => rows.push([label, csvValue(value, model)]));
        rows.push([]);
      });
    if (block.type === 'table') {
      if (block.title) rows.push([block.title]);
      rows.push(block.columns.map((c) => c.label));
      [...block.rows, ...(block.foot || [])].forEach((row) =>
        rows.push(row.map((value, i) => csvValue(value, model, block.columns[i])))
      );
    }
    if (block.type === 'totals') {
      (block.left || []).forEach(([label, value]) => rows.push([label, csvValue(value, model)]));
      block.rows.forEach(([label, value]) => rows.push([label, csvValue(value, model)]));
      if (block.band) rows.push([block.band[0], csvValue(block.band[1], model)]);
    }
    if (block.type === 'note') rows.push([block.title || 'CATATAN', block.text || '']);
    if (block.type === 'signatures')
      block.columns.forEach((person) => {
        rows.push([
          person.caption || 'TANDA TANGAN',
          person.name || '',
          person.title || '',
          person.at ? `${person.action || 'Ditandatangani'} ${dateText(person.at, true)}` : 'Belum ditandatangani',
          person.verificationUrl || '',
        ]);
      });
    if (block.type !== 'pageBreak') rows.push([]);
  });
  rows.push([`Diekspor ${dateText(model.exportedAt)} dari Jurnal Accounting`]);
  return rows;
};

const toCsv = (model) =>
  new Promise((resolve, reject) => {
    stringify(
      rowsOf(model).map((row) => row.map(safeCsvCell)),
      { bom: true, record_delimiter: '\r\n' },
      (error, csv) => (error ? reject(error) : resolve(Buffer.from(csv)))
    );
  });

const toHtml = (model) => {
  const escaped = (value, column) => L.escapeHtml(display(value, model, column)).replace(/\n/g, '<br>');
  const html = model.blocks
    .map((block) => {
      if (block.type === 'strip')
        return L.metaBox(
          block.cells.map((cell) => ({
            label: cell.label,
            value: display({ ...cell, sub: undefined }, model),
            sub: cell.sub ? display(cell.sub, model) : '',
          }))
        );
      if (block.type === 'panels')
        return L.cards(
          ...block.panels.map((part) =>
            L.card({
              caption: part.caption,
              title: part.title,
              rows: part.rows.map(([label, value]) => [label, display(value, model)]),
            })
          )
        );
      if (block.type === 'note') return L.note([block.title, block.text].filter(Boolean).join('\n'));
      if (block.type === 'pageBreak') return '<div class="document-page-break"></div>';
      if (block.type === 'signatures') return L.signatures(block.columns);
      if (block.type === 'totals')
        return `<div class="bottom"><div>${(block.left || [])
          .map(([label, value]) => `<div class="cap">${L.escapeHtml(label)}</div><div class="words">${escaped(value)}</div>`)
          .join('')}</div><div>${L.sumRows(block.rows.map(([label, value]) => [label, display(value, model)]))}${
          block.band ? L.grand(block.band[0], display(block.band[1], model)) : ''
        }</div></div>`;
      if (block.type === 'table') {
        const row = (values) =>
          `<tr>${values
            .map(
              (value, i) =>
                `<td class="${['money', 'quantity'].includes(block.columns[i]?.type) ? 'r' : ''}">${escaped(
                  value,
                  block.columns[i]
                )}</td>`
            )
            .join('')}</tr>`;
        return `${
          block.title ? `<h2 class="cap section-title">${L.escapeHtml(block.title)}</h2>` : ''
        }<table class="document-table"><colgroup>${block.columns
          .map((c) => `<col style="width:${(c.span / 24) * 100}%">`)
          .join('')}</colgroup><thead><tr>${block.columns
          .map((c) => `<th class="${['money', 'quantity'].includes(c.type) ? 'r' : ''}">${L.escapeHtml(c.label)}</th>`)
          .join('')}</tr></thead><tbody>${
          block.rows.map(row).join('') || `<tr><td colspan="${block.columns.length}">Belum ada rincian.</td></tr>`
        }</tbody>${block.foot?.length ? `<tfoot>${block.foot.map(row).join('')}</tfoot>` : ''}</table>`;
      }
      return '';
    })
    .join('');
  return L.page(`<style>
    .document-table { table-layout:fixed; } .document-table th,.document-table td { overflow-wrap:anywhere; }
    .document-table thead { display:table-header-group; } .document-table tfoot { display:table-row-group; }
    .document-table td { white-space:pre-line; } .document-table td.r { white-space:normal; }
    .document-page-break { break-before:page; } .words { white-space:pre-line; }
    .section-title { margin-top:7mm; } .kv .v { white-space:pre-line; }
    .document-status { margin-top:2mm; color:#52606d; font-size:10px; }
    ${model.orientation === 'landscape' ? '.brand-info { max-width:225mm; }' : ''}
    ${
      model.kind === 'expenses'
        ? '.bottom { grid-template-columns:1fr 48%;gap:6mm; } .grand { font-size:13px;padding:3.5mm 4mm;gap:2mm; }'
        : ''
    }
  </style>${L.watermark(
    L.inactiveWatermark(
      model.doc.status,
      model.kind === 'requests' || model.kind === 'procurement' ? model.doc.procurement?.status : null
    )
  )}
  ${L.head({
    company: model.company,
    title: model.title,
    number: model.number,
    status: { label: model.status || model.doc.status, tone: 'info' },
  })}<div class="document-status">Status: ${L.escapeHtml(model.status || model.doc.status || '-')}</div>${html}`);
};

const toPdf = (model) =>
  htmlToPdf(toHtml(model), {
    margin: L.PAGE_MARGIN,
    landscape: model.orientation === 'landscape',
    footerTemplate: L.pageFooter(model.number, model.exportedAt),
  });
const fill = (color) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${color}` } });

/** 24-column document grid follows the prototype's merged strips, cards, tables and signature slots. */
const toXlsx = async (model) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Jurnal Accounting';
  const sheet = workbook.addWorksheet(model.sheet.slice(0, 31), {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: model.orientation || 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '1:7',
    },
  });
  sheet.columns = [
    { width: 1.6 },
    ...Array.from({ length: 24 }, () => ({ width: model.orientation === 'landscape' ? 5.2 : 4 })),
    { width: 1.6 },
  ];
  let cursor = 1;
  const write = (row, start, span, value, { type, bold = false, size = 10, color = '0F172A', background, align } = {}) => {
    if (span > 1) sheet.mergeCells(row, start, row, start + span - 1);
    const cell = sheet.getCell(row, start);
    const resolved = cellOf(value, { type });
    cell.value = csvValue(value, model, { type });
    if (resolved.type === 'date' && resolved.value) {
      cell.value = new Date(resolved.value);
      cell.numFmt = 'd mmm yyyy';
    }
    if (resolved.type === 'money' && typeof cell.value === 'number')
      cell.numFmt = `"Rp "${excelMoneyFormat(model.precision)}`;
    if (resolved.type === 'quantity' && typeof cell.value === 'number') cell.numFmt = '#,##0.######';
    cell.font = { name: 'Calibri', size, bold, color: { argb: `FF${color}` } };
    cell.alignment = {
      wrapText: true,
      vertical: 'top',
      horizontal: align || (['money', 'quantity'].includes(resolved.type) ? 'right' : 'left'),
      indent: 1,
    };
    if (background) cell.fill = fill(background);
    const width = span * (model.orientation === 'landscape' ? 5.2 : 4) - 2;
    const lines = display(value, model, { type })
      .split('\n')
      .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / Math.max(1, width))), 0);
    sheet.getRow(row).height = Math.max(sheet.getRow(row).height || 0, 9 + lines * (size + 3));
    return cell;
  };
  const band = (value, style = {}) => {
    write(cursor, 2, 24, value, style);
    cursor += 1;
  };
  const title = (value) => band(value, { bold: true, size: 8, color: '64748B', background: 'F1F5F9' });
  const pairs = (rows, strong = false) =>
    rows.forEach(([label, value]) => {
      write(cursor, 2, 16, label, { bold: strong });
      write(cursor, 18, 8, value, { bold: strong });
      cursor += 1;
    });
  band(model.company.name || '', { bold: true, size: 13, color: '053079' });
  band(model.company.address || '', { size: 9, color: '64748B' });
  band([model.company.npwp && `NPWP ${model.company.npwp}`, model.company.phone].filter(Boolean).join(' · '), {
    size: 9,
    color: '64748B',
  });
  cursor += 1;
  band(model.title, { bold: true, size: 16, color: '053079' });
  band(model.number, { bold: true, size: 11 });
  band(`Status: ${model.status || model.doc.status || '-'}`, { size: 9, color: '64748B' });
  cursor += 1;
  model.blocks.forEach((block) => {
    if (block.type === 'strip') {
      block.cells.forEach((cell, i) => {
        const start = Math.floor((i * 24) / block.cells.length) + 2;
        const span = Math.floor(((i + 1) * 24) / block.cells.length) + 2 - start;
        write(cursor, start, span, cell.label, { bold: true, size: 8, color: '64748B', background: 'F8FAFC' });
        write(cursor + 1, start, span, cell, { bold: true, background: 'F8FAFC' });
      });
      cursor += 3;
    }
    if (block.type === 'panels') {
      let end = cursor;
      block.panels.forEach((part, i) => {
        const start = Math.floor((i * 24) / block.panels.length) + 2;
        const span = Math.floor(((i + 1) * 24) / block.panels.length) + 2 - start;
        let row = cursor;
        write(row, start, span, part.caption, { bold: true, size: 8, color: '64748B', background: 'F1F5F9' });
        row += 1;
        write(row, start, span, part.title || '-', { bold: true, size: 12, background: 'F1F5F9' });
        row += 1;
        part.rows.forEach(([label, value]) => {
          const left = Math.max(3, Math.floor(span * 0.4));
          write(row, start, left, label, { size: 9, color: '64748B' });
          write(row, start + left, span - left, value, { size: 9 });
          row += 1;
        });
        end = Math.max(end, row);
      });
      cursor = end + 1;
    }
    if (block.type === 'table') {
      if (block.title) title(block.title);
      const draw = (values, header = false, footer = false) => {
        let start = 2;
        block.columns.forEach((column, i) => {
          write(cursor, start, column.span, values[i] ?? '', {
            type: header ? 'text' : column.type,
            bold: header || footer || i === 0,
            size: header ? 8 : 10,
            color: header ? '64748B' : '0F172A',
            background: header ? 'F1F5F9' : undefined,
          });
          const cell = sheet.getCell(cursor, start);
          cell.border = {
            [footer ? 'top' : 'bottom']: { style: 'thin', color: { argb: footer ? 'FFCBD5E1' : 'FFE2E8F0' } },
          };
          start += column.span;
        });
        cursor += 1;
      };
      draw(
        block.columns.map((c) => c.label),
        true
      );
      block.rows.forEach((row) => draw(row));
      (block.foot || []).forEach((row) => draw(row, false, true));
      cursor += 1;
    }
    if (block.type === 'totals') {
      (block.left || []).forEach(([label, value]) => {
        title(label);
        band(value);
      });
      pairs(block.rows);
      if (block.band) {
        write(cursor, 2, 16, block.band[0], { bold: true, color: 'FFFFFF', background: '053079' });
        write(cursor, 18, 8, block.band[1], { bold: true, color: 'FFFFFF', background: '053079' });
        cursor += 1;
      }
      cursor += 1;
    }
    if (block.type === 'note') {
      title(block.title || 'CATATAN');
      band(block.text);
      cursor += 1;
    }
    if (block.type === 'pageBreak') {
      sheet.getRow(Math.max(1, cursor - 1)).addPageBreak();
      cursor += 1;
    }
    if (block.type === 'signatures') {
      title('TANDA TANGAN DOKUMEN');
      const top = cursor;
      block.columns.forEach((person, i) => {
        const start = Math.floor((i * 24) / block.columns.length) + 2;
        const span = Math.floor(((i + 1) * 24) / block.columns.length) + 2 - start;
        write(top, start, span, person.caption || 'Tanda tangan', { bold: true, size: 8, color: '64748B' });
        write(top + 1, start, span, person.name || '', { bold: true });
        write(top + 2, start, span, person.title || '', { size: 9 });
        write(
          top + 3,
          start,
          span,
          person.at ? `${person.action || 'Ditandatangani'} ${dateText(person.at, true)}` : 'Belum ditandatangani',
          { size: 8 }
        );
        if (person.verificationUrl) {
          const cell = write(top + 4, start, span, 'Verifikasi tanda tangan', { size: 8, color: '053079' });
          cell.value = { text: 'Verifikasi tanda tangan', hyperlink: person.verificationUrl };
        }
        if (/^data:image\/png;base64,/.test(person.qr || '')) {
          const image = workbook.addImage({ base64: person.qr, extension: 'png' });
          sheet.addImage(image, { tl: { col: start - 1, row: top + 4 }, ext: { width: 56, height: 56 } });
          sheet.getRow(top + 5).height = 48;
        }
      });
      cursor += 8;
    }
  });
  band(`Diekspor ${dateText(model.exportedAt)} dari Jurnal Accounting`, { size: 8, color: '94A3B8' });
  sheet.pageSetup.printArea = `B1:Y${cursor}`;
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

module.exports = { toCsv, toHtml, toPdf, toXlsx, rowsOf, cellOf, display };
