/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { Contact } = require('./contact.model');
const { ContactGroup } = require('./contactGroup.model');
const { Account } = require('../account/account.model');
const { AccountMapping } = require('../setting/setting.model');
const ApiError = require('../../utils/ApiError');
const { removeFile } = require('../../utils/multer');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
  return new mongoose.Types.ObjectId(value);
};

const TEMPLATE_COLUMNS = [
  'Display Name',
  'Contact Type',
  'Contact Groups',
  'Prefix',
  'First Name',
  'Middle Name',
  'Last Name',
  'Identity Type',
  'Identity Number',
  'Emails',
  'Company Name',
  'Mobile Phone',
  'Telephone',
  'Fax',
  'NPWP',
  'Billing Address',
  'Billing No',
  'Billing RT',
  'Billing RW',
  'Billing Zip Code',
  'Billing Kelurahan',
  'Billing Kecamatan',
  'Billing City',
  'Billing Province',
  'Shipping Same As Billing',
  'Shipping Address',
  'Shipping No',
  'Shipping RT',
  'Shipping RW',
  'Shipping Zip Code',
  'Shipping Kelurahan',
  'Shipping Kecamatan',
  'Shipping City',
  'Shipping Province',
  'Other Info',
  'Bank Name',
  'Bank Branch',
  'Bank Account Holder',
  'Bank Account Number',
  'AR Account Code',
  'AP Account Code',
  'Default Payment Term',
];

const REQUIRED_TEMPLATE_COLUMNS = ['Display Name'];

const splitByComma = (value) =>
  String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const parseContactGroupValues = (value) => {
  const values = Array.isArray(value) ? value : splitByComma(value);
  return values.map((item) => (typeof item === 'string' ? item.trim() : String(item || '').trim())).filter(Boolean);
};

const toBoolean = (value, fallback = false) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return ['true', '1', 'yes', 'ya', 'y'].includes(normalized);
  }
  return fallback;
};

const toNumber = (value, fallback = 0) => {
  if (value === '' || value === null || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? fallback : parsed;
};

const getSiteContactGroups = async (siteObjectId) => {
  return ContactGroup.find({ site: siteObjectId });
};

const findDuplicateContactGroupByName = async (siteObjectId, name, excludeId = null) => {
  const allGroups = await getSiteContactGroups(siteObjectId);
  const normalizedName = name.toLowerCase();
  return (
    allGroups.find((group) => {
      if (excludeId && String(group._id) === String(excludeId)) return false;
      return group.name.toLowerCase() === normalizedName;
    }) || null
  );
};

const findContactGroupsByNames = async (siteObjectId, names) => {
  if (!names.length) return [];

  const allGroups = await getSiteContactGroups(siteObjectId);
  const wantedNames = new Set(names.map((name) => name.toLowerCase()));
  return allGroups.filter((group) => wantedNames.has(group.name.toLowerCase()));
};

const findSoftDeletedContactGroupByName = async (siteObjectId, name) => {
  const deletedGroups = await ContactGroup.collection.find({ site: siteObjectId, deleted: true }).toArray();
  const normalizedName = name.toLowerCase();
  return deletedGroups.find((group) => String(group.name || '').toLowerCase() === normalizedName) || null;
};

const resolveContactGroupIds = async ({ siteObjectId, contactGroups, groupMapByLowerName = null }) => {
  const parsedGroups = parseContactGroupValues(contactGroups);

  if (parsedGroups.length > 3) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Maximum 3 contact groups allowed');
  }

  if (!parsedGroups.length) return [];

  const uniqueParsedGroups = [...new Set(parsedGroups)];
  const groupObjectIds = [];
  const groupNames = [];

  uniqueParsedGroups.forEach((item) => {
    if (mongoose.Types.ObjectId.isValid(item)) {
      groupObjectIds.push(item);
    } else {
      groupNames.push(item);
    }
  });

  const groupIds = [];

  if (groupObjectIds.length) {
    const existingGroups = await ContactGroup.find({
      site: siteObjectId,
      _id: { $in: groupObjectIds.map((id) => toObjectId(id, 'contactGroupId')) },
    });

    const foundGroupIds = new Set(existingGroups.map((group) => String(group._id)));
    const invalidIds = groupObjectIds.filter((groupId) => !foundGroupIds.has(String(groupId)));

    if (invalidIds.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Contact group not found: ${invalidIds.join(', ')}`);
    }

    groupIds.push(...existingGroups.map((group) => group._id));
  }

  if (groupNames.length) {
    const groupDocs = groupMapByLowerName
      ? groupNames.map((name) => groupMapByLowerName[name.toLowerCase()]).filter(Boolean)
      : await findContactGroupsByNames(siteObjectId, groupNames);

    const groupByName = groupDocs.reduce((acc, group) => {
      acc[group.name.toLowerCase()] = group;
      return acc;
    }, {});

    const missingNames = groupNames.filter((name) => !groupByName[name.toLowerCase()]);
    if (missingNames.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Contact group not found: ${missingNames.join(', ')}`);
    }

    groupIds.push(...groupNames.map((name) => groupByName[name.toLowerCase()]._id));
  }

  return [...new Set(groupIds.map((groupId) => String(groupId)))].map((groupId) => toObjectId(groupId, 'contactGroupId'));
};

