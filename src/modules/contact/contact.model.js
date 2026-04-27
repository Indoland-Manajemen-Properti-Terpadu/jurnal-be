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
    maxReceivable: {
      isActive: { type: Boolean, default: false },
      amount: { type: Number, default: 0 },
    },
    maxPayable: {
      isActive: { type: Boolean, default: false },
      amount: { type: Number, default: 0 },
    },
    defaultPaymentTerm: { type: Number, default: 30 },
  },
  { _id: false }
);

const contactSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: true },
    contactNumber: { type: String, unique: true },
    displayName: { type: String, required: true },
    contactType: [{ type: String, enum: ['Pelanggan', 'Supplier', 'Karyawan', 'Lainnya'] }],
    contactGroups: [{ type: String }],
    fullName: {
      prefix: { type: String },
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

contactSchema.path('contactGroups').validate((value) => !value || value.length <= 3, 'Maximum 3 contact groups allowed');

contactSchema.pre('validate', async function (next) {
  if (!this.contactNumber) {
    let unique = false;
    while (!unique) {
      const generated = `CNT-${Date.now()}-${Math.floor(Math.random() * 10000)
        .toString()
        .padStart(4, '0')}`;
      // eslint-disable-next-line no-await-in-loop
      const exist = await this.constructor.findOne({ contactNumber: generated });
      if (!exist) {
        this.contactNumber = generated;
        unique = true;
      }
    }
  }
  next();
});

contactSchema.pre('find', function () {
  this.where({ deleted: false });
});

contactSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

contactSchema.pre('findById', function () {
  this.where({ deleted: false });
});

const Contact = mongoose.model('Contact', contactSchema);

module.exports = { Contact, contactSchema };
