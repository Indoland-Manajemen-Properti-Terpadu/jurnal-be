const moment = require('moment');
const XLSX = require('xlsx');
const crypto = require('crypto');
const { computeSaleTotals } = require('./sale.calc');
const { effectiveTaxRate, taxTypeForExpense } = require('../tax/tax.type');
const { headerFields } = require('./saleImport.columns');

const text = (value) => String(value ?? '').trim();
const keyOf = (value) => text(value).toLocaleLowerCase('id');
const idOf = (value) => String(value._id);
const match = (items, label, field, row) => {
  const candidates = items.filter((item) => keyOf(item.importLabel || item.name || item.displayName) === keyOf(label));
  if (candidates.length !== 1)
    row.errors.push({ field, message: candidates.length ? 'Pilihan tidak unik.' : 'Tidak ditemukan atau tidak aktif.' });
  return candidates[0];
};
const parseDate = (value, field, row) => {
  let date;
  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) date = moment(`${parsed.y}-${parsed.m}-${parsed.d}`, 'YYYY-M-D', true);
  } else {
    date = moment(text(value), ['YYYY-MM-DD', 'DD/MM/YYYY', 'D/M/YYYY'], true);
  }
  if (!date?.isValid()) row.errors.push({ field, message: 'Tanggal tidak valid. Gunakan DD/MM/YYYY.' });
  return date?.isValid() ? date.format('YYYY-MM-DD') : null;
};
const parseNumber = (value, field, row, { positive = false, integer = false } = {}) => {
  const raw = text(value);
  const parts = raw.split('.');
  const digits = (part) => part.length > 0 && [...part].every((char) => char >= '0' && char <= '9');
  if (parts.length > 2 || parts.some((part) => !digits(part)) || (typeof value === 'string' && parts[1]?.length === 3)) {
    row.errors.push({ field, message: 'Gunakan angka tanpa Rp atau pemisah ribuan.' });
    return null;
  }
  const amount = Number(raw);
  if (integer && Number.isFinite(amount) && !Number.isInteger(amount)) {
    row.errors.push({ field, message: 'Qty harus bilangan bulat.' });
    return null;
  }
  if (!Number.isFinite(amount) || (positive && amount <= 0))
    row.errors.push({ field, message: 'Nilai harus lebih dari nol.' });
  return amount;
};
const parseBoolean = (value, field, row) => {
  const v = keyOf(value);
  if (!v || v === 'tidak') return false;
  if (v === 'ya') return true;
  row.errors.push({ field, message: 'Pilih Ya atau Tidak.' });
  return false;
};