const normalizeAddress = (address = {}, fallbackIsSameAsBilling = true) => {
  if (!address || typeof address !== 'object') {
    return {
      isSameAsBilling: fallbackIsSameAsBilling,
      general: '',
      detail: {},
    };
  }

  return {
    isSameAsBilling: address.isSameAsBilling !== undefined ? toBoolean(address.isSameAsBilling) : fallbackIsSameAsBilling,
    general: address.general || '',
    detail: {
      no: address.detail?.no || '',
      rt: address.detail?.rt || '',
      rw: address.detail?.rw || '',
      zipCode: address.detail?.zipCode || '',
      kelurahan: address.detail?.kelurahan || '',
      kecamatan: address.detail?.kecamatan || '',
      city: address.detail?.city || '',
      province: address.detail?.province || '',
    },
  };
};

const normalizeAddresses = (addresses = {}) => {
  if (typeof addresses === 'string') {
    return {
      billing: { general: addresses, detail: {} },
      shipping: { isSameAsBilling: true, general: addresses, detail: {} },
    };
  }

  const billing = normalizeAddress(addresses.billing || {}, true);
  const shipping = normalizeAddress(addresses.shipping || {}, true);
  if (shipping.isSameAsBilling) {
    shipping.general = billing.general;
    shipping.detail = { ...billing.detail };
  }

  return {
    billing: {
      general: billing.general,
      detail: billing.detail,
    },
    shipping,
  };
};

const normalizeContactPayload = async (payload = {}, siteId, options = {}) => {
  const siteObjectId = toObjectId(siteId, 'siteId');
  const contactGroups = await resolveContactGroupIds({
    siteObjectId,
    contactGroups: payload.contactGroups,
    groupMapByLowerName: options.groupMapByLowerName || null,
  });
  const addresses = normalizeAddresses(payload.addresses || {});

  const mappingAccount = payload.mappingAccount || {};

  if (!mappingAccount.arAccount) {
    const arMapping = await AccountMapping.findOne({ site: siteObjectId, key: 'accounts_receivable' });
    if (arMapping && arMapping.account) {
      mappingAccount.arAccount = arMapping.account;
    }
  }

  if (!mappingAccount.apAccount) {
    const apMapping = await AccountMapping.findOne({ site: siteObjectId, key: 'accounts_payable' });
    if (apMapping && apMapping.account) {
      mappingAccount.apAccount = apMapping.account;
    }
  }

  return {
    ...payload,
    site: siteObjectId,
    contactType: Array.isArray(payload.contactType) ? payload.contactType : splitByComma(payload.contactType),
    contactGroups,
    emails: Array.isArray(payload.emails) ? payload.emails.filter(Boolean) : payload.emails,
    bankAccounts: Array.isArray(payload.bankAccounts) ? payload.bankAccounts : [],
    addresses,
    mappingAccount,
  };
};

