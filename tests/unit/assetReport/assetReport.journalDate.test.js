const { resolveJournalDate } = require('../../../src/modules/assetReport/assetReport.journalDate');

describe('resolveJournalDate', () => {
  test('keeps an open incident date', async () => {
    const findPeriod = jest.fn().mockResolvedValue(null);
    expect(await resolveJournalDate(findPeriod, 'site', '2026-11-04')).toBe('2026-11-04');
  });

  test('advances past a closed period, including consecutive closures', async () => {
    const findPeriod = jest
      .fn()
      .mockResolvedValueOnce({ type: 'CLOSE', endDate: '2026-11-30T16:59:59.999Z' })
      .mockResolvedValueOnce({ type: 'CLOSE', endDate: '2026-12-31T16:59:59.999Z' })
      .mockResolvedValueOnce(null);
    expect(await resolveJournalDate(findPeriod, 'site', '2026-11-04')).toBe('2027-01-01');
    expect(findPeriod.mock.calls.map(([date]) => date)).toEqual(['2026-11-04', '2026-12-01', '2027-01-01']);
  });

  test('refuses an ordinary locked period', async () => {
    await expect(resolveJournalDate(() => ({ type: 'LOCK', name: 'November' }), 'site', '2026-11-04')).rejects.toThrow(
      /Lock Period/
    );
  });
});
