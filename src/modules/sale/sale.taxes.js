const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { Tax } = require('../tax/tax.model');
const { taxTypeForExpense, effectiveTaxRate } = require('../tax/tax.type');

const idOf = (value) => String((value && (value._id || value.id)) || value || '');

/** Resolve selected taxes once per document, checking site and activity before pricing. */
const rateSaleItems = async (items, site) => {
  if (!items.some((item) => Array.isArray(item.taxes))) return null;
  const selected = [
    ...new Set(
      items
        .flatMap((item) => item.taxes || [])
        .filter(Boolean)
        .map(idOf)
    ),
  ];
  const taxes = selected.length
    ? await Tax.find({ _id: { $in: selected }, site, deleted: false, isActive: { $ne: false } }).setOptions({
        autopopulate: false,
      })
    : [];
  const byId = new Map(taxes.map((tax) => [idOf(tax), tax]));
  if (byId.size !== selected.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Ada pajak penjualan yang tidak aktif atau tidak ditemukan di site ini');
  }
  return items.map((item) => {
    if (!Array.isArray(item.taxes)) return item;
    const ids = item.taxes.filter(Boolean).map(idOf);
    if (new Set(ids).size !== ids.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pajak pada satu baris penjualan tidak boleh dobel');
    }
    return {
      ...item,
      taxes: ids.map((id) => {
        const tax = byId.get(id);
        return {
          id,
          name: tax.name,
          rate: effectiveTaxRate(tax) / 100,
          effect: taxTypeForExpense(tax) === 'ppn' ? 'add' : 'deduct',
        };
      }),
    };
  });
};

module.exports = { rateSaleItems, idOf };
