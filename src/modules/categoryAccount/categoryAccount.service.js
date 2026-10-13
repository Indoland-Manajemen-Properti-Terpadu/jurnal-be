const { CategoryAccount } = require('./categoryAccount.model');

module.exports.getCategoryAccounts = async () => {
  const categories = await CategoryAccount.find({});
  return categories;
};

module.exports.findByCategoryID = async (catID) => {
  const option = { categoryID: catID };
  const category = await CategoryAccount.findOne(option);
  return category;
};
