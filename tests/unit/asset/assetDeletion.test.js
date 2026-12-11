const { deletionBlocker } = require('../../../src/modules/asset/asset.deletion');

describe('deletionBlocker', () => {
  test('a pending asset has nothing booked and can be deleted', () => {
    expect(deletionBlocker({ status: 'pending' })).toBeNull();
  });

  test('an active asset with only its purchase journal can be deleted', () => {
    expect(deletionBlocker({ status: 'active' }, { journalSources: ['ASSET_PURCHASE'] })).toBeNull();
  });

  test('depreciation or disposal journals block it', () => {
    expect(deletionBlocker({ status: 'active' }, { journalSources: ['ASSET_PURCHASE', 'ASSET_DEPRECIATION'] })).toMatch(
      /Lepas Aset/
    );
    expect(deletionBlocker({ status: 'active' }, { journalSources: ['ASSET_DISPOSAL'] })).toMatch(/Lepas Aset/);
  });

  test('a berita acara blocks it', () => {
    expect(deletionBlocker({ status: 'active' }, { journalSources: ['ASSET_PURCHASE'], hasReport: true })).toMatch(
      /berita acara/
    );
  });

  test('a released or fully depreciated asset cannot be deleted', () => {
    expect(deletionBlocker({ status: 'disposed' })).toMatch(/dilepas/);
    expect(deletionBlocker({ status: 'fully_depreciated' })).toMatch(/dilepas/);
  });
});
