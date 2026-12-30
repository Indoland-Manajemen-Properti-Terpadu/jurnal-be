const normalizeTagName = (name) => String(name).trim();

const tagKey = (name) => normalizeTagName(name).toLocaleLowerCase();

const parseProductTags = (value) => {
  const tags = typeof value === 'string' ? JSON.parse(value) : value;
  if (!Array.isArray(tags)) throw new Error('Tag produk harus berupa daftar');
  const seen = new Set();
  return tags.map((tag) => {
    if (typeof tag !== 'string') throw new Error('Tag produk harus berupa teks');
    const name = normalizeTagName(tag);
    if (!name || name.length > 40 || name.includes(',')) {
      throw new Error('Nama tag wajib diisi, maksimal 40 karakter, dan tidak boleh mengandung koma');
    }
    const key = tagKey(name);
    if (seen.has(key)) throw new Error('Tag yang sama tidak boleh dipilih dua kali');
    seen.add(key);
    return name;
  });
};

module.exports = { normalizeTagName, tagKey, parseProductTags };
