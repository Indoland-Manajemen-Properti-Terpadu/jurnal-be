/** Summarize the tax components saved on purchase lines for print documents. */
const taxRowsOf = (items, money, { raw = false } = {}) => {
  const rows = new Map();
  (items || []).forEach((item) => {
    const named = [...(item.taxes || []), item.tax].filter(Boolean);
    (item.taxDetails || []).forEach((detail) => {
      if (!detail.amount) return;
      const id = String(detail.tax && (detail.tax._id || detail.tax.id || detail.tax));
      const setting = named.find((tax) => String(tax._id || tax.id || tax) === id);
      const ratio = Number(detail.dppNumerator || 1) / Number(detail.dppDenominator || 1);
      const label = detail.name || (setting && setting.name) || `Pajak ${detail.rate}%`;
      const key = `${id}:${detail.impact}:${ratio}`;
      const old = rows.get(key) || {
        label,
        ratio,
        numerator: detail.dppNumerator,
        denominator: detail.dppDenominator,
        dpp: 0,
        amount: 0,
      };
      old.dpp += Number(detail.dppAmount || 0);
      old.amount += Number(detail.amount);
      rows.set(key, old);
    });
  });
  return [...rows.values()].map(({ label, ratio, numerator, denominator, dpp, amount }) => {
    const formatted = amount < 0 ? `-${money(-amount)}` : money(amount);
    return [ratio === 1 ? label : `${label} (DPP ${numerator}/${denominator}: ${money(dpp)})`, raw ? amount : formatted];
  });
};

module.exports = { taxRowsOf };
