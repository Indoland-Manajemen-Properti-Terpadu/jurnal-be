const INVALID_PRICE = 'Isi angka nol atau positif tanpa pemisah ribuan (contoh 10000 atau 10000.50).';
const GROUPED_PRICE =
  'Harga teks ambigu karena memakai titik seperti pemisah ribuan. Tulis tanpa pemisah ribuan, contoh 10000 atau 10000.50.';

/** Reject ambiguous Indonesian grouping in text, while retaining actual numeric Excel cells and raw decimals. */
const priceInputError = (input) => {
  if (typeof input === 'number') return Number.isFinite(input) && input >= 0 ? null : INVALID_PRICE;
  const text = String(input ?? '').trim();
  if (!text) return null;
  const parts = text.split('.');
  const grouped =
    parts.length > 1 &&
    /^\d{1,3}$/.test(parts[0]) &&
    Number(parts[0]) > 0 &&
    parts.slice(1).every((part) => /^\d{3}$/.test(part));
  if (grouped) return GROUPED_PRICE;
  if (parts.length > 2 || !parts.every((part) => /^\d+$/.test(part)) || !Number.isFinite(Number(text))) return INVALID_PRICE;
  return null;
};

module.exports = { priceInputError };