const createTemplateWorkbook = (contactGroupNames = []) => {
  const workbook = new ExcelJS.Workbook();
  const templateSheet = workbook.addWorksheet('Contacts Template');
  templateSheet.addRow(TEMPLATE_COLUMNS);
  templateSheet.columns = TEMPLATE_COLUMNS.map((header) => ({ header, key: header, width: 24 }));

  const headerRow = templateSheet.getRow(1);
  TEMPLATE_COLUMNS.forEach((header, index) => {
    const columnIndex = index + 1;
    const isRequired = REQUIRED_TEMPLATE_COLUMNS.includes(header);
    const cell = headerRow.getCell(columnIndex);

    cell.value = isRequired ? `${header} *` : header;
    cell.font = isRequired ? { bold: true, color: { argb: 'FFC62828' } } : { bold: true };

    if (isRequired) {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFFFEBEE' },
      };
      cell.note = 'Required field';
    }
  });

  const optionsSheet = workbook.addWorksheet('Options');
  optionsSheet.state = 'hidden';

  const rowCount = 100;

  const contactTypeOptions = ['Pelanggan', 'Supplier', 'Karyawan', 'Lainnya'];
  const identityTypeOptions = ['KTP', 'SIM', 'Passport', 'Other'];
  const prefixOptions = ['Bapak', 'Ibu', 'Nona'];
  const booleanOptions = ['TRUE', 'FALSE'];
  const groupOptions = [...new Set(contactGroupNames.filter(Boolean))];

  contactTypeOptions.forEach((value, index) => {
    optionsSheet.getCell(`A${index + 1}`).value = value;
  });

  groupOptions.forEach((value, index) => {
    optionsSheet.getCell(`B${index + 1}`).value = value;
  });

  booleanOptions.forEach((value, index) => {
    optionsSheet.getCell(`C${index + 1}`).value = value;
  });

  identityTypeOptions.forEach((value, index) => {
    optionsSheet.getCell(`D${index + 1}`).value = value;
  });

  prefixOptions.forEach((value, index) => {
    optionsSheet.getCell(`E${index + 1}`).value = value;
  });

  const applyValidation = (columnName, formula, error) => {
    const col = TEMPLATE_COLUMNS.indexOf(columnName) + 1;
    for (let i = 2; i <= rowCount; i++) {
      templateSheet.getCell(i, col).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [formula],
        showErrorMessage: true,
        errorTitle: 'Invalid value',
        error,
      };
    }
  };

  applyValidation('Contact Type', `'Options'!$A$1:$A$${contactTypeOptions.length}`, 'Pilih jenis kontak yang tersedia');
  if (groupOptions.length) {
    applyValidation(
      'Contact Groups',
      `'Options'!$B$1:$B$${groupOptions.length}`,
      'Pilih Contact Group dari master data. Maksimal 3 group dipisahkan koma'
    );
  }
  applyValidation('Shipping Same As Billing', `'Options'!$C$1:$C$${booleanOptions.length}`, 'Pilih TRUE, FALSE');
  applyValidation('Identity Type', `'Options'!$D$1:$D$${identityTypeOptions.length}`, 'Pilih jenis identitas yang tersedia');
  applyValidation('Prefix', `'Options'!$E$1:$E$${prefixOptions.length}`, 'Pilih prefix yang tersedia');

  const instructionSheet = workbook.addWorksheet('Instructions');
  instructionSheet.addRows([
    ['Instructions'],
    ['1. Column with * (red header) is required.'],
    ['2. Contact Type: separate multiple values by comma (Pelanggan, Supplier, Karyawan, Lainnya).'],
    ['3. Contact Groups: maximum 3 values and must match Contact Group master data.'],
    ['4. Emails: separate multiple emails by comma.'],
    ['5. AR Account Code / AP Account Code must match Account Number in the same site.'],
    ['6. Shipping Same As Billing: use TRUE/FALSE.'],
    ['7. If one row fails validation, all rows will be canceled.'],
  ]);
  instructionSheet.state = 'hidden';

  return workbook;
};

