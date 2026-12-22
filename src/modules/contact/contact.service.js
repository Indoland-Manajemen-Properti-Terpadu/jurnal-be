/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { Contact } = require('./contact.model');
const { ContactGroup } = require('./contactGroup.model');
const { Account } = require('../account/account.model');
const { AccountMapping } = require('../setting/setting.model');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const ApiError = require('../../utils/ApiError');
const { removeFile } = require('../../utils/multer');
const { PaymentTerm } = require('../paymentTerm/paymentTerm.model');
const { BANK_NAMES, DEFAULT_PAYMENT_TERM_DAYS } = require('./contact.constant');
const INDONESIA_REGIONS = require('./data/indonesiaRegions.json');
const { Sale } = require('../sale/sale.model');
const { SALE_STATUS } = require('../sale/sale.constant');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { BILL_STATUS } = require('../purchaseBill/purchaseBill.constant');
const settingService = require('../setting/setting.service');
const { roundMoney, formatMoney } = require('../../utils/money');
const {
  CONTACT_ACCOUNT_RULES,
  ContactRowError,
  normalizeKey,
  getAccountsToCheck,
  getAccountCategoryError,
  findCategoryViolations,
  normalizeIdentityNumber,
  getIdentityError,
  normalizeBankAccounts,
  resolvePaymentTermDays,
  findDuplicateDisplayNames,
  displayNameMatcher,
} = require('./contact.rules');

const toObjectId = (value, fieldName = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `${fieldName} tidak valid`);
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
  'Billing Zip Code',
  'Billing Province',
  'Billing City',
  'Shipping Same As Billing',
  'Shipping Address',
  'Shipping Zip Code',
  'Shipping Province',
  'Shipping City',
  'Bank Name',
  'Bank Branch',
  'Bank Account Holder',
  'Bank Account Number',
  'AR Account Code',
  'AP Account Code',
  'Default Payment Term',
];

const REQUIRED_TEMPLATE_COLUMNS = ['Display Name', 'Contact Type', 'Emails'];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const TEMPLATE_SHEET_NAME = 'Contacts Template';
const TEMPLATE_HEADER_ROW = 5;
const TEMPLATE_FIRST_DATA_ROW = TEMPLATE_HEADER_ROW + 1;
const TEMPLATE_MIN_ROWS = 100;

const TEMPLATE_GROUPS = [
  { title: 'STEP 1: CONTACT & IDENTITY', from: 'Display Name', to: 'NPWP', color: 'FF002B7F' },
  { title: 'STEP 2: BILLING ADDRESS', from: 'Billing Address', to: 'Billing City', color: 'FF0284C7' },
  { title: 'STEP 3: SHIPPING ADDRESS', from: 'Shipping Same As Billing', to: 'Shipping City', color: 'FF002B7F' },
  { title: 'STEP 4: BANK & ACCOUNTING', from: 'Bank Name', to: 'Default Payment Term', color: 'FF0284C7' },
];

const TEMPLATE_WIDE_COLUMNS = ['Billing Address', 'Shipping Address'];
const TEMPLATE_LEFT_ALIGNED_COLUMNS = ['Display Name', ...TEMPLATE_WIDE_COLUMNS];

const BORDER_COLOR_HEADER = 'FFCBD5E1';
const BORDER_COLOR_BODY = 'FFE2E8F0';
const thinBorder = (argb) => ({
  top: { style: 'thin', color: { argb } },
  left: { style: 'thin', color: { argb } },
  bottom: { style: 'thin', color: { argb } },
  right: { style: 'thin', color: { argb } },
});

const PROVINCE_NAMES = Object.keys(INDONESIA_REGIONS);

/** Named range for a province's city list on the hidden Options sheet (province names only contain letters/digits/spaces). */
const provinceRangeName = (province) => `P_${province.replace(/ /g, '_')}`;

const findProvince = (value) => PROVINCE_NAMES.find((name) => normalizeKey(name) === normalizeKey(value)) || null;

