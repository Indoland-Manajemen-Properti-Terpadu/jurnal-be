/* global document */
const fs = require('fs');
const puppeteer = require('puppeteer-core');
const logger = require('../config/logger');
const { paginateReportPages } = require('./reportPdfPagination');
const { splitLargeTables } = require('./reportPdfLargeTables');

const CHROME_PATHS = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  '/usr/bin/chromium-browser', // alpine
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

const RENDER_TIMEOUT_MS = 120000;

let browserPromise = null;

const findChrome = () => {
  const found = CHROME_PATHS.find((p) => p && fs.existsSync(p)); // eslint-disable-line security/detect-non-literal-fs-filename
  if (!found) throw new Error('Chromium not found. Install it or set PUPPETEER_EXECUTABLE_PATH');
  return found;
};

// One browser is shared by all renders; it is relaunched if it dies
const getBrowser = () => {
  if (!browserPromise) {
    browserPromise = puppeteer
      .launch({
        executablePath: findChrome(),
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          // a report of thousands of rows otherwise needs more memory than the server has
          '--js-flags=--optimize-for-size --max-old-space-size=256',
        ],
      })
      .then((browser) => {
        browser.on('disconnected', () => {
          browserPromise = null;
        });
        return browser;
      })
      .catch((error) => {
        browserPromise = null;
        throw error;
      });
  }
  return browserPromise;
};

/**
 * Render HTML to a PDF buffer with headless Chromium.
 * @param {string} html
 * @param {{format?: string, landscape?: boolean, margin?: string|Object, footerTemplate?: string}} [options] margin: one
 *   size for all sides, or {top,right,bottom,left}. footerTemplate: HTML printed in the bottom margin of every page
 *   (inline styles only; `<span class="pageNumber">` / `<span class="totalPages">` are filled by Chromium)
 * @returns {Promise<Buffer>}
 */
const htmlToPdf = async (
  html,
  { format = 'A4', landscape = false, margin = '15mm', headerTemplate, footerTemplate, continuationHeader } = {}
) => {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    if (continuationHeader) await page.setViewport({ width: 688, height: 1024 });
    // a large table needs longer than the 30 seconds default of puppeteer
    await page.setContent(html, { waitUntil: 'load', timeout: RENDER_TIMEOUT_MS });
    if (landscape || format !== 'A4')
      await page.addStyleTag({ content: `@page { size: ${format} ${landscape ? 'landscape' : 'portrait'}; }` });
    if (headerTemplate) {
      // Financial reports repeat the complete company letterhead on every page, including landscape and appendices.
      await page.evaluate(() => {
        document.querySelector('body > .banner')?.remove();
        document.querySelector('body > .period')?.remove();
      });
      await page.addStyleTag({ content: '@page { margin: 60mm 14mm 16mm; } .content { padding-top: 0; }' });
    }
    if (continuationHeader && !landscape && !headerTemplate) {
      await page.emulateMediaType('print');
      await paginateReportPages(page, continuationHeader);
    }
    const isLarge = await splitLargeTables(page);
    const pdf = await page.pdf({
      timeout: RENDER_TIMEOUT_MS,
      format,
      landscape,
      printBackground: true,
      // the accessibility tags of thousands of table cells take most of the file and a third of the memory
      tagged: !isLarge,
      ...(headerTemplate || footerTemplate
        ? {
            displayHeaderFooter: true,
            headerTemplate: headerTemplate || '<span></span>',
            footerTemplate: footerTemplate || '<span></span>',
          }
        : {}),
      margin: typeof margin === 'string' ? { top: margin, right: margin, bottom: margin, left: margin } : margin,
    });
    return Buffer.from(pdf);
  } catch (error) {
    // the logger prints the message only, so the cause goes in the message
    logger.error(`PDF render failed: ${error.message}`);
    throw error;
  } finally {
    await page.close().catch(() => {});
  }
};

module.exports = { htmlToPdf };
