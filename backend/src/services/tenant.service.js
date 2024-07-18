const { Tenant } = require("../models")

const getTenants = async (req, res) => {
  const tenants = await Tenant.find({})

  return tenants
}

const createTenant = async (body) => {
  const createTenant = await Tenant.create(body)

  return createTenant
}

module.exports = {
  getTenants,
  createTenant
}
