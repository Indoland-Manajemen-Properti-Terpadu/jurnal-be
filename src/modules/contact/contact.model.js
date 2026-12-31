const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const addressDetailSchema = new mongoose.Schema(
  {
    no: { type: String },
    rt: { type: String },
    rw: { type: String },
    zipCode: { type: String },
    kelurahan: { type: String },
    kecamatan: { type: String },
    city: { type: String },
    province: { type: String },
  },
  { _id: false }
);

const addressSchema = new mongoose.Schema(
  {
    general: { type: String },
    detail: addressDetailSchema,
  },
  { _id: false }
);

const shippingAddressSchema = new mongoose.Schema(
  {
    isSameAsBilling: { type: Boolean, default: true },
    general: { type: String },
    detail: addressDetailSchema,
  },
  { _id: false }
);

const bankAccountSchema = new mongoose.Schema(
  {
    bankName: { type: String, trim: true, required: true },
    branch: { type: String },
    accountHolder: { type: String, trim: true, required: true },
    accountNumber: { type: String, trim: true, required: true },
  },
  { _id: false }
);

const mappingAccountSchema = new mongoose.Schema(
  {
    arAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: true },
    apAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: true },
    defaultPaymentTerm: { type: Number, default: 30 },
  },
  { _id: false }
);

const contactSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: true },
    contactNumber: { type: String, unique: true },
    external_id: { type: String, trim: true, default: null },
    displayName: { type: String, required: true },
    contactType: [{ type: String, enum: ['Pelanggan', 'Supplier', 'Karyawan', 'Unit', 'Lainnya'] }],
    contactGroups: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ContactGroup', autopopulate: true }],
    fullName: {
      prefix: { type: String, trim: true },
      firstName: { type: String },
      middleName: { type: String },
      lastName: { type: String },
    },
    identity: {
      type: { type: String },
      number: { type: String },
    },
    emails: [{ type: String }],
    companyName: { type: String },
    phones: {
      mobile: { type: String },
      telephone: { type: String },
      fax: { type: String },
    },
    npwp: { type: String },
    addresses: {
      billing: addressSchema,
      shipping: shippingAddressSchema,
    },
    otherInfo: { type: String },
    bankAccounts: [bankAccountSchema],
    mappingAccount: mappingAccountSchema,
    // made automatically from another app (a vendor typed in proapps) with only a few fields; cleared when someone saves it here
    needsReview: { type: Boolean, default: false },
    createdFrom: { type: String, enum: ['proapps', null], default: null },
  },
  {
    timestamps: true,
  }
);

contactSchema.plugin(toJSON);
contactSchema.plugin(paginate);
contactSchema.plugin(autoPopulate);
contactSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

/**
 * Daily running counter backing the default contact number (YYYYMMDD-0001).
 * The counter is global because `contactNumber` is unique across all sites.
 */
const contactCounterSchema = new mongoose.Schema({
  _id: { type: String },
  seq: { type: Number, default: 0 },
});

const ContactCounter = mongoose.model('ContactCounter', contactCounterSchema);

const APP_TIMEZONE = 'Asia/Jakarta';

const getDateStamp = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const pick = (type) => parts.find((part) => part.type === type).value;
  return `${pick('year')}${pick('month')}${pick('day')}`;
};

/**
 * Generate the next default contact number for today, e.g. `20261103-0001`.
 * The increment is atomic, so concurrent creates and batch imports never get the same number.
 * @returns {Promise<string>}
 */
const generateContactNumber = async (session = null) => {
  const stamp = getDateStamp();
  const counter = await ContactCounter.findOneAndUpdate(
    { _id: stamp },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true, session }
  );
  return `${stamp}-${String(counter.seq).padStart(4, '0')}`;
};

contactSchema.pre('validate', async function () {
  if (!this.contactNumber) {
    this.contactNumber = await generateContactNumber(this.$session());
  }
});

// Soft-deleted (archived) contacts are hidden unless the query sets `deleted` explicitly.
const excludeArchived = function () {
  if (this.getQuery().deleted === undefined) {
    this.where({ deleted: false });
  }
};

contactSchema.pre('find', excludeArchived);

contactSchema.pre('findOne', excludeArchived);

contactSchema.pre('countDocuments', excludeArchived);

contactSchema.pre('findById', function () {
  this.where({ deleted: false });
});

contactSchema.index(
  { external_id: 1, site: 1 },
  { unique: true, partialFilterExpression: { deleted: false, external_id: { $type: 'string' } } }
);
// The aging report checks what changed since it was calculated.
contactSchema.index({ site: 1, updatedAt: 1 });

const Contact = mongoose.model('Contact', contactSchema);

module.exports = { Contact, contactSchema, ContactCounter, generateContactNumber };
