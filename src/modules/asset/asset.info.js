/**
 * Pure helpers for the descriptive data of an asset (vendor, location, photos, brand, ...) that proapps keeps
 * and journals show. No mongoose, so they can be unit tested.
 */

/** Asset condition as proapps names it. */
const ASSET_CONDITION = ['new', 'second', 'refurbished'];

const VENDOR_KEYS = ['name', 'phone', 'email', 'address'];

/** Descriptive fields, kept on the asset as sent. Locked for assets whose master data lives in proapps. */
const DETAIL_FIELDS = [
  'brand',
  'modelType',
  'serialNumber',
  'warrantyUntil',
  'condition',
  'location',
  'vendor',
  'vendorContactId',
  'photos',
];

/** The most photos proapps allows per asset. */
const MAX_PHOTOS = 5;

/** proapps fills required columns it has no value for with a dash; that means empty. */
const cleanText = (value) => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text === '' || text === '-' ? null : text;
};

/**
 * Origin (scheme + host) of the proapps API, used to turn the `/storage/...` paths proapps sends into links.
 * @param {string} [apiUrl] - e.g. https://proapps.id/api/v1
 * @returns {string|null}
 */
const proappsOrigin = (apiUrl) => {
  try {
    return apiUrl ? new URL(apiUrl).origin : null;
  } catch (error) {
    return null;
  }
};

/**
 * Absolute http(s) link of a photo, or null when it cannot be made one (other schemes, a path without a known origin).
 * @param {string} value - absolute URL or a path starting with `/`
 * @param {string|null} origin
 * @returns {string|null}
 */
const photoUrl = (value, origin) => {
  const text = cleanText(value);
  if (!text) return null;
  try {
    const url = text.startsWith('/') && !text.startsWith('//') ? new URL(text, origin || undefined) : new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch (error) {
    return null;
  }
};

const cleanVendor = (vendor) => {
  if (!vendor) return null;
  const cleaned = Object.fromEntries(VENDOR_KEYS.map((key) => [key, cleanText(vendor[key])]));
  return VENDOR_KEYS.every((key) => cleaned[key] === null) ? null : cleaned;
};

/** Billing address of a contact on one line: street, city, province, postal code. */
const billingAddress = (billing) => {
  if (!billing) return null;
  const detail = billing.detail || {};
  const parts = [billing.general, detail.city, detail.province, detail.zipCode].map(cleanText).filter(Boolean);
  return parts.length ? parts.join(', ') : null;
};

/**
 * The vendor text of an asset, copied from a contact (the contact stays the source of truth for editing).
 * @param {Object} contact - plain contact
 * @returns {Object|null}
 */
const contactToVendor = (contact) =>
  cleanVendor({
    name: contact.displayName,
    phone: contact.phones && (contact.phones.mobile || contact.phones.telephone),
    email: contact.emails && contact.emails[0],
    address: billingAddress(contact.addresses && contact.addresses.billing),
  });

/**
 * Payload of the supplier contact made for a vendor typed as text. An email that is not valid is left out,
 * because contact edits would later fail on it.
 * @param {Object} vendor - cleaned vendor with a name
 * @returns {Object}
 */
const vendorToContactPayload = (vendor) => ({
  displayName: vendor.name,
  // a vendor is a business: the company name starts as the vendor name
  companyName: vendor.name,
  contactType: ['Supplier'],
  emails: vendor.email && /^\S+@\S+\.\S+$/.test(vendor.email) ? [vendor.email] : [],
  phones: vendor.phone ? { mobile: vendor.phone } : {},
  addresses: vendor.address ? { billing: { general: vendor.address }, shipping: { isSameAsBilling: true } } : {},
  // only a few fields are known, so finance is told to complete it
  needsReview: true,
  createdFrom: 'proapps',
});

/**
 * Descriptive fields in the shape stored on the asset. Only the fields present in `input` come back, so a
 * partial payload (an older proapps, an edit of one field) never wipes the others.
 * @param {Object} input
 * @param {string|null} [origin] - proapps origin for relative photo paths
 * @returns {Object}
 */
const normalizeDetails = (input = {}, origin = null) => {
  const out = {};
  ['brand', 'modelType', 'serialNumber', 'location'].forEach((key) => {
    if (input[key] !== undefined) out[key] = cleanText(input[key]);
  });
  if (input.warrantyUntil !== undefined) out.warrantyUntil = input.warrantyUntil || null;
  if (input.condition !== undefined) {
    const condition = cleanText(input.condition);
    out.condition = ASSET_CONDITION.includes(condition) ? condition : null;
  }
  if (input.vendor !== undefined) out.vendor = cleanVendor(input.vendor);
  if (input.photos !== undefined) {
    out.photos = [...new Set((input.photos || []).map((photo) => photoUrl(photo, origin)).filter(Boolean))].slice(
      0,
      MAX_PHOTOS
    );
  }
  return out;
};

/**
 * The asset block shown on the journals it created: what finance needs to recognise the asset.
 * @param {Object} asset - plain asset
 * @returns {Object}
 */
const buildAssetInfo = (asset) => ({
  id: String(asset._id || asset.id),
  code: asset.code,
  name: asset.name,
  categoryName: asset.categoryName || null,
  // proapps calls it "Spesifikasi" (`specification`); it arrives as `notes`
  notes: asset.notes || null,
  brand: asset.brand || null,
  modelType: asset.modelType || null,
  serialNumber: asset.serialNumber || null,
  condition: asset.condition || null,
  location: asset.location || null,
  vendor: asset.vendor || null,
  vendorContact: asset.vendorContact ? String(asset.vendorContact) : null,
  photos: asset.photos || [],
});

module.exports = {
  ASSET_CONDITION,
  DETAIL_FIELDS,
  MAX_PHOTOS,
  proappsOrigin,
  photoUrl,
  normalizeDetails,
  contactToVendor,
  billingAddress,
  vendorToContactPayload,
  buildAssetInfo,
};
