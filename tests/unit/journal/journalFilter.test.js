const { buildJournalListFilter, escapeRegex } = require('../../../src/modules/journal/journal.filter');

describe('buildJournalListFilter', () => {
  it('always scopes to the site and excludes deleted journals', () => {
    expect(buildJournalListFilter({ site: 's1' })).toEqual({ site: 's1', deleted: false });
  });

  it('makes the date range inclusive of the whole end day', () => {
    const { transactionDate } = buildJournalListFilter({ site: 's1', startDate: '2026-01-01', endDate: '2026-01-31' });
    expect(transactionDate.$gte.getHours()).toBe(0);
    expect(transactionDate.$lte.getHours()).toBe(23);
    expect(transactionDate.$lte.getDate()).toBe(31);
  });

  it('supports one or many statuses', () => {
    expect(buildJournalListFilter({ site: 's', status: 'VOID' }).status).toBe('VOID');
    expect(buildJournalListFilter({ site: 's', status: ['ACTIVE', 'VOID'] }).status).toEqual({ $in: ['ACTIVE', 'VOID'] });
  });

  it('splits manual and system journals on sourceType', () => {
    expect(buildJournalListFilter({ site: 's', source: 'manual' }).$and).toEqual([
      { $and: [{ $or: [{ sourceType: null }, { sourceType: '' }] }, { transactionType: { $ne: 'OPENING_BALANCE' } }] },
    ]);
    expect(buildJournalListFilter({ site: 's', source: 'system' }).$and).toEqual([
      { $or: [{ sourceType: { $nin: [null, ''] } }, { transactionType: 'OPENING_BALANCE' }] },
    ]);
  });

  it('filters by resolved account detail ids, even when none matched', () => {
    expect(buildJournalListFilter({ site: 's', detailIds: [] }).$and).toEqual([{ transactionDetail: { $in: [] } }]);
  });

  it('searches notes, custom number, exact number and detail descriptions, escaping regex characters', () => {
    const { $and } = buildJournalListFilter({ site: 's', search: '12', searchDetailIds: ['d1'] });
    expect($and[0].$or).toEqual([
      { notes: { $regex: '12', $options: 'i' } },
      { referenceNumber: { $regex: '12', $options: 'i' } },
      { transactionNumber: 12 },
      { transactionDetail: { $in: ['d1'] } },
    ]);
    expect(escapeRegex('a.b(c)')).toBe('a\\.b\\(c\\)');
  });
});