const parseFileRows = async (filePath) => {
  const workbook = new ExcelJS.Workbook();
  const lowerPath = filePath.toLowerCase();
  if (lowerPath.endsWith('.csv')) {
    await workbook.csv.readFile(filePath);
  } else {
    await workbook.xlsx.readFile(filePath);
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) return [];

  const headerRow = worksheet.getRow(1);
  const headerMap = {};
  const normalizeHeader = (value) =>
    String(value || '')
      .replace(/\s*\*+\s*$/, '')
      .trim();
  headerRow.eachCell((cell, colNumber) => {
    if (cell.value) headerMap[normalizeHeader(cell.value)] = colNumber;
  });

  return worksheet
    .getRows(2, Math.max(worksheet.rowCount - 1, 0))
    ?.map((row) => {
      const getCell = (header) => {
        const col = headerMap[header];
        return col ? row.getCell(col).value : null;
      };

      return {
        displayName: getCell('Display Name'),
        contactType: getCell('Contact Type'),
        contactGroups: getCell('Contact Groups'),
        fullName: {
          prefix: getCell('Prefix'),
          firstName: getCell('First Name'),
          middleName: getCell('Middle Name'),
          lastName: getCell('Last Name'),
        },
        identity: {
          type: getCell('Identity Type'),
          number: getCell('Identity Number'),
        },
        emails: getCell('Emails'),
        companyName: getCell('Company Name'),
        phones: {
          mobile: getCell('Mobile Phone'),
          telephone: getCell('Telephone'),
          fax: getCell('Fax'),
        },
        npwp: getCell('NPWP'),
        addresses: {
          billing: {
            general: getCell('Billing Address'),
            detail: {
              no: getCell('Billing No'),
              rt: getCell('Billing RT'),
              rw: getCell('Billing RW'),
              zipCode: getCell('Billing Zip Code'),
              kelurahan: getCell('Billing Kelurahan'),
              kecamatan: getCell('Billing Kecamatan'),
              city: getCell('Billing City'),
              province: getCell('Billing Province'),
            },
          },
          shipping: {
            isSameAsBilling: toBoolean(getCell('Shipping Same As Billing'), true),
            general: getCell('Shipping Address'),
            detail: {
              no: getCell('Shipping No'),
              rt: getCell('Shipping RT'),
              rw: getCell('Shipping RW'),
              zipCode: getCell('Shipping Zip Code'),
              kelurahan: getCell('Shipping Kelurahan'),
              kecamatan: getCell('Shipping Kecamatan'),
              city: getCell('Shipping City'),
              province: getCell('Shipping Province'),
            },
          },
        },
        otherInfo: getCell('Other Info'),
        bankAccounts: [
          {
            bankName: getCell('Bank Name'),
            branch: getCell('Bank Branch'),
            accountHolder: getCell('Bank Account Holder'),
            accountNumber: getCell('Bank Account Number'),
          },
        ],
        mappingAccount: {
          arAccountCode: getCell('AR Account Code'),
          apAccountCode: getCell('AP Account Code'),
          defaultPaymentTerm: toNumber(getCell('Default Payment Term'), 30),
        },
      };
    })
    .filter((row) => row.displayName);
};