/** Validate each source row and combine lines by invoice number without dropping source locations. */
const inspectRows = (rows, context) => {
  const invoices = new Map();
  const existing = new Set(context.existing.map((item) => keyOf(item.transactionNumber)));
  const taxes = context.taxes.map((tax) => ({ ...tax, importLabel: `${tax.name} (${effectiveTaxRate(tax)}%)` }));
  rows.forEach((row) => {
    const v = row.values;
    const number = text(v.transactionNumber);
    if (!number) row.errors.push({ field: 'transactionNumber', message: 'Nomor Faktur wajib diisi.' });
    if (existing.has(keyOf(number))) row.errors.push({ field: 'transactionNumber', message: 'Nomor Faktur sudah dipakai.' });
    if (!invoices.has(keyOf(number))) invoices.set(keyOf(number), { number, rows: [], values: {} });
    const invoice = invoices.get(keyOf(number));
    invoice.rows.push(row);
    headerFields.forEach((field) => {
      const value = text(v[field]);
      if (!value) return;
      if (invoice.values[field] && text(invoice.values[field]) !== value) {
        row.errors.push({ field, message: 'Nilai tingkat faktur berbeda dari baris sebelumnya.' });
      } else if (invoice.rows.length > 1 && !invoice.values[field]) {
        row.errors.push({ field, message: 'Isi data tingkat faktur di baris pertama faktur.' });
      } else invoice.values[field] = v[field];
    });
    const product = text(v.product) ? match(context.products, v.product, 'product', row) : null;
    if (!product) row.errors.push({ field: 'product', message: 'Produk / Jasa wajib diisi.' });
    const quantity = parseNumber(v.quantity, 'quantity', row, { positive: true, integer: true });
    const unitPrice = parseNumber(
      text(v.unitPrice) === '' ? product?.sellingInfo?.unitPrice : v.unitPrice,
      'unitPrice',
      row
    );
    if (unitPrice === null) row.errors.push({ field: 'unitPrice', message: 'Harga Satuan wajib diisi.' });
    const firstTaxLabel = text(v.tax);
    const secondTaxLabel = text(v.secondTax);
    const productTax = product?.sellingInfo?.salesTax;
    let firstTax = null;
    if (firstTaxLabel && keyOf(firstTaxLabel) !== keyOf('Tanpa Pajak')) firstTax = match(taxes, firstTaxLabel, 'tax', row);
    else if (!firstTaxLabel && productTax)
      firstTax = taxes.find((tax) => idOf(tax) === String(productTax._id || productTax));
    if (!firstTaxLabel && productTax && !firstTax)
      row.errors.push({ field: 'tax', message: 'Pajak bawaan produk sudah tidak aktif atau tidak ditemukan.' });
    const secondTax = secondTaxLabel ? match(taxes, secondTaxLabel, 'secondTax', row) : null;
    if (secondTax && (!firstTax || idOf(secondTax) === idOf(firstTax)))
      row.errors.push({ field: 'secondTax', message: 'Pajak Kedua harus berbeda dan Pajak pertama wajib diisi.' });
    if (text(v.isPriceIncludeTax)) {
      const flag = parseBoolean(v.isPriceIncludeTax, 'isPriceIncludeTax', row);
      if (invoice.includeTax !== undefined && invoice.includeTax !== flag)
        row.errors.push({ field: 'isPriceIncludeTax', message: 'Harga Termasuk Pajak harus sama untuk satu faktur.' });
      invoice.includeTax = flag;
    }
    // eslint-disable-next-line no-param-reassign
    row.item = {
      product: product && idOf(product),
      description: text(v.description) || product?.description || '',
      quantity,
      unitPrice,
      taxes: [firstTax, secondTax].filter(Boolean).map(idOf),
    };
  });
  [...invoices.values()].forEach((invoice) => {
    const first = invoice.rows[0];
    const v = invoice.values;
    if (!v.customer) first.errors.push({ field: 'customer', message: 'Pelanggan wajib diisi.' });
    if (!v.transactionDate) first.errors.push({ field: 'transactionDate', message: 'Tanggal Transaksi wajib diisi.' });
    const customer = v.customer ? match(context.customers, v.customer, 'customer', first) : null;
    const transactionDate = v.transactionDate ? parseDate(v.transactionDate, 'transactionDate', first) : null;
    const openingDate = context.opening?.period ? moment(context.opening.period).format('YYYY-MM-DD') : null;
    const isLegacy = Boolean(transactionDate && openingDate && transactionDate <= openingDate);
    if (isLegacy)
      invoice.rows.forEach((row) => {
        const product = context.products.find((candidate) => idOf(candidate) === row.item.product);
        if (product && !product.sellingInfo?.accountReceivable && !context.defaultAr)
          row.errors.push({ field: 'product', message: 'Akun Piutang belum diatur untuk faktur lama.' });
      });
    const term = v.paymentTerm ? match(context.terms, v.paymentTerm, 'paymentTerm', first) : null;
    const days = term?.days ?? customer?.mappingAccount?.defaultPaymentTerm ?? 0;
    let dueDate = null;
    if (v.dueDate) dueDate = parseDate(v.dueDate, 'dueDate', first);
    else if (transactionDate) dueDate = moment(transactionDate).add(days, 'days').format('YYYY-MM-DD');
    if (dueDate && transactionDate && dueDate < transactionDate)
      first.errors.push({ field: 'dueDate', message: 'Jatuh tempo tidak boleh sebelum tanggal transaksi.' });
    if (
      transactionDate &&
      !isLegacy &&
      context.locked.some((period) => moment(transactionDate).isBetween(period.startDate, period.endDate, 'day', '[]'))
    )
      first.errors.push({ field: 'transactionDate', message: 'Tanggal berada dalam periode yang ditutup atau dikunci.' });
    let discountType = null;
    if (keyOf(v.discountType) === 'persentase') discountType = 'percentage';
    if (keyOf(v.discountType) === 'nominal') discountType = 'nominal';
    if (v.discountType && !discountType)
      first.errors.push({ field: 'discountType', message: 'Pilih Persentase atau Nominal.' });
    const discountValue = parseNumber(v.discountValue || '0', 'discountValue', first) ?? 0;
    if (discountValue > 0 && !discountType)
      first.errors.push({ field: 'discountType', message: 'Tipe Diskon wajib diisi.' });
    if (discountType === 'percentage' && discountValue > 100)
      first.errors.push({ field: 'discountValue', message: 'Diskon persentase maksimal 100%.' });
    const status = keyOf(v.status) === 'draf' ? 'DRAFT' : 'SENT';
    if (v.status && !['draf', 'terbit'].includes(keyOf(v.status)))
      first.errors.push({ field: 'status', message: 'Pilih Terbit atau Draf.' });
    const paidAmount = parseNumber(v.paidAmount || '0', 'paidAmount', first) ?? 0;
    if (paidAmount > 0 && !isLegacy)
      first.errors.push({ field: 'paidAmount', message: 'Sudah Dibayar hanya untuk faktur lama.' });
    if (isLegacy && status === 'DRAFT')
      first.errors.push({ field: 'status', message: 'Faktur lama tidak boleh disimpan sebagai Draf.' });
    const taxHasOtherBase = invoice.rows.some((row) =>
      row.item.taxes.some((id) => {
        const tax = taxes.find((candidate) => idOf(candidate) === id);
        return tax && Number(tax.dppNumerator || 1) !== Number(tax.dppDenominator || 1);
      })
    );
    const otherTaxBase = text(v.otherTaxBase) ? parseBoolean(v.otherTaxBase, 'otherTaxBase', first) : taxHasOtherBase;
    if (text(v.otherTaxBase) && otherTaxBase !== taxHasOtherBase)
      first.errors.push({ field: 'otherTaxBase', message: 'DPP Nilai Lain harus sesuai dengan pajak yang dipilih.' });
    if (invoice.rows.every((row) => !row.errors.length)) {
      const items = invoice.rows.map((row) => row.item);
      const taxMap = new Map(taxes.map((tax) => [idOf(tax), tax]));
      const calculated = computeSaleTotals({
        items: items.map((item) => ({
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          taxes: item.taxes.map((id) => ({
            id,
            name: taxMap.get(id).name,
            rate: effectiveTaxRate(taxMap.get(id)) / 100,
            effect: taxTypeForExpense(taxMap.get(id)) === 'ppn' ? 'add' : 'deduct',
          })),
        })),
        isPriceIncludeTax: invoice.includeTax || false,
        discountType,
        discountValue,
        precision: context.precision,
      });
      if (calculated.finalAmount <= 0)
        first.errors.push({ field: 'discountValue', message: 'Total faktur harus lebih dari nol.' });
      if (paidAmount >= calculated.finalAmount)
        first.errors.push({ field: 'paidAmount', message: 'Sudah Dibayar harus lebih kecil dari total faktur.' });
      // eslint-disable-next-line no-param-reassign
      invoice.total = calculated.finalAmount;
    }
    // eslint-disable-next-line no-param-reassign
    invoice.payload = {
      transactionNumber: invoice.number,
      importKey: crypto.createHash('sha256').update(keyOf(invoice.number)).digest('hex'),
      customer: customer && idOf(customer),
      transactionDate,
      paymentTerm: term && idOf(term),
      dueDate,
      billingAddress: v.billingAddress || customer?.addresses?.billing?.general || '',
      unitTower: v.unitTower || '',
      customerRefNumber: v.customerRefNumber || '',
      taxInvoiceSerial: v.taxInvoiceSerial || '',
      otherTaxBase,
      isPriceIncludeTax: invoice.includeTax || false,
      isLegacy,
      initialPaidAmount: isLegacy ? paidAmount : 0,
      discountType,
      discountValue,
      message: v.message || '',
      memo: v.memo || '',
      status,
      items: invoice.rows.map((row) => row.item),
    };
  });
  return { rows, invoices: [...invoices.values()] };
};

module.exports = { inspectRows };
