const mockJobs = [];
jest.mock('../../../src/modules/agingReport/agingReport.export.model', () => ({
  AgingExport: {
    findOne: jest.fn(),
    create: jest.fn(async (job) => {
      const saved = { ...job, _id: `job${mockJobs.length}`, status: 'PROCESSING', message: '', createdAt: new Date() };
      mockJobs.push(saved);
      return saved;
    }),
    updateOne: jest.fn(async ({ _id }, change) =>
      Object.assign(
        mockJobs.find((job) => job._id === _id),
        change
      )
    ),
  },
}));
jest.mock('../../../src/modules/agingReport/agingReport.position', () => ({ getPosition: jest.fn() }));
jest.mock('../../../src/modules/notification/notification.service', () => ({ sendNotification: jest.fn() }));
jest.mock('../../../src/utils/reportCompany', () => ({ getReportCompany: jest.fn().mockResolvedValue({ name: 'PT' }) }));
jest.mock('../../../src/workers/report.pool', () => ({ run: (task, args, inline) => inline() }));
jest.mock('../../../src/config/logger', () => ({ error: jest.fn() }));

const { AgingExport } = require('../../../src/modules/agingReport/agingReport.export.model');
const { getPosition } = require('../../../src/modules/agingReport/agingReport.position');
const { sendNotification } = require('../../../src/modules/notification/notification.service');
const service = require('../../../src/modules/agingReport/agingReport.export.service');
const { agingReportFixture } = require('../../fixtures/agingReport.fixture');

const site = { id: 'site' };
const finished = async () => {
  for (let i = 0; i < 100 && !sendNotification.mock.calls.length; i += 1)
    await new Promise((resolve) => setTimeout(resolve, 10)); // eslint-disable-line no-await-in-loop
};
beforeEach(() => {
  mockJobs.length = 0;
  sendNotification.mockReset();
  AgingExport.findOne.mockReset();
  AgingExport.findOne.mockResolvedValue(null);
  getPosition.mockReset();
  getPosition.mockResolvedValue(agingReportFixture());
});

test('answers at once, keeps the file and tells the user where to download it', async () => {
  const job = await service.startExport(site, 'user', 'receivable', { format: 'csv', asOf: '2026-09-30' });
  expect(job).toMatchObject({ id: 'job0', status: 'PROCESSING', asOf: '2026-09-30' });
  await finished();
  expect(mockJobs[0]).toMatchObject({ status: 'READY', fileName: 'umur-piutang-2026-09-30.csv' });
  expect(mockJobs[0].content.toString()).toContain('SAMPLE-INV-0001');
  expect(sendNotification).toHaveBeenCalledWith(
    expect.objectContaining({
      user: 'user',
      title: 'Ekspor siap diunduh',
      message: 'Umur Piutang per 30 Sep 2026 (CSV)',
      link: '/result-reports/business-overview/receivable-aging?export=job0',
    })
  );
});

test('a failure is recorded and told, without the technical message', async () => {
  getPosition.mockRejectedValue(new Error('connection reset'));
  await service.startExport(site, 'user', 'payable', { format: 'csv' });
  await finished();
  expect(mockJobs[0]).toMatchObject({ status: 'FAILED', message: 'Berkas gagal dibuat. Silakan coba lagi.' });
  expect(sendNotification.mock.calls[0][0]).toMatchObject({ title: 'Ekspor gagal' });
});

test('asking twice while the file is made returns the same export, and later a new one', async () => {
  const ask = () => service.startExport(site, 'user', 'receivable', { format: 'csv', asOf: '2026-09-30' });
  const [first, second] = await Promise.all([ask(), ask()]);
  expect(second.id).toBe(first.id);
  await finished();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await ask();
  expect(mockJobs).toHaveLength(2);
});

test('an export that a restart left unfinished does not block a new one', async () => {
  AgingExport.findOne.mockResolvedValue({ _id: 'dead', status: 'PROCESSING', createdAt: new Date() });
  expect(await service.startExport(site, 'user', 'receivable', { format: 'csv' })).toMatchObject({ id: 'job0' });
  await finished();
});

test('an export lost by a restart counts as failed; one of another user does not exist', async () => {
  AgingExport.findOne.mockResolvedValueOnce({ _id: 'old', status: 'PROCESSING', createdAt: new Date(Date.now() - 3600000) });
  expect(await service.getExport('site', 'user', 'receivable', 'old')).toMatchObject({ status: 'FAILED' });
  await expect(service.getExportFile('site', 'user', 'receivable', 'x')).rejects.toMatchObject({ statusCode: 404 });
  expect(AgingExport.findOne.mock.calls[1][0]).toEqual({ _id: 'x', site: 'site', user: 'user', kind: 'receivable' });
});
