/**
 * Rules of the company logo (pure, unit tested): which images are accepted and how a stored logo is embedded in a
 * PDF (a data URI, so Chromium does not have to fetch it).
 */
const LOGO_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const LOGO_MAX_BYTES = 1024 * 1024;

/** Why an uploaded file cannot be the logo, or null when it can. */
const logoFileError = (file) => {
  if (!file) return 'Pilih berkas logo';
  if (!LOGO_MIME_TYPES.includes(file.mimetype)) return 'Logo harus berupa gambar PNG, JPG, atau WEBP';
  if (file.size > LOGO_MAX_BYTES) return 'Ukuran logo maksimal 1MB';
  return null;
};

/** `data:<mime>;base64,...` of an image buffer; null without content. */
const toDataUri = (buffer, mimeType) =>
  buffer && buffer.length && LOGO_MIME_TYPES.includes(mimeType)
    ? `data:${mimeType};base64,${Buffer.from(buffer).toString('base64')}`
    : null;

module.exports = { LOGO_MIME_TYPES, LOGO_MAX_BYTES, logoFileError, toDataUri };
