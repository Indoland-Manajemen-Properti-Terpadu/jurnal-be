const fs = require('fs');
const path = require('path');
const setupTestDB = require('../utils/setupTestDB');
const { Site } = require('../../src/models/site.model');
const { Account } = require('../../src/modules/account/account.model');
const { AccountMapping } = require('../../src/modules/setting/setting.model');
const { Tax } = require('../../src/modules/tax/tax.model');
const taxService = require('../../src/modules/tax/tax.service');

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

describe('taxService.ensureTax', () => {
  let site;
  let ppnAccount;

  beforeEach(async () => {
    site = await Site.create({ name: 'Test Site' });
    ppnAccount = await Account.create({ site: site._id, name: 'PPN Keluaran', accountNumber: '2-10301' });
  });

  const mapPpnAccount = () =>
    AccountMapping.create({
      site: site._id,
      key: 'sales_tax_payable',
      label: 'PPN Keluaran',
      group: 'sales',
      account: ppnAccount._id,
      isDebit: false,
    });

  test('creates the PPN on the sales tax payable account when none matches', async () => {
    await mapPpnAccount();

    const { tax, created } = await taxService.ensureTax(site._id.toString(), { rate: 11 });

    expect(created).toBe(true);
    expect(tax.name).toBe('PPN 11%');
    expect(tax.salesAccount._id.toString()).toBe(ppnAccount._id.toString());
  });

  test('returns the existing PPN with the same rate instead of creating another', async () => {
    await mapPpnAccount();
    const existing = await Tax.create({ site: site._id, name: 'PPN', rate: 11 });

    const { tax, created } = await taxService.ensureTax(site._id.toString(), { rate: 11 });

    expect(created).toBe(false);
    expect(tax._id.toString()).toBe(existing._id.toString());
    expect(await Tax.countDocuments({ site: site._id })).toBe(1);
  });

  test('refuses to create the tax when the PPN account is not mapped', async () => {
    await expect(taxService.ensureTax(site._id.toString(), { rate: 11 })).rejects.toThrow('sales_tax_payable');
    expect(await Tax.countDocuments({ site: site._id })).toBe(0);
  });
});
