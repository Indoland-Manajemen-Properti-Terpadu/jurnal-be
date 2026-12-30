const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const setupTestDB = require('../utils/setupTestDB');
const { Site } = require('../../src/models/site.model');
const { Asset } = require('../../src/modules/asset/asset.model');
const { Account } = require('../../src/modules/account/account.model');
const { AccountingPeriod } = require('../../src/modules/accountingPeriod/accountingPeriod.model');
const { createCatchUpJournal } = require('../../src/modules/asset/asset.catchUp');
const assetService = require('../../src/modules/asset/asset.service');
const journalService = require('../../src/modules/journal/journal.service');
const proappsClient = require('../../src/modules/asset/proapps.client');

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

/** Day `day` of the month `offset` months from the current one in Jakarta, at UTC midnight like a stored date. */
const dayOfMonth = (offset, day) => {
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()).split('-');
  return new Date(Date.UTC(Number(year), Number(month) - 1 + offset, day));
};

describe('Depreciation start of an asset activated from the form (PRO-191)', () => {
  let site;
  let journals;

  beforeAll(async () => {
    await Asset.init();
  });

  beforeEach(async () => {
    site = await Site.create({ name: 'Test Site' });
    journals = jest.spyOn(journalService, 'createJournalTransaction').mockResolvedValue({});
    jest.spyOn(proappsClient, 'notifyStatus').mockResolvedValue({ ok: true, error: null });
    // the four accounts exist; only the depreciation start is under test
    jest.spyOn(Account, 'countDocuments').mockReturnValue({ session: async () => 4 });
  });

  const activate = async (acquisitionDate, depreciationStartDate = null) => {
    const asset = await Asset.create({
      site: site._id,
      externalId: 'form-1',
      source: 'jurnal',
      status: 'pending',
      code: 'U191R',
      name: 'Laptop',
      acquisitionDate,
      acquisitionCost: 12000000,
      netBookValue: 12000000,
    });
    const id = () => String(new mongoose.Types.ObjectId());
    await assetService.activateAsset(site.id, asset.id, {
      assetAccount: id(),
      creditAccount: id(),
      accumDeprAccount: id(),
      deprExpenseAccount: id(),
      depreciationMethod: 'straight_line',
      usefulLifeYears: 4,
      residualValue: 0,
      accumulatedDepreciation: 0,
      depreciationStartDate,
    });
    return Asset.findById(asset._id).setOptions({ autopopulate: false });
  };

  test('bought after the 15th: starts next month and books no catch-up', async () => {
    const asset = await activate(dayOfMonth(-1, 20));
    expect(asset.depreciationStartDate).toEqual(dayOfMonth(0, 1));
    expect(asset.accumulatedDepreciation).toBe(0);
    expect(journals).toHaveBeenCalledTimes(1);
    expect(asset.schedule.reduce((sum, row) => sum + row.months, 0)).toBe(48);
  });

  test('bought up to the 15th: starts on the first of that month and books the past month', async () => {
    const asset = await activate(dayOfMonth(-1, 15));
    expect(asset.depreciationStartDate).toEqual(dayOfMonth(-1, 1));
    expect(asset.accumulatedDepreciation).toBe(250000);
    expect(journals).toHaveBeenCalledTimes(2);
  });

  const lockMonth = (offset) =>
    AccountingPeriod.collection.insertOne({
      site: site._id,
      name: 'Terkunci',
      type: 'LOCK',
      isActive: true,
      deleted: false,
      startDate: dayOfMonth(offset, 1),
      endDate: new Date(dayOfMonth(offset + 1, 1).getTime() - 1),
    });

  test('an acquisition date in a locked period is refused and nothing is booked', async () => {
    await lockMonth(-1);
    await expect(activate(dayOfMonth(-1, 20))).rejects.toThrow('Tanggal perolehan berada dalam periode');
    expect(journals).not.toHaveBeenCalled();
    expect((await Asset.findOne({ code: 'U191R' })).status).toBe('pending');
  });

  test('a locked current month refuses only an activation with catch-up depreciation', async () => {
    await lockMonth(0);
    await expect(activate(dayOfMonth(-1, 5))).rejects.toThrow('penyusutan susulan');
    await Asset.deleteMany({});
    expect((await activate(dayOfMonth(-1, 20))).status).toBe('active');
  });

  test('a refused activation leaves no asset behind, here or in proapps', async () => {
    const createInProapps = jest.spyOn(proappsClient, 'createAsset');
    await lockMonth(-1);
    await expect(
      assetService.createAsset(site.id, {
        code: 'U191R-F3',
        name: 'Laptop',
        acquisitionDate: dayOfMonth(-1, 20),
        acquisitionCost: 12000000,
        activation: {
          assetAccount: String(new mongoose.Types.ObjectId()),
          creditAccount: String(new mongoose.Types.ObjectId()),
          accumDeprAccount: String(new mongoose.Types.ObjectId()),
          deprExpenseAccount: String(new mongoose.Types.ObjectId()),
          depreciationMethod: 'straight_line',
          usefulLifeYears: 4,
          residualValue: 0,
        },
      })
    ).rejects.toThrow('Tanggal perolehan berada dalam periode');
    expect(createInProapps).not.toHaveBeenCalled();
    expect(await Asset.countDocuments({ site: site._id })).toBe(0);
  });

  test('an imported opening asset with 0 depreciation keeps its full schedule and books the missed months', async () => {
    const id = () => String(new mongoose.Types.ObjectId());
    const session = await mongoose.startSession();
    let asset;
    await session.withTransaction(async () => {
      ({ asset } = await assetService.createImportedAsset(
        site.id,
        {
          code: 'AST/MSN/0001',
          name: 'Mesin lama',
          recordType: 'opening',
          acquisitionDate: dayOfMonth(-13, 10),
          acquisitionCost: 96000000,
          recordedDate: dayOfMonth(-1, 28),
          depreciationRemainderMonths: null,
          depreciationRemainderStartDate: null,
          openingEquityAccount: id(),
          activation: {
            assetAccount: id(),
            accumDeprAccount: id(),
            deprExpenseAccount: id(),
            depreciationMethod: 'straight_line',
            usefulLifeYears: 8,
            residualValue: 0,
            accumulatedDepreciation: 0,
            depreciationStartDate: dayOfMonth(-13, 1),
          },
        },
        null,
        session
      ));
      const through = dayOfMonth(-1, 1).toISOString().slice(0, 7);
      expect((await createCatchUpJournal(asset, site.id, null, session, through, 2)).amount).toBe(13000000);
    });
    await session.endSession();
    const saved = await Asset.findById(asset._id).setOptions({ autopopulate: false });
    expect(saved.monthlyEstimate).toBe(1000000);
    expect(saved.accumulatedDepreciation).toBe(13000000);
    expect(saved.netBookValue).toBe(83000000);
    expect(saved.schedule.reduce((sum, row) => sum + row.months, 0)).toBe(96);
  });

  test('a start date picked in the form is kept', async () => {
    const picked = dayOfMonth(-1, 20);
    const asset = await activate(picked, picked);
    expect(asset.depreciationStartDate).toEqual(picked);
    expect(asset.accumulatedDepreciation).toBe(250000);
  });
});
