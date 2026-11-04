const fs = require('fs');
const puppeteer = require('puppeteer-core');
const logger = require('../config/logger');

const CHROME_PATHS = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  '/usr/bin/chromium-browser', // alpine
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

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
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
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
 * @param {{format?: string, landscape?: boolean, margin?: string|Object}} [options] margin: one size for all sides, or {top,right,bottom,left}
 * @returns {Promise<Buffer>}
 */
const htmlToPdf = async (html, { format = 'A4', landscape = false, margin = '15mm' } = {}) => {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: 'load' });
    const pdf = await page.pdf({
      format,
      landscape,
      printBackground: true,
      margin: typeof margin === 'string' ? { top: margin, right: margin, bottom: margin, left: margin } : margin,
    });
    return Buffer.from(pdf);
  } catch (error) {
    logger.error('PDF render failed', { error: error.message });
    throw error;
  } finally {
    await page.close().catch(() => {});
  }
};

module.exports = { htmlToPdf };