const toColumnLetter = (index) => {
  let n = index;
  let letter = '';
  while (n > 0) {
    const mod = (n - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
};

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

const resolveContactGroupIds = async ({ siteObjectId, contactGroups, groupMapByLowerName = null, session = null }) => {
  const parsedGroups = parseContactGroupValues(contactGroups);

  if (parsedGroups.length > 3) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Maksimal 3 grup kontak');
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
    }).session(session);

    const foundGroupIds = new Set(existingGroups.map((group) => String(group._id)));
    const invalidIds = groupObjectIds.filter((groupId) => !foundGroupIds.has(String(groupId)));

    if (invalidIds.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Grup kontak tidak ditemukan: ${invalidIds.join(', ')}`);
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
      throw new ApiError(httpStatus.BAD_REQUEST, `Grup kontak tidak ditemukan: ${missingNames.join(', ')}`);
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

/**
 * Reject AR/AP accounts chosen by the user that are not in the Piutang/Hutang category.
 * Accounts that did not change compared to the stored contact are not checked again.
 */
const assertMappingAccountCategories = async (mappingAccount, existingMappingAccount, session = null) => {
  const checks = getAccountsToCheck(mappingAccount, existingMappingAccount);
  if (!checks.length) return;
  const accounts = await Account.find({ _id: { $in: checks.map((check) => check.accountId) } })
    .setOptions({ autopopulate: false })
    .select('accountNumber name category')
    .populate({ path: 'category', select: 'categoryID name', options: { autopopulate: false } })
    .session(session);
  const errors = findCategoryViolations(checks, accounts);
  if (errors.length) throw new ApiError(httpStatus.BAD_REQUEST, errors.join('; '));
};

/**
 * Reject a display name that another active contact of the site already uses (case and surrounding spaces ignored).
 * Contacts synced through the API (proapps) are not checked: tenants of different units may share a name.
 */
const assertUniqueDisplayName = async (siteObjectId, displayName, excludeId = null) => {
  const name = String(displayName || '').trim();
  if (!name) return;
  const query = { site: siteObjectId, deleted: false, displayName: displayNameMatcher(name) };
  if (excludeId) query._id = { $ne: excludeId };
  const duplicate = await Contact.findOne(query).setOptions({ autopopulate: false }).select('displayName contactNumber');
  if (duplicate) {
    throw new ApiError(
      httpStatus.CONFLICT,
      `Nama tampilan "${name}" sudah dipakai kontak lain (${duplicate.contactNumber}). Gunakan nama yang berbeda`
    );
  }
};

/**
 * @param {Object} payload
 * @param {string} siteId
 * @param {Object} [options]
 * @param {Object} [options.groupMapByLowerName] contact groups already loaded (import)
 * @param {Object} [options.existing] stored contact when updating; unchanged account/identity are not checked again
 * @param {boolean} [options.skipAccountCategoryCheck] the caller already checked the AR/AP categories (import)
 */
const normalizeContactPayload = async (payload = {}, siteId, options = {}) => {
  const siteObjectId = toObjectId(siteId, 'siteId');
  const { existing = null } = options;
  let bankAccounts;
  try {
    bankAccounts = normalizeBankAccounts(
      payload.bankAccounts === undefined ? existing?.bankAccounts || [] : payload.bankAccounts
    );
  } catch (error) {
    throw new ApiError(httpStatus.BAD_REQUEST, error.message, [{ field: error.field, message: error.message }]);
  }

  if (payload.identity) {
    const identity = { ...payload.identity, number: normalizeIdentityNumber(payload.identity.number) };
    const unchanged =
      existing &&
      normalizeKey(existing.identity?.type) === normalizeKey(identity.type) &&
      normalizeIdentityNumber(existing.identity?.number) === identity.number;
    const identityError = unchanged ? null : getIdentityError(identity);
    if (identityError) throw new ApiError(httpStatus.BAD_REQUEST, identityError);
    payload = { ...payload, identity };
  }

  const contactGroups = await resolveContactGroupIds({
    siteObjectId,
    contactGroups: payload.contactGroups,
    groupMapByLowerName: options.groupMapByLowerName || null,
    session: options.session || null,
  });
  const addresses = normalizeAddresses(payload.addresses || {});

  const mappingAccount = { ...(payload.mappingAccount || {}) };

  // only the accounts the user chose; the defaults below come from the site's account mapping settings
  if (!options.skipAccountCategoryCheck) {
    await assertMappingAccountCategories(mappingAccount, existing?.mappingAccount, options.session);
  }

  if (!mappingAccount.arAccount) {
    const arMapping = await AccountMapping.findOne({ site: siteObjectId, key: 'accounts_receivable' }).session(
      options.session || null
    );
    if (arMapping && arMapping.account) {
      mappingAccount.arAccount = arMapping.account;
    }
  }

  if (!mappingAccount.apAccount) {
    const apMapping = await AccountMapping.findOne({ site: siteObjectId, key: 'accounts_payable' }).session(
      options.session || null
    );
    if (apMapping && apMapping.account) {
      mappingAccount.apAccount = apMapping.account;
    }
  }

  await assertPostableAccounts([mappingAccount.arAccount, mappingAccount.apAccount], {
    session: options.session,
    force: !!options.session,
  });

  return {
    ...payload,
    site: siteObjectId,
    contactType: Array.isArray(payload.contactType) ? payload.contactType : splitByComma(payload.contactType),
    contactGroups,
    emails: Array.isArray(payload.emails) ? payload.emails.filter(Boolean) : payload.emails,
    bankAccounts,
    addresses,
    mappingAccount,
  };
};

const createTemplateWorkbook = (contactGroupNames = [], paymentTermNames = [], dataRowCount = TEMPLATE_MIN_ROWS) => {
  const workbook = new ExcelJS.Workbook();
  const templateSheet = workbook.addWorksheet(TEMPLATE_SHEET_NAME);
  const lastColumn = TEMPLATE_COLUMNS.length;
  const columnIndexOf = (header) => TEMPLATE_COLUMNS.indexOf(header) + 1;

  templateSheet.columns = TEMPLATE_COLUMNS.map((header) => ({
    width: TEMPLATE_WIDE_COLUMNS.includes(header) ? 38 : Math.max(18, header.length + 6),
  }));

  templateSheet.mergeCells(1, 1, 1, lastColumn);
  const titleCell = templateSheet.getCell(1, 1);
  titleCell.value = 'PROAPPS — CONTACT BATCH IMPORT TEMPLATE';
  titleCell.font = { name: 'Calibri', bold: true, size: 14, color: { argb: 'FF1E3A8A' } };
  titleCell.alignment = { horizontal: 'left', vertical: 'middle' };
  templateSheet.getRow(1).height = 26;

  templateSheet.mergeCells(2, 1, 2, lastColumn);
  const subtitleCell = templateSheet.getCell(2, 1);
  subtitleCell.value =
    'Columns with (*) are mandatory (Display Name, Contact Type, Emails). If a bank account is entered, Bank Name, Bank Account Holder and Bank Account Number are all required. Province, City, Bank Name and Default Payment Term use dropdowns. See the "Reference & Options Guide" sheet for details.';
  subtitleCell.font = { name: 'Calibri', italic: true, size: 10, color: { argb: 'FF64748B' } };
  subtitleCell.alignment = { horizontal: 'left', vertical: 'middle' };
  templateSheet.getRow(2).height = 20;

  const groupColorByColumn = {};
  TEMPLATE_GROUPS.forEach((group) => {
    const from = columnIndexOf(group.from);
    const to = columnIndexOf(group.to);
    templateSheet.mergeCells(TEMPLATE_HEADER_ROW - 1, from, TEMPLATE_HEADER_ROW - 1, to);
    const bandCell = templateSheet.getCell(TEMPLATE_HEADER_ROW - 1, from);
    bandCell.value = group.title;
    for (let col = from; col <= to; col += 1) {
      groupColorByColumn[col] = group.color;
      const cell = templateSheet.getCell(TEMPLATE_HEADER_ROW - 1, col);
      cell.font = { name: 'Calibri', bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: group.color } };
      cell.border = thinBorder(BORDER_COLOR_HEADER);
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
  });
  templateSheet.getRow(TEMPLATE_HEADER_ROW - 1).height = 24;

  const headerRow = templateSheet.getRow(TEMPLATE_HEADER_ROW);
  headerRow.height = 28;
  TEMPLATE_COLUMNS.forEach((header, index) => {
    const columnIndex = index + 1;
    const cell = headerRow.getCell(columnIndex);
    cell.value = REQUIRED_TEMPLATE_COLUMNS.includes(header) ? `${header} *` : header;
    cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: groupColorByColumn[columnIndex] || 'FF002B7F' } };
    cell.border = thinBorder(BORDER_COLOR_HEADER);
    cell.alignment = {
      horizontal: TEMPLATE_LEFT_ALIGNED_COLUMNS.includes(header) ? 'left' : 'center',
      vertical: 'middle',
      wrapText: true,
    };
  });

  const lastDataRow = TEMPLATE_HEADER_ROW + dataRowCount;
  // text columns: Excel would turn a typed 16 digit NIK (or a long account number) into a rounded number
  const TEXT_COLUMNS = ['Identity Number', 'NPWP', 'Mobile Phone', 'Telephone', 'Fax', 'Bank Account Number'];
  for (let rowNumber = TEMPLATE_FIRST_DATA_ROW; rowNumber <= lastDataRow; rowNumber += 1) {
    const row = templateSheet.getRow(rowNumber);
    row.height = 24;
    const fillArgb = (rowNumber - TEMPLATE_FIRST_DATA_ROW) % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
    TEMPLATE_COLUMNS.forEach((header, index) => {
      const cell = row.getCell(index + 1);
      cell.font = { name: 'Calibri', size: 10, bold: header === 'Display Name', color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
      cell.border = thinBorder(BORDER_COLOR_BODY);
      cell.alignment = {
        horizontal: TEMPLATE_LEFT_ALIGNED_COLUMNS.includes(header) ? 'left' : 'center',
        vertical: 'middle',
      };
      if (TEXT_COLUMNS.includes(header)) cell.numFmt = '@';
    });
  }

  templateSheet.views = [
    { state: 'frozen', xSplit: 1, ySplit: TEMPLATE_HEADER_ROW, topLeftCell: `B${TEMPLATE_FIRST_DATA_ROW}` },
  ];
  templateSheet.autoFilter = {
    from: { row: TEMPLATE_HEADER_ROW, column: 1 },
    to: { row: TEMPLATE_HEADER_ROW, column: lastColumn },
  };

  const optionsSheet = workbook.addWorksheet('Options');
  optionsSheet.state = 'hidden';

  const contactTypeOptions = Contact.schema.path('contactType').caster.enumValues;
  const identityTypeOptions = ['KTP', 'SIM', 'Passport', 'Other'];
  const booleanOptions = ['TRUE', 'FALSE'];
  const groupOptions = [...new Set(contactGroupNames.filter(Boolean))];
  const paymentTermOptions = [...new Set(paymentTermNames.filter(Boolean))];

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

  BANK_NAMES.forEach((value, index) => {
    optionsSheet.getCell(`F${index + 1}`).value = value;
  });

  paymentTermOptions.forEach((value, index) => {
    optionsSheet.getCell(`G${index + 1}`).value = value;
  });

  // Column H lists provinces; each province's cities get their own column (from I) with a named range,
  // so the city dropdown can follow the selected province via INDIRECT.
  PROVINCE_NAMES.forEach((province, index) => {
    optionsSheet.getCell(`H${index + 1}`).value = province;

    const cities = INDONESIA_REGIONS[province];
    const letter = toColumnLetter(9 + index);
    cities.forEach((city, cityIndex) => {
      optionsSheet.getCell(`${letter}${cityIndex + 1}`).value = city;
    });
    workbook.definedNames.add(`'Options'!$${letter}$1:$${letter}$${cities.length}`, provinceRangeName(province));
  });

  // `allowOther`: the dropdown only suggests; other values (several comma separated values, a number of days) only
  // get a warning in Excel and are checked by the import
  const applyValidation = (columnName, formula, error, { allowOther = false } = {}) => {
    const col = TEMPLATE_COLUMNS.indexOf(columnName) + 1;
    for (let i = TEMPLATE_FIRST_DATA_ROW; i <= lastDataRow; i += 1) {
      templateSheet.getCell(i, col).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [typeof formula === 'function' ? formula(i) : formula],
        showErrorMessage: true,
        errorStyle: allowOther ? 'warning' : 'stop',
        errorTitle: 'Invalid value',
        error,
      };
    }
  };

  const applyCityValidation = (cityColumn, provinceColumn) => {
    const provinceLetter = toColumnLetter(TEMPLATE_COLUMNS.indexOf(provinceColumn) + 1);
    applyValidation(
      cityColumn,
      (row) => `INDIRECT("P_"&SUBSTITUTE($${provinceLetter}${row}," ","_"))`,
      'Pilih kota/kabupaten sesuai provinsi yang dipilih'
    );
  };

  applyValidation(
    'Contact Type',
    `'Options'!$A$1:$A$${contactTypeOptions.length}`,
    'Pilih jenis kontak yang tersedia. Beberapa jenis dipisahkan koma',
    { allowOther: true }
  );
  if (groupOptions.length) {
    applyValidation(
      'Contact Groups',
      `'Options'!$B$1:$B$${groupOptions.length}`,
      'Pilih Contact Group dari master data. Maksimal 3 group dipisahkan koma',
      { allowOther: true }
    );
  }
  applyValidation('Shipping Same As Billing', `'Options'!$C$1:$C$${booleanOptions.length}`, 'Pilih TRUE, FALSE');
  applyValidation('Identity Type', `'Options'!$D$1:$D$${identityTypeOptions.length}`, 'Pilih jenis identitas yang tersedia');
  applyValidation('Bank Name', `'Options'!$F$1:$F$${BANK_NAMES.length}`, 'Pilih nama bank yang tersedia');
  if (paymentTermOptions.length) {
    applyValidation(
      'Default Payment Term',
      `'Options'!$G$1:$G$${paymentTermOptions.length}`,
      'Pilih Payment Term dari master data atau isi jumlah hari (contoh: 45)',
      { allowOther: true }
    );
  }
  ['Billing', 'Shipping'].forEach((prefix) => {
    applyValidation(`${prefix} Province`, `'Options'!$H$1:$H$${PROVINCE_NAMES.length}`, 'Pilih provinsi yang tersedia');
    applyCityValidation(`${prefix} City`, `${prefix} Province`);
  });

  const guideSheet = workbook.addWorksheet('Reference & Options Guide', { properties: { tabColor: { argb: 'FF0284C7' } } });
  guideSheet.columns = [{ width: 28 }, { width: 56 }, { width: 38 }, { width: 28 }];
  guideSheet.mergeCells('A1:D1');
  const guideTitle = guideSheet.getCell('A1');
  guideTitle.value = 'PROAPPS — CONTACT OPTIONS & VALIDATION REFERENCE';
  guideTitle.font = { name: 'Calibri', bold: true, size: 13, color: { argb: 'FF1E3A8A' } };
  guideTitle.alignment = { horizontal: 'left', vertical: 'middle' };
  guideSheet.getRow(1).height = 24;

  const guideHeader = guideSheet.getRow(3);
  guideHeader.height = 26;
  ['Field Name', 'Available Standard Options', 'Input Rule', 'Example Value'].forEach((title, index) => {
    const cell = guideHeader.getCell(index + 1);
    cell.value = title;
    cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    cell.border = thinBorder(BORDER_COLOR_HEADER);
    cell.alignment = { horizontal: 'left', vertical: 'middle' };
  });

  const guideRows = [
    ['Display Name', 'Free text', 'Mandatory. Must be unique (not used by another contact or row)', 'PT Maju Jaya'],
    [
      'Contact Type',
      contactTypeOptions.join(', '),
      'Dropdown List (Mandatory). Multiple values separated by comma',
      'Pelanggan',
    ],
    [
      'Contact Groups',
      groupOptions.join(', ') || '(no contact group yet)',
      'Dropdown List. Maximum 3, separated by comma',
      groupOptions[0] || '',
    ],
    ['Prefix', 'Free text', 'Optional', 'Bapak'],
    ['Identity Type', identityTypeOptions.join(', '), 'Dropdown List', 'KTP'],
    [
      'Identity Number',
      'Digits / text',
      'KTP (NIK) must be exactly 16 digits. Column is formatted as text',
      '3273012345670001',
    ],
    ['Emails', 'Valid email addresses', 'Mandatory. Multiple emails separated by comma', 'a@mail.com, b@mail.com'],
    ['Billing / Shipping Province', 'All Indonesian provinces', 'Dropdown List', 'Jawa Barat'],
    [
      'Billing / Shipping City',
      'Cities/regencies of the selected province',
      'Dropdown List (choose Province first)',
      'Kota Bandung',
    ],
    ['Shipping Same As Billing', booleanOptions.join(', '), 'Dropdown List. TRUE copies the billing address', 'TRUE'],
    ['Bank Name', BANK_NAMES.join(', '), 'Dropdown List', BANK_NAMES[0]],
    [
      'AR Account Code',
      'Account Number from Chart of Accounts',
      'Optional. Must be a postable account in the "Akun Piutang" category. Empty = default mapping',
      '1-10200',
    ],
    [
      'AP Account Code',
      'Account Number from Chart of Accounts',
      'Optional. Must be a postable account in the "Akun Hutang" category. Empty = default mapping',
      '2-20100',
    ],
    [
      'Default Payment Term',
      paymentTermOptions.join(', ') || '(no payment term yet)',
      'Dropdown List or a number of days (e.g. 45). Empty = 30 days',
      paymentTermOptions[0] || '',
    ],
    [
      'Import Behaviour',
      'All rows or nothing',
      'If one row fails validation, all rows are canceled. The error lists the row, column and reason',
      '-',
    ],
  ];
  guideRows.forEach((values, rowIndex) => {
    const row = guideSheet.getRow(4 + rowIndex);
    row.height = 22;
    const fillArgb = rowIndex % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
    values.forEach((value, index) => {
      const cell = row.getCell(index + 1);
      cell.value = value;
      cell.font = { name: 'Calibri', size: 10, bold: index === 0, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
      cell.border = thinBorder(BORDER_COLOR_BODY);
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
    });
  });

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

  // The header row is row 5 in the styled template (title/band rows above it) and row 1 in plain/legacy files.
  let headerRowNumber = 1;
  for (let rowNumber = 1; rowNumber <= Math.min(10, worksheet.rowCount); rowNumber += 1) {
    const hasDisplayName = (worksheet.getRow(rowNumber).values || []).some(
      (value) => typeof value === 'string' && /^Display Name\s*\**$/.test(value.trim())
    );
    if (hasDisplayName) {
      headerRowNumber = rowNumber;
      break;
    }
  }

  const headerRow = worksheet.getRow(headerRowNumber);
  const headerMap = {};
  const normalizeHeader = (value) =>
    String(value || '')
      .replace(/\s*\*+\s*$/, '')
      .trim();
  headerRow.eachCell((cell, colNumber) => {
    if (cell.value) headerMap[normalizeHeader(cell.value)] = colNumber;
  });

  return worksheet
    .getRows(headerRowNumber + 1, Math.max(worksheet.rowCount - headerRowNumber, 0))
    ?.map((row) => {
      const getCell = (header) => {
        const col = headerMap[header];
        return col ? row.getCell(col).value : null;
      };

      return {
        rowNumber: row.number,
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
            // "Alamat Lengkap": header of templates downloaded before the headers were all in English
            general: getCell('Billing Address') ?? getCell('Billing Alamat Lengkap'),
            detail: {
              zipCode: getCell('Billing Zip Code'),
              city: getCell('Billing City'),
              province: getCell('Billing Province'),
            },
          },
          shipping: {
            isSameAsBilling: toBoolean(getCell('Shipping Same As Billing'), true),
            general: getCell('Shipping Address') ?? getCell('Shipping Alamat Lengkap'),
            detail: {
              zipCode: getCell('Shipping Zip Code'),
              city: getCell('Shipping City'),
              province: getCell('Shipping Province'),
            },
          },
        },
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
          defaultPaymentTerm: getCell('Default Payment Term'),
        },
      };
    })
    .filter((row) => row.displayName);
};

const getSitePaymentTerms = async (siteObjectId) => PaymentTerm.find({ site: siteObjectId }).sort({ days: 1, name: 1 });

/** Validates Province/City against the Indonesia region list and returns canonical names. */
const resolveRegion = (label, detail = {}) => {
  const provinceValue = String(detail.province || '').trim();
  const cityValue = String(detail.city || '').trim();
  if (!provinceValue && !cityValue) return { province: '', city: '' };

  const province = provinceValue ? findProvince(provinceValue) : null;
  if (provinceValue && !province) {
    throw new ContactRowError(`${label} Province`, `${label} Province "${provinceValue}" tidak ditemukan`);
  }
  if (!cityValue) return { province: province || '', city: '' };

  const cities = province ? INDONESIA_REGIONS[province] : Object.values(INDONESIA_REGIONS).flat();
  const city = cities.find((name) => normalizeKey(name) === normalizeKey(cityValue));
  if (!city) {
    throw new ContactRowError(
      `${label} City`,
      `${label} City "${cityValue}" tidak ditemukan${province ? ` di provinsi ${province}` : ''}`
    );
  }
  return { province: province || '', city };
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
    throw new ApiError(httpStatus.BAD_REQUEST, 'Nama grup kontak wajib diisi');
  }

  const existingGroup = await findDuplicateContactGroupByName(parsedSiteId, name);

  if (existingGroup) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Nama grup kontak "${name}" sudah ada`);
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
    throw new ApiError(httpStatus.BAD_REQUEST, 'Nama grup kontak wajib diisi');
  }

  const contactGroup = await ContactGroup.findOne({ _id: groupId, site: parsedSiteId });
  if (!contactGroup) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Grup kontak tidak ditemukan');
  }

  const duplicateGroup = await findDuplicateContactGroupByName(parsedSiteId, name, contactGroup._id);

  if (duplicateGroup) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Nama grup kontak "${name}" sudah ada`);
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
    throw new ApiError(httpStatus.NOT_FOUND, 'Grup kontak tidak ditemukan');
  }

  const relatedContactsCount = await Contact.countDocuments({
    site: parsedSiteId,
    deleted: { $ne: true },
    contactGroups: groupId,
  });

  if (relatedContactsCount > 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Grup kontak tidak bisa dihapus karena masih dipakai ${relatedContactsCount} kontak. Lepaskan grup dari kontak tersebut terlebih dahulu`
    );
  }

  await contactGroup.delete();
  return contactGroup;
};

