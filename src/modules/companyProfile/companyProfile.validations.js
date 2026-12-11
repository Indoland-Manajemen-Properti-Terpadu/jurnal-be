const Joi = require('joi');

const text = (max) => Joi.string().trim().max(max).allow('');

const updateCompanyProfile = {
  body: Joi.object()
    .keys({
      name: text(150),
      address: text(300),
      city: text(100),
      postalCode: text(10),
      npwp: text(30),
      phone: text(50),
      email: Joi.string().trim().email().max(150).allow(''),
      website: text(150),
      // null takes the logo off; a new logo is uploaded with POST /logo
      logo: Joi.valid(null),
    })
    .min(1),
};

module.exports = { updateCompanyProfile };
