const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { normalizeBankAccounts, getNpwpError } = require('./contact.rules');

const addressDetail = Joi.object().keys({
  no: Joi.string().allow('', null).label('Nomor'),
  rt: Joi.string().allow('', null).label('RT'),
  rw: Joi.string().allow('', null).label('RW'),
  zipCode: Joi.string().allow('', null).label('Kode pos'),
  kelurahan: Joi.string().allow('', null).label('Kelurahan'),
  kecamatan: Joi.string().allow('', null).label('Kecamatan'),
  city: Joi.string().allow('', null).label('Kota / kabupaten'),
  province: Joi.string().allow('', null).label('Provinsi'),
});

const contactBody = Joi.object()
  .keys({
    external_id: Joi.string().allow('', null).label('Kode eksternal'),
    displayName: Joi.string().required().label('Nama tampilan'),
    contactType: Joi.array()
      .items(Joi.string().valid('Pelanggan', 'Supplier', 'Karyawan', 'Unit', 'Lainnya').label('Tipe kontak'))
      .min(1)
      .required()
      .label('Tipe kontak'),
    contactGroups: Joi.array().items(Joi.string().custom(objectId)).max(3).label('Grup kontak'),
    fullName: Joi.object()
      .keys({
        prefix: Joi.string().trim().allow('', null).label('Sapaan'),
        firstName: Joi.string().allow('', null).label('Nama depan'),
        middleName: Joi.string().allow('', null).label('Nama tengah'),
        lastName: Joi.string().allow('', null).label('Nama belakang'),
      })
      .allow(null)
      .label('Nama kontak'),
    identity: Joi.object()
      .keys({
        type: Joi.string().allow('', null).label('Jenis identitas'),
        number: Joi.string().allow('', null).label('Nomor identitas'),
      })
      .allow(null)
      .label('Identitas'),
    emails: Joi.array().items(Joi.string().email().label('Email')).min(1).required().label('Email'),
    companyName: Joi.string().allow('', null).label('Nama perusahaan'),
    phones: Joi.object()
      .keys({
        mobile: Joi.string().allow('', null).label('No. handphone'),
        telephone: Joi.string().allow('', null).label('No. telepon'),
        fax: Joi.string().allow('', null).label('Faks'),
      })
      .allow(null)
      .label('Telepon'),
    npwp: Joi.string().allow('', null).label('NPWP'),
    addresses: Joi.alternatives().try(
      Joi.string().allow('', null),
      Joi.object().keys({
        billing: Joi.object()
          .keys({
            general: Joi.string().allow('', null),
            detail: addressDetail,
          })
          .allow(null),
        shipping: Joi.object()
          .keys({
            isSameAsBilling: Joi.boolean(),
            general: Joi.string().allow('', null),
            detail: addressDetail,
          })
          .allow(null),
      })
    ),
    otherInfo: Joi.string().allow('', null).label('Catatan'),
    bankAccounts: Joi.array()
      .items(
        Joi.object().keys({
          bankName: Joi.string().allow('', null).label('Nama bank'),
          branch: Joi.string().allow('', null).label('Kantor cabang'),
          accountHolder: Joi.string().allow('', null).label('Atas nama'),
          accountNumber: Joi.string().allow('', null).label('Nomor rekening'),
        })
      )
      .label('Rekening bank')
      .custom((accounts, helpers) => {
        try {
          return normalizeBankAccounts(accounts);
        } catch (error) {
          return helpers.message(error.message);
        }
      }),
    mappingAccount: Joi.object()
      .keys({
        arAccount: Joi.string().custom(objectId).allow('', null).label('Akun piutang'),
        apAccount: Joi.string().custom(objectId).allow('', null).label('Akun hutang'),
        defaultPaymentTerm: Joi.number().default(30).label('Termin'),
      })
      .allow(null)
      .label('Pemetaan akun'),
  })
  .messages({
    'any.required': '{{#label}} wajib diisi.',
    'any.only': '{{#label}} harus salah satu dari {{#valids}}.',
    'string.base': '{{#label}} harus berupa teks.',
    'string.empty': '{{#label}} wajib diisi.',
    'string.email': 'Alamat email tidak valid.',
    'array.base': '{{#label}} harus berupa daftar.',
    'array.min': '{{#label}} wajib diisi minimal {{#limit}} pilihan.',
    'array.max': '{{#label}} maksimal {{#limit}} pilihan.',
    'number.base': '{{#label}} harus berupa angka.',
    'boolean.base': '{{#label}} harus Ya atau Tidak.',
    'object.unknown': '{{#label}} tidak dikenali.',
  })
  .prefs({ errors: { wrap: { label: false } } });

/**
 * Same NPWP rule as the contact form and import. ProApps (API token, and the sync endpoint) keeps the loose rule so
 * existing integrations that send formatted NPWP are not broken.
 */
const strictNpwp = Joi.string()
  .allow('', null)
  .custom((value, helpers) => {
    if (helpers.prefs.context?.isApiToken) return value;
    const error = getNpwpError(value);
    return error ? helpers.message(error) : value;
  })
  .label('NPWP');
const formBody = contactBody.keys({ npwp: strictNpwp });

module.exports.createContact = {
  body: formBody,
};

module.exports.updateContact = {
  params: Joi.object().keys({
    contactId: Joi.string().custom(objectId).required(),
  }),
  body: formBody.fork(['displayName', 'contactType', 'emails'], (schema) => schema.optional()),
};

module.exports.updateContactByExternalId = {
  params: Joi.object().keys({
    externalId: Joi.string().required(),
  }),
  body: contactBody.fork(['displayName', 'contactType', 'emails'], (schema) => schema.optional()),
};

module.exports.syncContact = {
  body: contactBody
    .fork(['contactType', 'emails'], (schema) => schema.optional())
    .keys({
      external_id: Joi.string().required(),
    }),
};

module.exports.getContacts = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    contactType: Joi.string().trim().allow(''),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
    archived: Joi.boolean().default(false),
  }),
};

module.exports.getSimpleContacts = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
  }),
};

module.exports.exportContacts = {
  query: module.exports.getContacts.query,
};

module.exports.getContactDetail = {
  params: Joi.object().keys({
    contactId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.getContactDetailByExternalId = {
  params: Joi.object().keys({
    externalId: Joi.string().required(),
  }),
};

module.exports.archiveContact = {
  params: Joi.object().keys({
    contactId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.unarchiveContact = {
  params: Joi.object().keys({
    contactId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.createContactGroup = {
  body: Joi.object().keys({
    name: Joi.string().trim().required(),
  }),
};

module.exports.getContactGroups = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
  }),
};

module.exports.updateContactGroup = {
  params: Joi.object().keys({
    groupId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    name: Joi.string().trim().required(),
  }),
};

module.exports.deleteContactGroup = {
  params: Joi.object().keys({
    groupId: Joi.string().custom(objectId).required(),
  }),
};