module.exports.createContact = async (payload) => {
  await assertUniqueDisplayName(toObjectId(payload.site, 'siteId'), payload.displayName);
  const contactPayload = await normalizeContactPayload(
    {
      ...payload,
    },
    payload.site
  );
  const contact = await Contact.create(contactPayload);
  return contact;
};

/** Create a previewed PRO-186 row in the caller's batch transaction; uniqueness is name + email. */
module.exports.createImportedContact = async (payload, session) => {
  const duplicate = await Contact.findOne({
    site: payload.site,
    displayName: displayNameMatcher(payload.displayName),
    emails: { $in: payload.emails.map(displayNameMatcher) },
  })
    .setOptions({ autopopulate: false })
    .session(session);
  if (duplicate) throw new ApiError(httpStatus.CONFLICT, 'Kombinasi nama tampilan dan email sudah terdaftar');
  const normalized = await normalizeContactPayload(payload, payload.site, { session });
  const [contact] = await Contact.create([normalized], { session });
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
  // one type, or several separated by commas (any of them)
  const types = contactType
    .split(',')
    .map((type) => type.trim())
    .filter(Boolean);
  if (types.length > 0) {
    query.contactType = { $in: types };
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
    throw new ApiError(httpStatus.NOT_FOUND, 'Kontak tidak ditemukan');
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
    throw new ApiError(httpStatus.NOT_FOUND, 'Kontak tidak ditemukan');
  }

  return contact;
};

