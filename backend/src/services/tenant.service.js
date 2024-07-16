const { Tenant } = require("../models")

const getTenants = async (req, res) => {
  const tenants = await Tenant.find({})

  return tenants
}

module.exports = {
  getTenants
}