const resolveAccountMapping = async (siteId, rows) => {
  const accountCodes = new Set();
  rows.forEach((row) => {
    if (row.mappingAccount?.arAccountCode) accountCodes.add(String(row.mappingAccount.arAccountCode).trim());
    if (row.mappingAccount?.apAccountCode) accountCodes.add(String(row.mappingAccount.apAccountCode).trim());
  });

  if (accountCodes.size === 0) return {};

  const accounts = await Account.find({
    site: toObjectId(siteId, 'siteId'),
    accountNumber: { $in: [...accountCodes] },
    isArchived: { $ne: true },
  });

  return accounts.reduce((acc, item) => {
    acc[item.accountNumber] = item;
    return acc;
  }, {});
};

const resolveContactGroupMapping = async (siteId, rows) => {
  const groupNames = new Set();
  rows.forEach((row) => {
    parseContactGroupValues(row.contactGroups).forEach((item) => {
      if (!mongoose.Types.ObjectId.isValid(item)) {
        groupNames.add(item);
      }
    });
  });

  if (!groupNames.size) return {};

  const groups = await findContactGroupsByNames(toObjectId(siteId, 'siteId'), [...groupNames]);
  return groups.reduce((acc, group) => {
    acc[group.name.toLowerCase()] = group;
    return acc;
  }, {});
};

module.exports.createContactGroup = async (payload, siteId) => {
  const parsedSiteId = toObjectId(siteId, 'siteId');
  const name = String(payload.name || '').trim();

  if (!name) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Contact group name is required');
  }

  const existingGroup = await findDuplicateContactGroupByName(parsedSiteId, name);

  if (existingGroup) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Contact group name already exists');
  }

  const deletedGroup = await findSoftDeletedContactGroupByName(parsedSiteId, name);
  if (deletedGroup) {
    await ContactGroup.collection.updateOne(
      { _id: deletedGroup._id },
      {
        $set: {
          deleted: false,
          name,
          updatedAt: new Date(),
        },
        $unset: {
          deletedAt: '',
        },
      }
    );

    return ContactGroup.findOne({ _id: deletedGroup._id, site: parsedSiteId });
  }

  return ContactGroup.create({
    site: parsedSiteId,
    name,
  });
};

module.exports.getContactGroups = async (siteId) => {
  return ContactGroup.find({ site: toObjectId(siteId, 'siteId') }).sort({ name: 1, createdAt: -1 });
};

module.exports.updateContactGroupById = async (id, payload, siteId) => {
  const parsedSiteId = toObjectId(siteId, 'siteId');
  const groupId = toObjectId(id, 'contactGroupId');
  const name = String(payload.name || '').trim();

  if (!name) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Contact group name is required');
  }

  const contactGroup = await ContactGroup.findOne({ _id: groupId, site: parsedSiteId });
  if (!contactGroup) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Contact group not found');
  }

  const duplicateGroup = await findDuplicateContactGroupByName(parsedSiteId, name, contactGroup._id);

  if (duplicateGroup) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Contact group name already exists');
  }

  contactGroup.name = name;
  await contactGroup.save();
  return contactGroup;
};

module.exports.deleteContactGroupById = async (id, siteId) => {
  const parsedSiteId = toObjectId(siteId, 'siteId');
  const groupId = toObjectId(id, 'contactGroupId');
  const contactGroup = await ContactGroup.findOne({ _id: groupId, site: parsedSiteId });

  if (!contactGroup) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Contact group not found');
  }

  const relatedContactsCount = await Contact.countDocuments({
    site: parsedSiteId,
    deleted: { $ne: true },
    contactGroups: groupId,
  });

  if (relatedContactsCount > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Contact group cannot be deleted because it is used by one or more contacts');
  }

  await contactGroup.delete();
  return contactGroup;
};

module.exports.createContact = async (payload) => {
  const contactPayload = await normalizeContactPayload(
    {
      ...payload,
    },
    payload.site
  );
  const contact = await Contact.create(contactPayload);
  return contact;
};

