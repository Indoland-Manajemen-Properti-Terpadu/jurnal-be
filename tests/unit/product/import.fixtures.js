const id = (number) => String(number).padStart(24, '0');
const context = {
  existing: [],
  codes: ['GDG-009'],
  categories: [{ _id: id(1), name: 'Utility', description: 'Teknik' }],
  units: [
    { _id: id(2), name: 'PCS', description: 'Buah' },
    { _id: id(12), name: 'Box' },
  ],
  taxes: [{ _id: id(3), name: 'PPN 11%' }],
  users: [{ _id: id(10), name: 'PIC Gudang', email: 'pic@example.com' }],
  contactGroups: [{ _id: id(11), name: 'Vendor' }],
  tags: [
    { _id: id(14), name: 'Proyek A' },
    { _id: id(15), name: 'Lantai 3' },
  ],
  accounts: [
    { _id: id(4), accountNumber: '6-10001', name: 'Biaya', category: { categoryID: 'BOP', name: 'Beban' } },
    { _id: id(5), accountNumber: '4-10001', name: 'Penjualan', category: { categoryID: 'PDP', name: 'Pendapatan' } },
    { _id: id(6), accountNumber: '1-30001', name: 'Persediaan', category: { categoryID: 'PSD', name: 'Persediaan' } },
    { _id: id(7), accountNumber: '1-10001', name: 'Head', subAccount: [id(8)], category: { categoryID: 'BOP' } },
    { _id: id(8), accountNumber: '6-10002', name: 'Arsip', isArchived: true, category: { categoryID: 'BOP' } },
    { _id: id(9), accountNumber: '1-20001', name: 'Piutang', category: { categoryID: 'AR', name: 'Piutang' } },
    { _id: id(13), accountNumber: '2-10001', name: 'Hutang', category: { categoryID: 'AP', name: 'Hutang' } },
  ],
};
const validValues = (kind, name = 'Baru') => {
  if (kind === 'CONTACT')
    return { displayName: name, contactType: 'Pelanggan', email: `${name.replace(/\s/g, '')}@example.com` };
  if (kind === 'PRODUCT')
    return {
      name,
      productType: 'Barang',
      productCategory: 'Utility',
      isPurchased: 'Ya',
      purchaseUnit: 'Box',
      purchaseAccount: '6-10001',
      inventoryAccount: '1-30001',
    };
  return { name };
};
module.exports = { id, context, validValues };
