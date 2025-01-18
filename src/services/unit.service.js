const { Tenant } = require('../models');
const { Unit } = require('../models/unit.model');

const getUnits = async (req, res) => {
  const units = await Unit.find({});

  return units;
};

const createUnit = async (body) => {
  const createUnit = await Unit.create(body);

  return createUnit;
};

const updateTenantUnit = async (body) => {
  const unitName = body.unit;
  const unitTenant = body.tenant;

  const unit = await Unit.findOne({ name: unitName });
  const tenant = await Tenant.findOne({ nik: unitTenant });
  if (unit && tenant) {
    await Unit.findByIdAndUpdate({ _id: unit.id }, { tenant: tenant.id });
  }
};

module.exports = {
  getUnits,
  createUnit,
  updateTenantUnit,
};