const sumOpen = async (Model, match) => {
  const [result] = await Model.aggregate([
    { $match: match },
    { $group: { _id: null, total: { $sum: '$remainingAmount' }, count: { $sum: 1 } } },
  ]);
  return result || { total: 0, count: 0 };
};

/** Reject archiving a contact that still has unpaid sales invoices or purchase bills. */
const assertNoOpenBalance = async (contact) => {
  const siteId = contact.site?._id || contact.site;
  const [receivable, payable, precision] = await Promise.all([
    sumOpen(Sale, {
      site: siteId,
      customer: contact._id,
      status: { $nin: [SALE_STATUS.DRAFT, SALE_STATUS.VOID, SALE_STATUS.PAID] },
      remainingAmount: { $gt: 0 },
      deleted: { $ne: true },
    }),
    sumOpen(PurchaseBill, {
      site: siteId,
      vendor: contact._id,
      status: { $in: [BILL_STATUS.VERIFIED, BILL_STATUS.PARTIAL_PAID] },
      remainingAmount: { $gt: 0 },
      deleted: { $ne: true },
    }),
    settingService.getDecimalPrecision(siteId),
  ]);

  const parts = [];
  if (receivable.count) {
    parts.push(`piutang Rp ${formatMoney(receivable.total, precision)} dari ${receivable.count} faktur penjualan`);
  }
  if (payable.count) {
    parts.push(`hutang Rp ${formatMoney(payable.total, precision)} dari ${payable.count} tagihan pembelian`);
  }
  if (parts.length) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Kontak "${contact.displayName}" tidak bisa diarsipkan karena masih memiliki ${parts.join(' dan ')} yang belum lunas`,
      {
        precision,
        receivable: { count: receivable.count, total: roundMoney(receivable.total, precision) },
        payable: { count: payable.count, total: roundMoney(payable.total, precision) },
      }
    );
  }
};

module.exports.archiveContactById = async (id, siteId) => {
  const contact = await Contact.findOne({
    _id: toObjectId(id, 'contactId'),
    site: toObjectId(siteId, 'siteId'),
  }).setOptions({ autopopulate: false });

  if (!contact) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Kontak tidak ditemukan');
  }

  await assertNoOpenBalance(contact);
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
    throw new ApiError(httpStatus.NOT_FOUND, 'Kontak yang diarsipkan tidak ditemukan');
  }

  if (contact.external_id) {
    const duplicate = await Contact.exists({ site: parsedSiteId, external_id: contact.external_id, deleted: false });
    if (duplicate) {
      throw new ApiError(httpStatus.CONFLICT, 'Kontak aktif lain sudah memakai external ID yang sama');
    }
  } else {
    // contacts synced through the API (with external ID) may share a name, see assertUniqueDisplayName
    await assertUniqueDisplayName(parsedSiteId, contact.displayName, contact._id);
  }

  await contact.restore();
  return contact;
};

module.exports.updateContactById = async (id, payload, siteId) => {
  const parsedSiteId = toObjectId(siteId, 'siteId');
  const contact = await Contact.findOne({ _id: toObjectId(id, 'contactId'), site: parsedSiteId }).setOptions({
    autopopulate: false,
  });

  if (!contact) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Kontak tidak ditemukan');
  }

  // a name that was already duplicated before this rule does not block other edits
  if (payload.displayName !== undefined && normalizeKey(payload.displayName) !== normalizeKey(contact.displayName)) {
    await assertUniqueDisplayName(parsedSiteId, payload.displayName, contact._id);
  }

  const normalizedPayload = await normalizeContactPayload(payload, siteId, { existing: contact });
  Object.assign(contact, normalizedPayload);
  // someone looked at the data and saved it, so it no longer needs review
  contact.needsReview = false;
  await contact.save();

  return contact;
};

module.exports.updateContactByExternalId = async (externalId, payload, siteId) => {
  const contact = await Contact.findOne({ external_id: externalId, site: toObjectId(siteId, 'siteId') }).setOptions({
    autopopulate: false,
  });

  if (!contact) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Kontak tidak ditemukan');
  }

  const normalizedPayload = await normalizeContactPayload(payload, siteId, { existing: contact });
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

  const normalizedPayload = await normalizeContactPayload(payload, siteId, { existing: existingContact });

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
    throw new ApiError(httpStatus.BAD_REQUEST, 'Nama tampilan wajib diisi untuk membuat kontak baru');
  }
  const contact = await Contact.create(normalizedPayload);
  return contact;
};

module.exports.getTemplateBuffer = async (siteId) => {
  const parsedSiteId = toObjectId(siteId, 'siteId');
  const [contactGroups, paymentTerms] = await Promise.all([
    ContactGroup.find({ site: parsedSiteId }).sort({ name: 1 }),
    getSitePaymentTerms(parsedSiteId),
  ]);
  const workbook = createTemplateWorkbook(
    contactGroups.map((group) => group.name),
    paymentTerms.map((term) => term.name)
  );
  return workbook.xlsx.writeBuffer();
};

const CONTACT_TYPES = Contact.schema.path('contactType').caster.enumValues;

/** Text of an Excel cell: hyperlinks and rich text come as objects. */
const cellText = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if (value.text !== undefined) return cellText(value.text);
    if (Array.isArray(value.richText))
      return value.richText
        .map((part) => part.text)
        .join('')
        .trim();
    if (value.result !== undefined) return cellText(value.result);
  }
  return String(value).trim();
};

/** Display names of the import rows already used by active contacts of the site: normalized name -> contact number. */
const findExistingDisplayNames = async (siteObjectId, rows) => {
  const names = [...new Set(rows.map((row) => row.displayName).filter(Boolean))];
  if (!names.length) return new Map();
  const contacts = await Contact.find({
    site: siteObjectId,
    deleted: false,
    displayName: { $in: names.map(displayNameMatcher) },
  })
    .setOptions({ autopopulate: false })
    .select('displayName contactNumber');
  return new Map(contacts.map((contact) => [normalizeKey(contact.displayName), contact.contactNumber]));
};

module.exports.importContacts = async (file, siteId) => {
  if (!file?.path) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'File impor wajib diunggah');
  }

  try {
    const rows = await parseFileRows(file.path);
    rows.forEach((row) => {
      row.displayName = cellText(row.displayName);
    });
    if (!rows.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada baris data di file impor');
    }

    const parsedSiteId = toObjectId(siteId, 'siteId');
    const [accountByCode, contactGroupByName, paymentTerms, existingNames] = await Promise.all([
      resolveAccountMapping(parsedSiteId, rows),
      resolveContactGroupMapping(parsedSiteId, rows),
      getSitePaymentTerms(parsedSiteId),
      findExistingDisplayNames(parsedSiteId, rows),
    ]);
    const duplicateNamesInFile = findDuplicateDisplayNames(rows);

    const rowResults = await Promise.all(
      rows.map(async (row) => {
        const errors = [];
        const addError = (field, message) => errors.push({ row: row.rowNumber, field, message });
        // runs one check; a failing check is recorded so the user sees every problem of the row at once
        const check = (field, fn) => {
          try {
            return fn();
          } catch (err) {
            addError(err.field || field, err.message);
            return undefined;
          }
        };

        const { displayName } = row;
        const nameKey = normalizeKey(displayName);
        if (duplicateNamesInFile.has(nameKey)) {
          addError(
            'Display Name',
            `Nama tampilan "${displayName}" dipakai lebih dari sekali di file (baris ${duplicateNamesInFile
              .get(nameKey)
              .join(', ')})`
          );
        }
        if (existingNames.has(nameKey)) {
          addError(
            'Display Name',
            `Nama tampilan "${displayName}" sudah dipakai kontak lain (${existingNames.get(nameKey)})`
          );
        }

        const contactTypes = splitByComma(row.contactType);
        if (!contactTypes.length) addError('Contact Type', 'Contact Type wajib diisi');
        const invalidTypes = contactTypes.filter((type) => !CONTACT_TYPES.includes(type));
        if (invalidTypes.length) {
          addError(
            'Contact Type',
            `Contact Type "${invalidTypes.join(', ')}" tidak dikenal. Pilihan: ${CONTACT_TYPES.join(', ')}`
          );
        }

        const identity = { type: cellText(row.identity.type), number: normalizeIdentityNumber(row.identity.number) };
        const identityError = getIdentityError(identity);
        if (identityError) addError('Identity Number', identityError);

        const emailList = splitByComma(cellText(row.emails));
        if (!emailList.length) addError('Emails', 'Emails wajib diisi');
        const invalidEmails = emailList.filter((email) => !EMAIL_PATTERN.test(email));
        if (invalidEmails.length) addError('Emails', `Email tidak valid: ${invalidEmails.join(', ')}`);

        const mappingAccount = {
          defaultPaymentTerm: check('Default Payment Term', () =>
            resolvePaymentTermDays(row.mappingAccount?.defaultPaymentTerm, paymentTerms)
          ),
        };

        const billingRegion = check('Billing Province', () => resolveRegion('Billing', row.addresses.billing.detail));
        if (billingRegion) row.addresses.billing.detail = { ...row.addresses.billing.detail, ...billingRegion };
        if (!row.addresses.shipping.isSameAsBilling) {
          const shippingRegion = check('Shipping Province', () => resolveRegion('Shipping', row.addresses.shipping.detail));
          if (shippingRegion) row.addresses.shipping.detail = { ...row.addresses.shipping.detail, ...shippingRegion };
        }

        const bankName = row.bankAccounts[0]?.bankName;
        if (bankName) {
          const bank = BANK_NAMES.find((name) => normalizeKey(name) === normalizeKey(bankName));
          if (bank) row.bankAccounts[0].bankName = bank;
          else addError('Bank Name', `Bank Name "${bankName}" tidak ada di daftar bank`);
        }
        const bankAccounts = check('Bank Name', () => normalizeBankAccounts(row.bankAccounts));

        const accountCodes = { arAccount: row.mappingAccount.arAccountCode, apAccount: row.mappingAccount.apAccountCode };
        CONTACT_ACCOUNT_RULES.forEach((rule) => {
          const code = cellText(accountCodes[rule.key]);
          if (!code) return;
          const account = accountByCode[code];
          if (!account) {
            addError(rule.field, `${rule.field} "${code}" tidak ditemukan di daftar akun`);
            return;
          }
          const categoryError = getAccountCategoryError(rule, account);
          if (categoryError) {
            addError(rule.field, categoryError);
            return;
          }
          mappingAccount[rule.key] = account.id;
        });

        if (errors.length) return { doc: null, errors };

        try {
          const payload = await normalizeContactPayload(
            {
              ...row,
              displayName,
              contactType: contactTypes,
              identity,
              emails: emailList,
              bankAccounts,
              mappingAccount,
            },
            parsedSiteId,
            { groupMapByLowerName: contactGroupByName, skipAccountCategoryCheck: true }
          );

          const doc = new Contact(payload);
          const err = doc.validateSync();
          if (err) {
            Object.values(err.errors || {}).forEach((item) => addError(item.path, item.message));
            if (!errors.length) addError(null, err.message);
            return { doc: null, errors };
          }
          return { doc, errors };
        } catch (err) {
          // contact groups and head (non postable) accounts are checked while normalizing
          const field = /grup kontak/i.test(err.message) ? 'Contact Groups' : err.field || null;
          addError(field, err.message);
          return { doc: null, errors };
        }
      })
    );

    const docs = rowResults.filter((item) => item.doc).map((item) => item.doc);
    const validationErrors = rowResults.flatMap((item) => item.errors);

    if (validationErrors.length) {
      const failedRows = new Set(validationErrors.map((item) => item.row)).size;
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Impor dibatalkan: ${failedRows} dari ${rows.length} baris tidak valid. Tidak ada kontak yang disimpan, perbaiki baris berikut lalu impor ulang`,
        validationErrors
      );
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
  const [contacts, contactGroups, paymentTerms] = await Promise.all([
    Contact.find({ site: parsedSiteId })
      .populate('mappingAccount.arAccount mappingAccount.apAccount')
      .populate('contactGroups')
      .sort({ createdAt: -1 }),
    ContactGroup.find({ site: parsedSiteId }).sort({ name: 1 }),
    getSitePaymentTerms(parsedSiteId),
  ]);

  const workbook = createTemplateWorkbook(
    contactGroups.map((group) => group.name),
    paymentTerms.map((term) => term.name),
    Math.max(TEMPLATE_MIN_ROWS, contacts.length)
  );
  const worksheet = workbook.getWorksheet(TEMPLATE_SHEET_NAME);

  const paymentTermLabel = (days) => {
    const value = days ?? DEFAULT_PAYMENT_TERM_DAYS;
    const term = paymentTerms.find((item) => item.days === value);
    return term ? term.name : String(value);
  };

  contacts.forEach((contact, index) => {
    const billing = contact.addresses?.billing || {};
    const shipping = contact.addresses?.shipping || {};
    const bankAccount = contact.bankAccounts?.[0] || {};
    const contactGroupNames = (contact.contactGroups || [])
      .map((group) => (typeof group === 'string' ? group : group?.name || ''))
      .filter(Boolean);

    const row = worksheet.getRow(TEMPLATE_FIRST_DATA_ROW + index);
    const rowValues = [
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
      billing.detail?.zipCode || '',
      billing.detail?.province || '',
      billing.detail?.city || '',
      shipping.isSameAsBilling === false ? 'FALSE' : 'TRUE',
      shipping.general || '',
      shipping.detail?.zipCode || '',
      shipping.detail?.province || '',
      shipping.detail?.city || '',
      bankAccount.bankName || '',
      bankAccount.branch || '',
      bankAccount.accountHolder || '',
      bankAccount.accountNumber || '',
      contact.mappingAccount?.arAccount?.accountNumber || '',
      contact.mappingAccount?.apAccount?.accountNumber || '',
      paymentTermLabel(contact.mappingAccount?.defaultPaymentTerm),
    ];
    // Assign per cell so the pre-styled template row keeps its fill and borders.
    rowValues.forEach((value, columnIndex) => {
      row.getCell(columnIndex + 1).value = value;
    });
  });

  return workbook.xlsx.writeBuffer();
};
