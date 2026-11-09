const fs = require('fs');
const path = require('path');
const setupTestDB = require('../utils/setupTestDB');
const { Site } = require('../../src/models/site.model');
const { Asset } = require('../../src/modules/asset/asset.model');
const assetService = require('../../src/modules/asset/asset.service');

// Register every module model so autopopulate refs resolve
const modulesDir = path.join(__dirname, '../../src/modules');
fs.readdirSync(modulesDir).forEach((dir) => {
  const moduleDir = path.join(modulesDir, dir);
  if (!fs.statSync(moduleDir).isDirectory()) return;
  fs.readdirSync(moduleDir)
    .filter((file) => file.endsWith('.model.js'))
    // eslint-disable-next-line global-require, import/no-dynamic-require
    .forEach((file) => require(path.join(moduleDir, file)));
});

setupTestDB();

describe('Asset sync from proapps (master data only)', () => {
  let site;

  const snapshot = (overrides = {}) => ({
    externalId: '501',
    code: 'AST-001',
    name: 'Genset',
    categoryCode: 'MSN',
    categoryName: 'Mesin',
    acquisitionDate: new Date('2026-01-10'),
    acquisitionCost: 12000000,
    ...overrides,
  });

  beforeAll(async () => {
    await Asset.init();
  });

  beforeEach(async () => {
    site = await Site.create({ name: 'Test Site' });
  });

  test('new asset starts pending with book value equal to cost', async () => {
    const result = await assetService.syncAssets(site.id, [snapshot()]);
    const asset = await Asset.findOne({ site: site._id, externalId: '501' });

    expect(result).toEqual({ upserted: 1, updated: 0, removed: 0 });
    expect(asset.status).toBe('pending');
    expect(asset.source).toBe('proapps');
    expect(asset.netBookValue).toBe(12000000);
  });

  test('resync updates master data and cost while pending', async () => {
    await assetService.syncAssets(site.id, [snapshot()]);
    const result = await assetService.syncAssets(site.id, [snapshot({ name: 'Genset 2', acquisitionCost: 15000000 })]);
    const asset = await Asset.findOne({ site: site._id, externalId: '501' });

    expect(result.updated).toBe(1);
    expect(asset.name).toBe('Genset 2');
    expect(asset.acquisitionCost).toBe(15000000);
    expect(asset.netBookValue).toBe(15000000);
  });

  test('resync keeps cost, status and accounting fields once active', async () => {
    await assetService.syncAssets(site.id, [snapshot()]);
    await Asset.updateOne({ site: site._id, externalId: '501' }, { status: 'active', usefulLifeYears: 4, netBookValue: 11000000 });

    await assetService.syncAssets(site.id, [snapshot({ name: 'Genset B', acquisitionCost: 99 })]);
    const asset = await Asset.findOne({ site: site._id, externalId: '501' });

    expect(asset.name).toBe('Genset B');
    expect(asset.status).toBe('active');
    expect(asset.usefulLifeYears).toBe(4);
    expect(asset.acquisitionCost).toBe(12000000);
    expect(asset.netBookValue).toBe(11000000);
  });

  test('full sync removes only missing pending assets', async () => {
    await assetService.syncAssets(site.id, [snapshot({ externalId: '1' }), snapshot({ externalId: '2' }), snapshot({ externalId: '3' })]);
    await Asset.updateOne({ site: site._id, externalId: '2' }, { status: 'active' });

    const result = await assetService.syncAssets(site.id, [snapshot({ externalId: '1' })], true);

    expect(result.removed).toBe(1);
    expect(await Asset.countDocuments({ site: site._id, deleted: false })).toBe(2);
    expect(await Asset.findOne({ site: site._id, externalId: '2' })).not.toBeNull();
  });
});