module.exports.getContacts = async (siteId, options = {}) => {
  const {
    page = 1,
    limit = 10,
    search = '',
    contactType = '',
    sortBy = 'createdAt',
    sortOrder = 'desc',
    archived = false,
  } = options;

  const parsedSiteId = toObjectId(siteId, 'siteId');
  const skip = (page - 1) * limit;

  // archived=true includes archived contacts alongside active ones. The model hook hides
  // archived contacts unless `deleted` is set explicitly, so it must be set here.
  const query = { site: parsedSiteId, deleted: archived === true ? { $in: [true, false] } : false };

  // Search filter
  if (search.trim()) {
    const searchRegex = new RegExp(search.trim(), 'i');
    query.$or = [
      { displayName: searchRegex },
      { companyName: searchRegex },
      { contactNumber: searchRegex },
      { 'fullName.firstName': searchRegex },
      { 'fullName.lastName': searchRegex },
      { emails: searchRegex },
      { 'phones.mobile': searchRegex },
    ];
  }

  // Contact type filter
  if (contactType.trim()) {
    query.contactType = contactType.trim();
  }

  const sortObject = {};
  sortObject[sortBy] = sortOrder === 'asc' ? 1 : -1;

  const [data, total] = await Promise.all([
    Contact.find(query)
      .setOptions({ autopopulate: false })
      .populate({ path: 'contactGroups', select: 'name', options: { autopopulate: false } })
      .populate({
        path: 'mappingAccount.arAccount mappingAccount.apAccount',
        select: 'accountNumber name type',
        options: { autopopulate: false },
      })
      .sort(sortObject)
      .skip(skip)
      .limit(limit),
    Contact.countDocuments(query),
  ]);

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
};

module.exports.getSimpleContacts = async (siteId, options = {}) => {
  const { page = 1, limit = 10, search = '' } = options;

  const parsedSiteId = toObjectId(siteId, 'siteId');
  const skip = (page - 1) * limit;

  const query = { site: parsedSiteId };

  if (search.trim()) {
    query.displayName = new RegExp(search.trim(), 'i');
  }

  const [data, total] = await Promise.all([
    Contact.find(query)
      .setOptions({ autopopulate: false })
      .select('displayName')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Contact.countDocuments(query),
  ]);

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
};

module.exports.getContactById = async (id, siteId) => {
  const contact = await Contact.findOne({
    _id: toObjectId(id, 'contactId'),
    site: toObjectId(siteId, 'siteId'),
    // archived contacts stay viewable (the list includes them); `deleted` must be explicit to bypass the model hook
    deleted: { $in: [true, false] },
  })
    .setOptions({ autopopulate: false })
    .populate({ path: 'contactGroups', select: 'name', options: { autopopulate: false } })
    .populate({
      path: 'mappingAccount.arAccount mappingAccount.apAccount',
      select: 'accountNumber name type',
      options: { autopopulate: false },
    });

  if (!contact) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Contact not found');
  }

  return contact;
};

module.exports.getContactByExternalId = async (externalId, siteId) => {
  const contact = await Contact.findOne({
    external_id: externalId,
    site: toObjectId(siteId, 'siteId'),
  })
    .setOptions({ autopopulate: false })
    .populate({ path: 'contactGroups', select: 'name', options: { autopopulate: false } })
    .populate({
      path: 'mappingAccount.arAccount mappingAccount.apAccount',
      select: 'accountNumber name type',
      options: { autopopulate: false },
    });

  if (!contact) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Contact not found');
  }

  return contact;
};

module.exports.archiveContactById = async (id, siteId) => {
  const contact = await Contact.findOne({
    _id: toObjectId(id, 'contactId'),
    site: toObjectId(siteId, 'siteId'),
  });

  if (!contact) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Contact not found');
  }

  await contact.delete();
  return contact;
};

module.exports.unarchiveContactById = async (id, siteId) => {
  const parsedSiteId = toObjectId(siteId, 'siteId');
  const contact = await Contact.findOne({
    _id: toObjectId(id, 'contactId'),
    site: parsedSiteId,
    deleted: true,
  });

  if (!contact) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Archived contact not found');
  }

  if (contact.external_id) {
    const duplicate = await Contact.exists({ site: parsedSiteId, external_id: contact.external_id, deleted: false });
    if (duplicate) {
      throw new ApiError(httpStatus.CONFLICT, 'Another active contact already uses the same external ID');
    }
  }

  await contact.restore();
  return contact;
};

