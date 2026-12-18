/* eslint-env browser */

const PAGE_HEIGHT_PX = ((297 - 10 - 16) * 96) / 25.4;

/**
 * Splits report tables into explicit A4 pages so continuation pages can use a compact running header.
 * @param {import('puppeteer-core').Page} page
 * @param {{companyName: string, title: string, period: string}} header
 * @returns {Promise<boolean>} whether the document was paginated manually
 */
const paginateReportPages = async (page, header) =>
  page.evaluate(
    ({ companyName, title, period, pageHeightPx }) => {
      const banner = document.querySelector('body > .banner');
      const periodBand = document.querySelector('body > .period');
      const content = document.querySelector('body > .content');
      const table = content?.querySelector('table');
      const tableHead = table?.querySelector('thead');
      const tableBody = table?.querySelector('tbody');
      if (!banner || !periodBand || !content || !table || !tableHead || !tableBody) return false;

      const rows = Array.from(tableBody.rows);
      if (!rows.length) return false;

      const style = document.createElement('style');
      style.textContent = `
        @page { size: A4 portrait; margin: 10mm 14mm 16mm; }
        .report-pdf-page { width: 182mm; height: 271mm; box-sizing: border-box; page-break-after: always; break-after: page; }
        .report-pdf-page:last-child { page-break-after: auto; break-after: auto; }
        .report-pdf-continuation-header {
          display: flex; justify-content: space-between; align-items: baseline;
          margin: 0 0 12px; color: #14327a; font-family: Arial, Helvetica, sans-serif;
          font-size: 12px; font-weight: bold; line-height: 1.2; box-sizing: border-box;
        }
        .report-pdf-continuation-header .period {
          margin: 0; padding: 0; background: transparent; color: #64748b;
          font-size: 10px; font-style: normal; font-weight: normal; white-space: nowrap;
        }
        .report-pdf-page.continuation .content { padding-top: 0; }
      `;
      document.head.appendChild(style);

      const contentStyle = window.getComputedStyle(content);
      const paddingTop = Number.parseFloat(contentStyle.paddingTop) || 0;
      const paddingBottom = Number.parseFloat(contentStyle.paddingBottom) || 0;
      const tableHeadHeight = tableHead.getBoundingClientRect().height;
      const bannerHeight = banner.getBoundingClientRect().height + periodBand.getBoundingClientRect().height;
      const note = content.querySelector('.note, .foot');
      const noteHeight = note
        ? note.getBoundingClientRect().height +
          (Number.parseFloat(window.getComputedStyle(note).marginTop) || 0) +
          (Number.parseFloat(window.getComputedStyle(note).marginBottom) || 0)
        : 0;

      const runningHeader = document.createElement('div');
      runningHeader.className = 'report-pdf-continuation-header';
      const runningTitle = document.createElement('strong');
      runningTitle.textContent = [companyName, title].filter(Boolean).join(' - ');
      const runningPeriod = document.createElement('span');
      runningPeriod.className = 'period';
      runningPeriod.textContent = period;
      runningHeader.append(runningTitle, runningPeriod);
      document.body.appendChild(runningHeader);
      const runningHeaderHeight =
        runningHeader.getBoundingClientRect().height +
        (Number.parseFloat(window.getComputedStyle(runningHeader).marginTop) || 0) +
        (Number.parseFloat(window.getComputedStyle(runningHeader).marginBottom) || 0);
      runningHeader.remove();

      const safetySpace = 24;
      const firstCapacity =
        pageHeightPx - bannerHeight - paddingTop - paddingBottom - tableHeadHeight - noteHeight - safetySpace;
      const continuationCapacity =
        pageHeightPx - runningHeaderHeight - paddingBottom - tableHeadHeight - noteHeight - safetySpace;
      if (firstCapacity <= 0 || continuationCapacity <= 0) return false;

      const rowHeight = (row) => row.getBoundingClientRect().height;
      const groups = [];
      for (let index = 0; index < rows.length; ) {
        const first = rows[index];
        const group = [first];
        const next = rows[index + 1];
        const afterNext = rows[index + 2];
        if (first.classList.contains('section') || first.classList.contains('category')) {
          if (next) group.push(next);
          if (
            first.classList.contains('category') &&
            next?.classList.contains('account') &&
            afterNext?.classList.contains('opening')
          ) {
            group.push(afterNext);
          }
        } else if (first.classList.contains('account') && next?.classList.contains('opening')) {
          group.push(next);
        } else if (first.classList.contains('journal') && next?.classList.contains('line')) {
          group.push(next);
        }
        groups.push(group);
        index += group.length;
      }

      const pages = [];
      let pageRows = [];
      let usedHeight = 0;
      let capacity = firstCapacity;
      const startNextPage = () => {
        if (pageRows.length) pages.push(pageRows);
        pageRows = [];
        usedHeight = 0;
        capacity = continuationCapacity;
      };
      groups.forEach((group) => {
        const groupHeight = group.reduce((total, row) => total + rowHeight(row), 0);
        if (groupHeight <= capacity) {
          if (pageRows.length && usedHeight + groupHeight > capacity) startNextPage();
          pageRows.push(...group);
          usedHeight += groupHeight;
          return;
        }
        group.forEach((row) => {
          const height = rowHeight(row);
          if (pageRows.length && usedHeight + height > capacity) startNextPage();
          pageRows.push(row);
          usedHeight += height;
        });
      });
      if (pageRows.length) pages.push(pageRows);
      if (pages.length < 2) return false;

      const originalTableChildren = Array.from(table.children);
      const tableHeadClone = tableHead.cloneNode(true);
      const noteClone = note?.cloneNode(true);
      const pageElements = pages.map((pageRowsForPage, pageIndex) => {
        const pageElement = document.createElement('section');
        pageElement.className = `report-pdf-page${pageIndex ? ' continuation' : ''}`;

        if (pageIndex === 0) {
          pageElement.append(banner.cloneNode(true), periodBand.cloneNode(true));
        } else {
          const compactHeader = runningHeader.cloneNode(false);
          const compactTitle = document.createElement('strong');
          compactTitle.textContent = [companyName, title].filter(Boolean).join(' - ');
          const compactPeriod = document.createElement('span');
          compactPeriod.className = 'period';
          compactPeriod.textContent = period;
          compactHeader.append(compactTitle, compactPeriod);
          pageElement.appendChild(compactHeader);
        }

        const pageContent = content.cloneNode(false);
        const pageTable = table.cloneNode(false);
        originalTableChildren.forEach((child) => {
          if (child.tagName === 'COLGROUP') pageTable.appendChild(child.cloneNode(true));
        });
        pageTable.appendChild(tableHeadClone.cloneNode(true));
        const pageBody = tableBody.cloneNode(false);
        pageRowsForPage.forEach((row) => pageBody.appendChild(row.cloneNode(true)));
        pageTable.appendChild(pageBody);
        pageContent.appendChild(pageTable);
        if (pageIndex === pages.length - 1 && noteClone) pageContent.appendChild(noteClone.cloneNode(true));
        pageElement.appendChild(pageContent);
        return pageElement;
      });

      document.body.replaceChildren(...pageElements);
      return true;
    },
    { ...header, pageHeightPx: PAGE_HEIGHT_PX }
  );

module.exports = { paginateReportPages };
