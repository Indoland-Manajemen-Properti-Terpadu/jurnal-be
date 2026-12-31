/* eslint-env browser */

const MAX_TABLE_ROWS = 500;

/**
 * Splits tables with thousands of rows into smaller ones, each on a new page with the same column headings.
 * Chromium needs far more memory to paginate one long table than several short ones, and a full receivables report
 * made it fail with "Printing failed". Only fixed layout tables are split, so their columns keep the same widths.
 * @param {import('puppeteer-core').Page} page
 * @param {number} [maxRows]
 * @returns {Promise<boolean>} whether the document holds a large table
 */
const splitLargeTables = async (page, maxRows = MAX_TABLE_ROWS) =>
  page.evaluate((limit) => {
    let found = false;
    document.querySelectorAll('table').forEach((table) => {
      const body = table.tBodies[0];
      if (!body || body.rows.length <= limit || getComputedStyle(table).tableLayout !== 'fixed') return;
      found = true;
      const rows = Array.from(body.rows);
      let previous = table;
      let from = 0;
      while (from + limit < rows.length) {
        let start = from + limit;
        // a heading row stays with the rows it introduces
        while (start > from + 1 && getComputedStyle(rows[start - 1]).breakAfter === 'avoid') start -= 1;
        const next = table.cloneNode(false);
        next.style.breakBefore = 'page';
        table.querySelectorAll(':scope > colgroup, :scope > thead').forEach((part) => next.append(part.cloneNode(true)));
        const nextBody = body.cloneNode(false);
        nextBody.append(...rows.slice(start));
        next.append(nextBody);
        previous.after(next);
        previous = next;
        from = start;
      }
      // the totals close the last part
      if (table.tFoot) previous.append(table.tFoot);
    });
    return found;
  }, maxRows);

module.exports = { splitLargeTables };