module.exports.updateContactById = async (id, payload, siteId) => {
  const contact = await Contact.findOne({ _id: toObjectId(id, 'contactId'), site: toObjectId(siteId, 'siteId') }).setOptions(
    { autopopulate: false }
  );

  if (!contact) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Contact not found');
  }

  const normalizedPayload = await normalizeContactPayload(payload, siteId);
  Object.assign(contact, normalizedPayload);
  await contact.save();

  return contact;
};

module.exports.updateContactByExternalId = async (externalId, payload, siteId) => {
  const contact = await Contact.findOne({ external_id: externalId, site: toObjectId(siteId, 'siteId') }).setOptions({
    autopopulate: false,
  });

  if (!contact) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Contact not found');
  }

  const normalizedPayload = await normalizeContactPayload(payload, siteId);
  Object.assign(contact, normalizedPayload);
  await contact.save();

  return contact;
};

module.exports.syncContact = async (payload, siteId) => {
  const parsedSiteId = toObjectId(siteId, 'siteId');
  const existingContact = await Contact.findOne({
    external_id: payload.external_id,
    site: parsedSiteId,
  }).setOptions({ autopopulate: false });

  const normalizedPayload = await normalizeContactPayload(payload, siteId);

  if (existingContact) {
    // If displayName is not provided, keep the old one since it's required for create but maybe omitted in sync
    if (!normalizedPayload.displayName) {
      delete normalizedPayload.displayName;
    }
    Object.assign(existingContact, normalizedPayload);
    await existingContact.save();
    return existingContact;
  }

  // Create
  if (!normalizedPayload.displayName) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'displayName is required to create a new contact');
  }
  const contact = await Contact.create(normalizedPayload);
  return contact;
};

module.exports.getTemplateBuffer = async (siteId) => {
  const contactGroups = await ContactGroup.find({ site: toObjectId(siteId, 'siteId') }).sort({ name: 1 });
  const workbook = createTemplateWorkbook(contactGroups.map((group) => group.name));
  return workbook.xlsx.writeBuffer();
};

module.exports.importContacts = async (file, siteId) => {
  if (!file?.path) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Import file is required');
  }

  try {
    const rows = await parseFileRows(file.path);
    if (!rows.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'No valid rows found in import file');
    }

    const parsedSiteId = toObjectId(siteId, 'siteId');
    const accountByCode = await resolveAccountMapping(parsedSiteId, rows);
    const contactGroupByName = await resolveContactGroupMapping(parsedSiteId, rows);
    const rowResults = await Promise.all(
      rows.map(async (row, index) => {
        try {
          const mappingAccount = {
            defaultPaymentTerm: row.mappingAccount?.defaultPaymentTerm || 30,
          };

          if (row.mappingAccount.arAccountCode) {
            const arAccount = accountByCode[String(row.mappingAccount.arAccountCode).trim()];
            if (!arAccount) throw new Error(`AR Account Code "${row.mappingAccount.arAccountCode}" not found`);
            mappingAccount.arAccount = arAccount.id;
          }

          if (row.mappingAccount.apAccountCode) {
            const apAccount = accountByCode[String(row.mappingAccount.apAccountCode).trim()];
            if (!apAccount) throw new Error(`AP Account Code "${row.mappingAccount.apAccountCode}" not found`);
            mappingAccount.apAccount = apAccount.id;
          }

          const payload = await normalizeContactPayload(
            {
              ...row,
              bankAccounts: row.bankAccounts.filter(
                (bank) => bank.bankName || bank.branch || bank.accountHolder || bank.accountNumber
              ),
              mappingAccount,
            },
            parsedSiteId,
            { groupMapByLowerName: contactGroupByName }
          );

          // If email field is object (happens when email interpreted as hyperlink), convert to string
          if (payload.emails && typeof payload.emails === 'object' && payload.emails.text) {
            payload.emails = payload.emails.text;
          }

          const doc = new Contact(payload);
          const err = doc.validateSync();
          if (err) {
            throw new Error(err.message);
          }

          return { doc, error: null, index };
        } catch (err) {
          return {
            doc: null,
            error: {
              row: index + 2,
              message: err.message,
            },
            index,
          };
        }
      })
    );

    const docs = rowResults.filter((item) => item.doc).map((item) => item.doc);
    const validationErrors = rowResults.filter((item) => item.error).map((item) => item.error);

    if (validationErrors.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Import validation failed', validationErrors);
    }

    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      await Promise.all(docs.map((doc) => doc.save({ session })));
      await session.commitTransaction();
      return { imported: docs.length };
    } catch (err) {
      await session.abortTransaction();
      throw err;
    } finally {
      await session.endSession();
    }
  } finally {
    removeFile(file.path);
  }
};

