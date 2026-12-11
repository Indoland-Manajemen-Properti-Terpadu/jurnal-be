const { Contact } = require('../contact/contact.model');
const { contactToVendor } = require('./asset.info');

/**
 * Give assets that are tied to a supplier contact the contact's current data, so a vendor edited in Contacts
 * shows up on the asset and its journals. The stored vendor text stays as the fallback (no contact, or the
 * contact is archived). Works on documents and plain objects; `vendor` is replaced in place and not saved.
 * @param {Object[]} assets
 * @returns {Promise<Object[]>}
 */
const withLiveVendor = async (assets) => {
  const ids = [...new Set(assets.filter((asset) => asset.vendorContact).map((asset) => String(asset.vendorContact)))];
  if (ids.length === 0) return assets;

  const contacts = await Contact.find({ _id: { $in: ids } })
    .setOptions({ autopopulate: false })
    .select('displayName phones emails addresses')
    .lean();
  const vendorById = new Map(contacts.map((contact) => [String(contact._id), contactToVendor(contact)]));
  assets.forEach((asset) => {
    const vendor = asset.vendorContact && vendorById.get(String(asset.vendorContact));
    // eslint-disable-next-line no-param-reassign
    if (vendor) asset.vendor = vendor;
  });
  return assets;
};

module.exports = { withLiveVendor };
