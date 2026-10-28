const objectId = (value, helpers) => {
  if (typeof value !== 'string' || !value.match(/^[0-9a-fA-F]{24}$/)) {
    return helpers.message('"{{#label}}" must be a valid mongo id');
  }
  return value;
};

const password = (value, helpers) => {
  if (typeof value !== 'string' || value.length < 8) {
    return helpers.message('password must be at least 8 characters');
  }
  if (!value.match(/\d/) || !value.match(/[a-zA-Z]/)) {
    return helpers.message('password must contain at least 1 letter and 1 number');
  }
  return value;
};

const modelValidate = (Model, field) => async (value, helpers) => {
  if (!value) return value;
  const model = await Model.findOne({ [field]: value });
  if (!model) return helpers.message(`{{#label}}: {{#value}} not found`);
  return value;
};

module.exports = {
  objectId,
  password,
  modelValidate,
};
