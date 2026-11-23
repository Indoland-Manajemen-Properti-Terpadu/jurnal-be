/**
 * An amount in Indonesian words ("terbilang"), as printed under the total of a document:
 * 3318900 -> "Tiga juta tiga ratus delapan belas ribu sembilan ratus rupiah". Pure, unit tested.
 * Decimals are left out (documents print whole rupiah); negative amounts get "minus".
 */
const UNITS = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
const SCALES = [
  [1e12, 'triliun'],
  [1e9, 'miliar'],
  [1e6, 'juta'],
];

const words = (n) => {
  if (n < 12) return UNITS[n];
  if (n < 20) return `${UNITS[n - 10]} belas`;
  if (n < 100) return `${UNITS[Math.floor(n / 10)]} puluh ${words(n % 10)}`;
  if (n < 200) return `seratus ${words(n - 100)}`;
  if (n < 1000) return `${UNITS[Math.floor(n / 100)]} ratus ${words(n % 100)}`;
  if (n < 2000) return `seribu ${words(n - 1000)}`;
  if (n < 1e6) return `${words(Math.floor(n / 1000))} ribu ${words(n % 1000)}`;
  const [scale, name] = SCALES.find(([s]) => n >= s);
  return `${words(Math.floor(n / scale))} ${name} ${words(n % scale)}`;
};

/**
 * @param {number} amount
 * @param {string} [currency='rupiah']
 * @returns {string}
 */
const terbilang = (amount, currency = 'rupiah') => {
  const value = Math.floor(Math.abs(Number(amount) || 0));
  const text = value === 0 ? 'nol' : words(value).replace(/\s+/g, ' ').trim();
  const full = `${amount < 0 && value > 0 ? 'minus ' : ''}${text}${currency ? ` ${currency}` : ''}`;
  return full.charAt(0).toUpperCase() + full.slice(1);
};

module.exports = { terbilang };
