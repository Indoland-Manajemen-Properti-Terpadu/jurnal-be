jest.mock('../../../src/modules/agingReport/agingReport.cache', () => ({
  reuse: jest.fn((key, site, kind, load) => load()),
}));
jest.mock('../../../src/modules/agingReport/agingReport.service', () => ({ getPosition: jest.fn() }));
jest.mock('../../../src/modules/agingReport/agingReport.today', () => ({
  readsInvoiceBalances: () => false,
  getTodayReceivablePosition: jest.fn(),
}));
jest.mock('../../../src/config/logger', () => ({ warn: jest.fn() }));

const service = require('../../../src/modules/agingReport/agingReport.service');
const { prepareUsualDates } = require('../../../src/modules/agingReport/agingReport.position');

const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve(); // eslint-disable-line no-await-in-loop
};
beforeEach(() => {
  jest.useFakeTimers();
  service.getPosition.mockReset();
  service.getPosition.mockResolvedValue({});
});
afterEach(() => jest.useRealTimers());

test('the usual dates wait until no report was asked for a few seconds, and are asked once', async () => {
  prepareUsualDates('site', 'receivable');
  jest.advanceTimersByTime(4000);
  prepareUsualDates('site', 'receivable');
  jest.advanceTimersByTime(4000);
  await settle();
  expect(service.getPosition).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1000);
  await settle();
  expect(service.getPosition).toHaveBeenCalledTimes(2);
});

test('a report asked for meanwhile puts the next date off; a failure does not stop the rest', async () => {
  service.getPosition.mockImplementationOnce(async () => {
    prepareUsualDates('site', 'payable');
    throw new Error('busy');
  });
  prepareUsualDates('site', 'receivable');
  jest.advanceTimersByTime(5000);
  await settle();
  expect(service.getPosition).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(5000);
  await settle();
  expect(service.getPosition).toHaveBeenCalledTimes(4);
});
