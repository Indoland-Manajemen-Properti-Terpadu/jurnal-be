/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { Contact } = require('./contact.model');
const { Account } = require('../account/account.model');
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
  'Max Receivable Active',
  'Max Receivable Amount',
  'Max Payable Active',
  'Max Payable Amount',
  'Default Payment Term',
];

const splitByComma = (value) =>
  String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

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

const normalizeContactPayload = (payload = {}) => {
  const contactGroups = Array.isArray(payload.contactGroups)
    ? payload.contactGroups.filter(Boolean)
    : splitByComma(payload.contactGroups);

  if (contactGroups.length > 3) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Maximum 3 contact groups allowed');
  }

  const addresses = normalizeAddresses(payload.addresses || {});

  return {
    ...payload,
    contactType: Array.isArray(payload.contactType) ? payload.contactType : splitByComma(payload.contactType),
    contactGroups,
    emails: Array.isArray(payload.emails) ? payload.emails.filter(Boolean) : splitByComma(payload.emails),
    bankAccounts: Array.isArray(payload.bankAccounts) ? payload.bankAccounts : [],
    addresses,
  };
};

const createTemplateWorkbook = () => {
  const workbook = new ExcelJS.Workbook();
  const templateSheet = workbook.addWorksheet('Contacts Template');
  templateSheet.addRow(TEMPLATE_COLUMNS);
  templateSheet.getRow(1).font = { bold: true };
  templateSheet.columns = TEMPLATE_COLUMNS.map((header) => ({ header, key: header, width: 24 }));

  const instructionSheet = workbook.addWorksheet('Instructions');
  instructionSheet.addRows([
    ['Instructions'],
    ['1. Contact Type: separate multiple values by comma (Pelanggan, Supplier, Karyawan, Lainnya).'],
    ['2. Contact Groups: maximum 3 values, separated by comma.'],
    ['3. Emails: separate multiple emails by comma.'],
    ['4. AR Account Code / AP Account Code must match Account Number in the same site.'],
    ['5. Shipping Same As Billing: use TRUE/FALSE or 1/0.'],
    ['6. If one row fails validation, all rows will be canceled.'],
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
  headerRow.eachCell((cell, colNumber) => {
    if (cell.value) headerMap[String(cell.value).trim()] = colNumber;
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
          maxReceivable: {
            isActive: toBoolean(getCell('Max Receivable Active')),
            amount: toNumber(getCell('Max Receivable Amount')),
          },
          maxPayable: {
            isActive: toBoolean(getCell('Max Payable Active')),
            amount: toNumber(getCell('Max Payable Amount')),
          },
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

module.exports.createContact = async (payload) => {
  const contactPayload = normalizeContactPayload({
    ...payload,
    site: toObjectId(payload.site, 'siteId'),
  });
  const contact = await Contact.create(contactPayload);
  return contact;
};

module.exports.getContacts = async (siteId) => {
  return Contact.find({ site: toObjectId(siteId, 'siteId') }).sort({ createdAt: -1 });
};

module.exports.updateContactById = async (id, payload, siteId) => {
  const contact = await Contact.findOne({ _id: toObjectId(id, 'contactId'), site: toObjectId(siteId, 'siteId') });
  if (!contact) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Contact not found');
  }

  const normalizedPayload = normalizeContactPayload(payload);
  Object.assign(contact, normalizedPayload);
  await contact.save();
  return contact;
};

module.exports.getTemplateBuffer = async () => {
  const workbook = createTemplateWorkbook();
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
    const validationErrors = [];
    const docs = [];

    rows.forEach((row, index) => {
      try {
        const mappingAccount = {
          maxReceivable: {
            isActive: toBoolean(row.mappingAccount?.maxReceivable?.isActive),
            amount: toNumber(row.mappingAccount?.maxReceivable?.amount),
          },
          maxPayable: {
            isActive: toBoolean(row.mappingAccount?.maxPayable?.isActive),
            amount: toNumber(row.mappingAccount?.maxPayable?.amount),
          },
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

        const payload = normalizeContactPayload({
          ...row,
          site: parsedSiteId,
          bankAccounts: row.bankAccounts.filter(
            (bank) => bank.bankName || bank.branch || bank.accountHolder || bank.accountNumber
          ),
          mappingAccount,
        });

        const doc = new Contact(payload);
        const err = doc.validateSync();
        if (err) {
          throw new Error(err.message);
        }
        docs.push(doc);
      } catch (err) {
        validationErrors.push({
          row: index + 2,
          message: err.message,
        });
      }
    });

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
  const contacts = await Contact.find({ site: toObjectId(siteId, 'siteId') })
    .populate('mappingAccount.arAccount mappingAccount.apAccount')
    .sort({ createdAt: -1 });
  const workbook = createTemplateWorkbook();
  const worksheet = workbook.getWorksheet('Contacts Template');
  worksheet.spliceRows(2, worksheet.rowCount - 1);

  contacts.forEach((contact) => {
    const billing = contact.addresses?.billing || {};
    const shipping = contact.addresses?.shipping || {};
    const bankAccount = contact.bankAccounts?.[0] || {};

    worksheet.addRow([
      contact.displayName || '',
      (contact.contactType || []).join(', '),
      (contact.contactGroups || []).join(', '),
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
      contact.mappingAccount?.maxReceivable?.isActive ? 'true' : 'false',
      contact.mappingAccount?.maxReceivable?.amount || 0,
      contact.mappingAccount?.maxPayable?.isActive ? 'true' : 'false',
      contact.mappingAccount?.maxPayable?.amount || 0,
      contact.mappingAccount?.defaultPaymentTerm || 30,
    ]);
  });

  return workbook.xlsx.writeBuffer();
};
