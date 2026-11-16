/**
 * Master data rules for products, units and product categories. Pure (no mongoose) so they can be unit tested.
 */

/** Highest unit price accepted (Rp 999.999.999.999). Keeps prices well inside JavaScript's safe number range. */
const MAX_UNIT_PRICE = 999999999999;

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Mongo condition matching a name / code exactly, ignoring case and surrounding spaces. */
const exactTextMatcher = (value) => new RegExp(`^\\s*${escapeRegex(String(value).trim())}\\s*$`, 'i');

/** Trimmed text, or null when empty. */
const normalizeText = (value) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text || null;
};

/** True when two texts are the same ignoring case and surrounding spaces. */
const isSameText = (a, b) => {
  const left = normalizeText(a);
  const right = normalizeText(b);
  if (left === null || right === null) return left === right;
  return left.toLowerCase() === right.toLowerCase();
};

/**
 * Whether a text field has to be checked for duplicates on save:
 * only when it is filled and differs from the stored value, so editing other fields of a record that
 * already holds a duplicate (data saved before this rule) is not blocked.
 */
const needsUniqueCheck = (value, existingValue) => {
  if (!normalizeText(value)) return false;
  if (existingValue === undefined) return true;
  return !isSameText(value, existingValue);
};

const inUseMessage = (label, name, productCount) =>
  `${label} "${name}" tidak bisa dihapus karena masih dipakai ${productCount} produk. ` +
  `Ganti ${label.toLowerCase()} pada produk tersebut terlebih dahulu`;

const DUPLICATE_MESSAGES = {
  unit: (name) => `Satuan "${name}" sudah ada`,
  unitDeleted: (name) =>
    `Nama satuan "${name}" masih dipakai satuan yang sudah dihapus. Gunakan nama lain atau buat satuan baru dengan nama itu`,
  category: (name) => `Kategori "${name}" sudah ada`,
  productName: (name) => `Nama produk "${name}" sudah dipakai produk lain. Gunakan nama yang berbeda`,
  sku: (sku, productName) => `SKU "${sku}" sudah dipakai produk "${productName}". Gunakan SKU yang berbeda`,
};

const formatPrice = (value) => value.toLocaleString('id-ID');

/** Joi messages for unit price fields. */
const UNIT_PRICE_MESSAGES = {
  'number.base': 'Harga harus berupa angka',
  'number.min': 'Harga tidak boleh negatif',
  'number.max': `Harga maksimal ${formatPrice(MAX_UNIT_PRICE)}`,
  'number.unsafe': `Harga maksimal ${formatPrice(MAX_UNIT_PRICE)}`,
  'number.infinity': `Harga maksimal ${formatPrice(MAX_UNIT_PRICE)}`,
};

module.exports = {
  MAX_UNIT_PRICE,
  UNIT_PRICE_MESSAGES,
  DUPLICATE_MESSAGES,
  escapeRegex,
  exactTextMatcher,
  normalizeText,
  isSameText,
  needsUniqueCheck,
  inUseMessage,
};
