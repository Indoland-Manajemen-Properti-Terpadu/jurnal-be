const idOf = (value) => String(value?._id || value || '');
const lineBalance = (item) =>
  Number(item.amount || 0) -
  Number(item.discountAmount || 0) +
  Number(item.taxAmount || 0) -
  Number(item.withholdingAmount || 0);

/** Allocate an old invoice's initial payment across its receivable accounts at site precision. */
const groupLegacyReceivables = (invoices, context) => {
  const balances = new Map();
  const products = new Map(context.products.map((product) => [idOf(product), product]));
  const unit = 10 ** context.precision;
  invoices.forEach((invoice) => {
    const items = invoice.calculated?.items || invoice.items || [];
    const amounts = items.map((item) => Math.round(lineBalance(item) * unit));
    const gross = amounts.reduce((sum, amount) => sum + amount, 0);
    const paidTotal = Math.round(Number(invoice.payload?.initialPaidAmount ?? invoice.initialPaidAmount ?? 0) * unit);
    let paidLeft = paidTotal;
    items.forEach((item, index) => {
      const account = idOf(
        item.accountReceivable || products.get(idOf(item.product))?.sellingInfo?.accountReceivable || context.defaultAr
      );
      const amount = amounts[index];
      let paid = 0;
      if (index === items.length - 1) paid = paidLeft;
      else if (gross > 0) paid = Math.min(paidLeft, Math.round((paidTotal * amount) / gross));
      paidLeft -= paid;
      balances.set(account, (balances.get(account) || 0) + (amount - paid) / unit);
    });
  });
  return balances;
};

const legacyBalanceWarnings = (invoices, context) => {
  const balanceByAccount = groupLegacyReceivables(invoices, context);
  const openingByAccount = new Map((context.opening?.accounts || []).map((item) => [idOf(item.account), item]));
  return [...balanceByAccount]
    .map(([id, invoicesBalance]) => {
      const account = context.accounts.find((item) => idOf(item) === id);
      const opening = openingByAccount.get(id);
      const openingBalance = Number(opening?.debit || 0) - Number(opening?.credit || 0);
      return {
        account: account?.accountNumber || id,
        invoiceBalance: invoicesBalance,
        openingBalance,
        message:
          Math.round((invoicesBalance - openingBalance) * 10 ** context.precision) === 0
            ? null
            : `Sisa faktur lama pada akun ${account?.accountNumber || id} berbeda dari Saldo Awal.`,
      };
    })
    .filter((warning) => warning.message);
};

module.exports = { groupLegacyReceivables, legacyBalanceWarnings };
