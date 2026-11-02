const mongoose = require('mongoose');
const crypto = require('crypto');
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
    bankName: { type: String },
    branch: { type: String },
    accountHolder: { type: String },
    accountNumber: { type: String },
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
      prefix: { type: String, enum: ['Bapak', 'Ibu', 'Nona'] },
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

contactSchema.pre('validate', async function (next) {
  if (!this.contactNumber) {
    this.contactNumber = `CNT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  }
  next();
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

const Contact = mongoose.model('Contact', contactSchema);

module.exports = { Contact, contactSchema };
