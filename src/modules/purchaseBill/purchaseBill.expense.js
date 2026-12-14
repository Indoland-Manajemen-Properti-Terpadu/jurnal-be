const { roundMoney } = require('../../utils/money');

const EXPENSE_CATEGORIES = [
  { id: 'listrik', name: 'Listrik', accountNumber: '5-10001' },
  { id: 'air-pam', name: 'Air PAM', accountNumber: '5-10002' },
  { id: 'internet-telepon', name: 'Internet & telepon', accountNumber: '6-20003' },
  { id: 'kebersihan-chemical', name: 'Kebersihan & chemical', accountNumber: '6-40001' },
  { id: 'keamanan', name: 'Keamanan', accountNumber: '6-40002' },
  { id: 'pest-control', name: 'Pest control', accountNumber: '6-40004' },
  { id: 'pembuangan-sampah', name: 'Pembuangan sampah', accountNumber: '6-40005' },
  { id: 'perbaikan-fasilitas', name: 'Perbaikan fasilitas gedung', accountNumber: '6-30012' },
  { id: 'konsultan-notaris', name: 'Konsultan, notaris, perizinan', accountNumber: '6-40006' },
  { id: 'sewa-peralatan', name: 'Sewa peralatan', accountNumber: '6-60000' },
  { id: 'langganan-software', name: 'Langganan software', accountNumber: '6-60001' },
  { id: 'atk-perlengkapan', name: 'ATK & perlengkapan kantor', accountNumber: '6-60003' },
  { id: 'transport', name: 'Transport (BBM, parkir, tol)', accountNumber: '6-20005' },
  { id: 'konsumsi-rumah-tangga', name: 'Konsumsi & rumah tangga kantor', accountNumber: '6-20006' },
  { id: 'retribusi-pajak', name: 'Retribusi & pajak lainnya', accountNumber: '6-60005' },
];

const EXPENSE_PPH = {
  none: { rate: 0, accountNumber: null, taxCode: '' },
  pph23: { rate: 2, accountNumber: '2-50003', taxCode: 'PPh 23' },
  pph21: { rate: 2.5, accountNumber: '2-50001', taxCode: 'PPh 21' },
};

const EXPENSE_PPN_ACCOUNT_NUMBER = '1-10407';

const isExpenseAccountSelectable = (account) => {
  if (!account || account.isArchived || account.isHead) return false;
  const accountNumber = String(account.accountNumber || '');
  const blockedName =
    /(penyusutan|depresiasi|amortisasi|depreciation|amortization|amortisation|diskon\s+pembelian|retur\s+pembelian|purchase\s+discount|purchase\s+return)/i.test(
      String(account.name || '')
    );
  return /^[56]-/.test(accountNumber) && !blockedName;
};

/** Use the supplier's payable account, or the site's mapping for an unpaid expense. */
const resolveExpensePayableAccountId = async (paidDirect, vendorAccountId, getMappedAccount) => {
  if (paidDirect) return null;
  return vendorAccountId || getMappedAccount();
};

/** Calculate each expense line from its configured VAT and withholding tax rates. */
const calculateExpense = ({ lines, pphType = 'none' }, precision = 2) => {
  const legacyPph = EXPENSE_PPH[pphType];
  if (!legacyPph) throw new Error('Jenis PPh tidak dikenal');
  const pricedLines = lines.map((line) => {
    const gross = roundMoney(line.gross, precision);
    let ppnRate = 0;
    if (Number.isFinite(Number(line.ppnRate))) {
      ppnRate = Number(line.ppnRate);
    } else if (line.ppn) {
      ppnRate = 11;
    }
    const pphRate = Number.isFinite(Number(line.pphRate)) ? Number(line.pphRate) : legacyPph.rate;
    const amount = ppnRate > 0 ? roundMoney(gross / (1 + ppnRate / 100), precision) : gross;
    const taxAmount = ppnRate > 0 ? roundMoney(gross - amount, precision) : 0;
    const withholdingAmount = roundMoney((amount * pphRate) / 100, precision);
    return { ...line, gross, amount, taxAmount, ppnRate, pphRate, withholdingAmount };
  });
  const sum = (values) =>
    roundMoney(
      values.reduce((total, value) => total + value, 0),
      precision
    );
  const subtotal = sum(pricedLines.map((line) => line.amount));
  const taxAmount = sum(pricedLines.map((line) => line.taxAmount));
  const total = sum([subtotal, taxAmount]);
  const withholdingAmount = sum(pricedLines.map((line) => line.withholdingAmount));
  const withholdingRates = [...new Set(pricedLines.filter((line) => line.pphRate > 0).map((line) => line.pphRate))];
  const withholdingCodes = [
    ...new Set(
      pricedLines
        .filter((line) => line.pphRate > 0)
        .map((line) => line.pphTaxCode || legacyPph.taxCode)
        .filter(Boolean)
    ),
  ];
  let withholdingValue = 0;
  if (withholdingRates.length === 1) {
    [withholdingValue] = withholdingRates;
  } else if (withholdingRates.length > 1) {
    withholdingValue = null;
  }
  return {
    lines: pricedLines,
    subtotal,
    taxAmount,
    total,
    withholdingType: withholdingAmount ? 'percentage' : null,
    withholdingValue,
    withholdingAmount,
    withholdingTaxCode: withholdingCodes.join(', '),
    finalAmount: roundMoney(total - withholdingAmount, precision),
  };
};

const applyExpensePricing = (items, pricedLines) =>
  items.map((item, index) => {
    const line = pricedLines[index];
    return {
      ...item,
      account: line.expenseAccount,
      expensePpn: Boolean(line.ppn),
      expenseTaxAccount: line.expenseTaxAccount,
      ...(Object.prototype.hasOwnProperty.call(line, 'ppnTaxId') && { tax: line.ppnTaxId || null }),
      ...(Object.prototype.hasOwnProperty.call(line, 'pphTaxId') && {
        expenseWithholdingTax: line.pphTaxId || null,
        expenseWithholdingAccount: line.expenseWithholdingAccount || null,
        expenseWithholdingAmount: line.withholdingAmount || 0,
      }),
      amount: line.amount,
      unitPrice: line.amount,
      taxAmount: line.taxAmount,
    };
  });

module.exports = {
  EXPENSE_CATEGORIES,
  EXPENSE_PPH,
  EXPENSE_PPN_ACCOUNT_NUMBER,
  isExpenseAccountSelectable,
  resolveExpensePayableAccountId,
  calculateExpense,
  applyExpensePricing,
};
