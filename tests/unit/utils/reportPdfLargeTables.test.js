/**
 * @jest-environment jsdom
 */
/* eslint-env browser */
const { splitLargeTables } = require('../../../src/utils/reportPdfLargeTables');

const page = { evaluate: async (run, argument) => run(argument) };
const render = (count, { headingAt, layout = 'fixed' } = {}) => {
  const rows = Array.from(
    { length: count },
    (_, index) => `<tr class="${index === headingAt ? 'group' : ''}"><td>${index}</td></tr>`
  ).join('');
  document.body.innerHTML = `<table class="detail"><thead><tr><th>No</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td>Total</td></tr></tfoot></table>`;
  // jsdom does not compute these properties
  jest.spyOn(window, 'getComputedStyle').mockImplementation((element) => ({
    tableLayout: layout,
    breakAfter: element.className === 'group' ? 'avoid' : 'auto',
  }));
};
const parts = () =>
  Array.from(document.querySelectorAll('table')).map((table) =>
    Array.from(table.tBodies[0].rows).map((row) => Number(row.textContent))
  );

test('keeps every row once and in order, with headings on each part and the total on the last', async () => {
  render(7);
  expect(await splitLargeTables(page, 3)).toBe(true);
  expect(parts()).toEqual([[0, 1, 2], [3, 4, 5], [6]]);
  const tables = Array.from(document.querySelectorAll('table'));
  expect(tables.map((table) => table.tHead.textContent)).toEqual(['No', 'No', 'No']);
  expect(tables.map((table) => Boolean(table.tFoot))).toEqual([false, false, true]);
  expect(tables.map((table) => table.className)).toEqual(['detail', 'detail', 'detail']);
});

test('a group heading moves along with its first row', async () => {
  render(6, { headingAt: 2 });
  await splitLargeTables(page, 3);
  expect(parts()).toEqual([[0, 1], [2, 3, 4], [5]]);
});

test.each([
  ['a table within the limit', 3, 'fixed'],
  ['a table whose columns follow their content', 7, 'auto'],
])('leaves %s alone', async (_, count, layout) => {
  render(count, { layout });
  expect(await splitLargeTables(page, 3)).toBe(false);
  expect(document.querySelectorAll('table')).toHaveLength(1);
});
