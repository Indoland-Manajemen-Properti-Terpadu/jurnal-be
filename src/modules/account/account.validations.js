const Joi = require('joi');
const { ASSET_ACCOUNT_CATEGORIES } = require('../asset/asset.constant');
const { PRODUCT_ACCOUNT_RULES } = require('../product/product.accounts');
const { objectId } = require('../../validations/custom.validation');
const { MAX_ACCOUNT_NAME_LENGTH } = require('./account.constant');

const name = Joi.string()
  .trim()
  .max(MAX_ACCOUNT_NAME_LENGTH)
  .messages({
    'string.empty': 'Nama akun wajib diisi',
    'string.max': `Nama akun maksimal ${MAX_ACCOUNT_NAME_LENGTH} karakter`,
  });

module.exports.createAccount = {
  body: Joi.object().keys({
    name: name.required(),
    accountNumber: Joi.string().required(),
    category: Joi.string().custom(objectId),
    // derived from the category (Kas & Bank); client input is ignored
    isBankAndCash: Joi.any().strip(),
    depositMaturityDate: Joi.date().iso().allow(null),
    isBankAccount: Joi.boolean(),
    isContra: Joi.boolean().default(false),
    defaultTax: Joi.string().custom(objectId).allow('', null),
    desc: Joi.string().allow('', null),
    isAllUser: Joi.boolean().default(true),
    allowedUsers: Joi.array().items(Joi.string().custom(objectId)),
    allowedRoles: Joi.array().items(Joi.string().custom(objectId)),
    headAccountId: Joi.string().custom(objectId).allow(null),
    subAccountId: Joi.string().custom(objectId).allow(null),
    // derived from the hierarchy (head/sub), client input is ignored
    level: Joi.any().strip(),
    type: Joi.string().allow('', null),
  }),
};

module.exports.updateAccount = {
  params: Joi.object().keys({
    accountId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    name,
    accountNumber: Joi.string(),
    category: Joi.string().custom(objectId),
    // derived from the category (Kas & Bank); client input is ignored
    isBankAndCash: Joi.any().strip(),
    depositMaturityDate: Joi.date().iso().allow(null),
    isBankAccount: Joi.boolean(),
    isContra: Joi.boolean(),
    defaultTax: Joi.string().custom(objectId).allow('', null),
    desc: Joi.string().allow('', null),
    isAllUser: Joi.boolean(),
    allowedUsers: Joi.array().items(Joi.string().custom(objectId)),
    allowedRoles: Joi.array().items(Joi.string().custom(objectId)),
    // Omitted or null detaches from the current head; send its id to keep it. Sub accounts stay attached.
    headAccountId: Joi.string().custom(objectId).allow(null).default(null),
    type: Joi.string().allow('', null),
  }),
};

module.exports.deleteAccount = {
  body: Joi.object().keys({
    accountIds: Joi.array().items(Joi.string().custom(objectId)).min(1).unique().required(),
  }),
};

module.exports.draftInitCashAccount = {
  body: Joi.object().keys({
    period: Joi.string().required(),
    balances: Joi.array()
      .items(
        Joi.object().keys({
          account: Joi.string().required().custom(objectId),
          debit: Joi.number().min(0).default(0),
          credit: Joi.number().min(0).default(0),
        })
      )
      .default([]),
  }),
};

module.exports.commitCashAccount = {
  params: Joi.object().keys({
    draftId: Joi.string().custom(objectId),
  }),
  body: Joi.object().keys({
    period: Joi.date().iso().required(),
    balances: Joi.array()
      .items(
        Joi.object().keys({
          account: Joi.string().required().custom(objectId),
          debit: Joi.number().min(0).default(0),
          credit: Joi.number().min(0).default(0),
        })
      )
      .required(),
  }),
};

module.exports.getCategoryInfo = {
  params: Joi.object().keys({
    categoryId: Joi.string().custom(objectId).required(),
  }),
  query: Joi.object().keys({
    excludeAccountId: Joi.string().custom(objectId).allow('', null),
  }),
};

module.exports.getFilteredAccounts = {
  query: Joi.object().keys({
    category: Joi.string().valid('AR', 'AP').required(),
  }),
};

module.exports.getSimpleAccounts = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    // debit / credit: normal balance. Product types use the same category rules as product create/update.
    // tax_sales / tax_purchase: accounts a tax may use (tax form), the usual ones first with isSuggested
    // fixed_asset / accumulated_depreciation / depreciation_expense: categories allowed for the asset form's accounts
    type: Joi.string()
      .valid(
        'debit',
        'credit',
        ...Object.keys(PRODUCT_ACCOUNT_RULES),
        'tax_sales',
        'tax_purchase',
        'tax_withholding_purchase',
        ...Object.keys(ASSET_ACCOUNT_CATEGORIES)
      )
      .allow(''),
    isBankAndCash: Joi.boolean(),
    // Cash receipt pickers must not post directly to clearing/transit accounts.
    excludeClearingAccounts: Joi.boolean().default(false),
    // accounts of an open petty cash fund are hidden unless asked for
    includePettyCashAccount: Joi.boolean().default(false),
    // head accounts only group sub accounts and cannot be posted to
    includeHeadAccount: Joi.boolean().default(false),
  }),
};

module.exports.resetAccount = {
  body: Joi.object().keys({
    confirmed: Joi.boolean().default(true),
  }),
};

module.exports.importAccountFile = {
  file: Joi.object().keys({ path: Joi.string().required(), originalname: Joi.string().required() }).unknown(true).required(),
};

module.exports.confirmImportAccount = {
  body: Joi.object().keys({
    correctData: Joi.array().items(Joi.object().unknown(true)).min(1).max(5000),
    previewToken: Joi.string().max(4096),
  }),
};
