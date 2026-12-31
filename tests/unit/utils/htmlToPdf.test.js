jest.mock('fs', () => ({ existsSync: jest.fn(() => true) }));
jest.mock('puppeteer-core', () => ({ launch: jest.fn() }));
jest.mock('../../../src/config/logger', () => ({ error: jest.fn() }));

const puppeteer = require('puppeteer-core');
const { htmlToPdf } = require('../../../src/utils/htmlToPdf');

const page = {
  setContent: jest.fn(),
  addStyleTag: jest.fn(),
  evaluate: jest.fn(),
  pdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-test')),
  close: jest.fn().mockResolvedValue(),
};
const browser = { newPage: jest.fn().mockResolvedValue(page), on: jest.fn() };
puppeteer.launch.mockResolvedValue(browser);

beforeEach(() => jest.clearAllMocks());

test.each([
  ['A3', true, 'landscape'],
  ['A3', false, 'portrait'],
  ['A4', true, 'landscape'],
])('preserves %s paper and landscape=%s with a shared report header', async (format, landscape, orientation) => {
  const output = await htmlToPdf('<html></html>', { format, landscape, headerTemplate: '<div>Company</div>' });
  expect(output.toString()).toBe('%PDF-test');
  expect(page.addStyleTag).toHaveBeenCalledWith({ content: `@page { size: ${format} ${orientation}; }` });
  expect(page.pdf).toHaveBeenCalledWith(expect.objectContaining({ format, landscape, displayHeaderFooter: true }));
  expect(page.close).toHaveBeenCalledTimes(1);
});

test('drops the accessibility tags only when a table is large', async () => {
  await htmlToPdf('<html></html>');
  expect(page.pdf).toHaveBeenLastCalledWith(expect.objectContaining({ tagged: true }));
  page.evaluate.mockResolvedValueOnce(true);
  await htmlToPdf('<html></html>');
  expect(page.pdf).toHaveBeenLastCalledWith(expect.objectContaining({ tagged: false }));
});
