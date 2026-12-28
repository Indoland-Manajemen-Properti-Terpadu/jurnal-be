/** Category defaults used by the fixed-asset form and the PRO-191 import workbook. */
const ASSET_CATEGORIES = [
  { name: 'Peralatan kantor & IT', code: 'KTR', assetAccount: '1-20004', usefulLifeYears: 4, expenseAccount: '6-50002' },
  { name: 'Mesin & genset', code: 'MSN', assetAccount: '1-20003', usefulLifeYears: 8, expenseAccount: '6-50001' },
  { name: 'Peralatan engineering', code: 'ENG', assetAccount: '1-20005', usefulLifeYears: 4, expenseAccount: '6-50005' },
  { name: 'Peralatan safety', code: 'SFT', assetAccount: '1-20006', usefulLifeYears: 4, expenseAccount: '6-50004' },
  { name: 'Peralatan taman', code: 'TMN', assetAccount: '1-20007', usefulLifeYears: 4, expenseAccount: '6-50003' },
  { name: 'Kendaraan', code: 'KND', assetAccount: '1-20002', usefulLifeYears: 8, expenseAccount: null },
  { name: 'Building improvement', code: 'BGN', assetAccount: '1-20001', usefulLifeYears: 10, expenseAccount: '6-50000' },
  { name: 'Software', code: 'SWR', assetAccount: '1-20009', usefulLifeYears: 4, expenseAccount: '6-50006' },
  { name: 'Media promosi', code: 'PRM', assetAccount: '1-20008', usefulLifeYears: 4, expenseAccount: null },
];

const normalized = (value) =>
  String(value || '')
    .trim()
    .normalize('NFKC')
    .toLocaleLowerCase('id-ID');
const findAssetCategory = (name) =>
  ASSET_CATEGORIES.find((category) => normalized(category.name) === normalized(name)) || null;
const accumulatedAccountNumber = (category) => category.assetAccount.replace(/^1-200/, '1-201');

module.exports = { ASSET_CATEGORIES, findAssetCategory, accumulatedAccountNumber };
