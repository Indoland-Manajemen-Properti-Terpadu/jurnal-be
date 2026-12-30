const Joi = require('joi');

const text = (max) => Joi.string().trim().max(max).allow('');

const updateCompanyProfile = {
  body: Joi.object()
    .keys({
      name: text(150),
      is_profit: Joi.boolean().strict(),
      address: text(300),
      city: text(100),
      postalCode: text(10)
        .pattern(/^[0-9]{5}$/)
        .messages({ 'string.pattern.base': 'Kode pos harus berisi tepat 5 digit angka.' }),
      // Keep the legacy 15-digit representation accepted by existing company documents.
      npwp: text(30)
        .pattern(/^(?:[0-9]{15,16}|[0-9]{2}\.[0-9]{3}\.[0-9]{3}\.[0-9]-[0-9]{3}\.[0-9]{3})$/)
        .messages({
          'string.pattern.base': 'NPWP harus berisi 15 atau 16 digit angka, atau memakai format 00.000.000.0-000.000.',
        }),
      phone: text(50),
      email: Joi.string().trim().email().max(150).allow(''),
      website: text(150),
      // null takes the logo off; a new logo is uploaded with POST /logo
      logo: Joi.valid(null),
    })
    .min(1),
};

module.exports = { updateCompanyProfile };