module.exports.exportContacts = async (siteId) => {
  const parsedSiteId = toObjectId(siteId, 'siteId');
  const [contacts, contactGroups] = await Promise.all([
    Contact.find({ site: parsedSiteId })
      .populate('mappingAccount.arAccount mappingAccount.apAccount')
      .populate('contactGroups')
      .sort({ createdAt: -1 }),
    ContactGroup.find({ site: parsedSiteId }).sort({ name: 1 }),
  ]);

  const workbook = createTemplateWorkbook(contactGroups.map((group) => group.name));
  const worksheet = workbook.getWorksheet('Contacts Template');

  contacts.forEach((contact, index) => {
    console.log('Exporting contact:', contact.displayName);

    const billing = contact.addresses?.billing || {};
    const shipping = contact.addresses?.shipping || {};
    const bankAccount = contact.bankAccounts?.[0] || {};
    const contactGroupNames = (contact.contactGroups || [])
      .map((group) => (typeof group === 'string' ? group : group?.name || ''))
      .filter(Boolean);

    const row = worksheet.getRow(index + 2);
    row.values = [
      contact.displayName || '',
      (contact.contactType || []).join(', '),
      contactGroupNames.join(', '),
      contact.fullName?.prefix || '',
      contact.fullName?.firstName || '',
      contact.fullName?.middleName || '',
      contact.fullName?.lastName || '',
      contact.identity?.type || '',
      contact.identity?.number || '',
      (contact.emails || []).join(', '),
      contact.companyName || '',
      contact.phones?.mobile || '',
      contact.phones?.telephone || '',
      contact.phones?.fax || '',
      contact.npwp || '',
      billing.general || '',
      billing.detail?.no || '',
      billing.detail?.rt || '',
      billing.detail?.rw || '',
      billing.detail?.zipCode || '',
      billing.detail?.kelurahan || '',
      billing.detail?.kecamatan || '',
      billing.detail?.city || '',
      billing.detail?.province || '',
      shipping.isSameAsBilling !== undefined ? String(shipping.isSameAsBilling) : 'true',
      shipping.general || '',
      shipping.detail?.no || '',
      shipping.detail?.rt || '',
      shipping.detail?.rw || '',
      shipping.detail?.zipCode || '',
      shipping.detail?.kelurahan || '',
      shipping.detail?.kecamatan || '',
      shipping.detail?.city || '',
      shipping.detail?.province || '',
      contact.otherInfo || '',
      bankAccount.bankName || '',
      bankAccount.branch || '',
      bankAccount.accountHolder || '',
      bankAccount.accountNumber || '',
      contact.mappingAccount?.arAccount?.accountNumber || '',
      contact.mappingAccount?.apAccount?.accountNumber || '',
      contact.mappingAccount?.defaultPaymentTerm || 30,
    ];
  });

  return workbook.xlsx.writeBuffer();
};
