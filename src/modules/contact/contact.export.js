const { DEFINITIONS, columnsOf, referenceOptions } = require('../productImport/productImport.columns');
const { createTemplateWorkbook } = require('../productImport/productImport.template');
const { DEFAULT_PAYMENT_TERM_DAYS } = require('./contact.constant');

const idOf = (value) => String(value?._id || value || '');
const atPath = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);

/** Refuse a lossy reimport when a contact uses fields the one-bank, simple-address template cannot represent. */
const importLimitations = (contact) => {
  const reasons = [];
  if (contact.bankAccounts?.length > 1) reasons.push('Kontak memiliki lebih dari satu rekening bank.');
  if (
    ['billing', 'shipping'].some((key) =>
      ['no', 'rt', 'rw', 'kelurahan', 'kecamatan'].some((field) => contact.addresses?.[key]?.detail?.[field])
    )
  ) {
    reasons.push('Kontak memiliki rincian alamat yang tidak tersedia pada template impor.');
  }
  return reasons.length ? `${reasons.join(' ')} Gunakan form kontak agar data tetap lengkap.` : '';
};

/** Build an Indonesian export using the same columns, text cell formats and references as the live contact import. */
const createContactExportWorkbook = (contacts, context) => {
  const definition = DEFINITIONS.CONTACT;
  const columns = columnsOf(definition);
  const rows = contacts.map((contact) =>
    columns.map((column) => {
      if (column.key === 'importError') return importLimitations(contact);
      const value = atPath(contact, column.path);
      if (column.key === 'termDays') return value ?? DEFAULT_PAYMENT_TERM_DAYS;
      if (column.type === 'boolean') return value === false ? 'Tidak' : 'Ya';
      if (column.key === 'email') return (value || []).join(', ');
      if (['contactType', 'contactGroups', 'arAccount', 'apAccount'].includes(column.key)) {
        const options = referenceOptions(column, context);
        const label = (item) => options.find((option) => option.id === idOf(item))?.value || idOf(item);
        return Array.isArray(value) ? value.map(label).join(', ') : label(value);
      }
      return value ?? '';
    })
  );
  return createTemplateWorkbook(
    {
      ...definition,
      columns,
      prefill: rows,
      intro:
        'Hasil ekspor mengikuti pencarian dan filter kontak. Impor membuat kontak baru, bukan memperbarui kontak lama. Kombinasi nama dan email yang sudah ada akan ditolak. Lihat kolom Pembatasan Impor sebelum mengunggah.',
    },
    context
  );
};

module.exports = { createContactExportWorkbook };
