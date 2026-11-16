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
  'Billing Alamat Lengkap',
  'Billing Zip Code',
  'Billing Province',
  'Billing City',
  'Shipping Same As Billing',
  'Shipping Alamat Lengkap',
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
  { title: 'STEP 2: BILLING ADDRESS', from: 'Billing Alamat Lengkap', to: 'Billing City', color: 'FF0284C7' },
  { title: 'STEP 3: SHIPPING ADDRESS', from: 'Shipping Same As Billing', to: 'Shipping City', color: 'FF002B7F' },
  { title: 'STEP 4: BANK & ACCOUNTING', from: 'Bank Name', to: 'Default Payment Term', color: 'FF0284C7' },
];

const TEMPLATE_WIDE_COLUMNS = ['Billing Alamat Lengkap', 'Shipping Alamat Lengkap'];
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

const normalizeKey = (value) =>
  String(value || '')
    .trim()
    .toLowerCase();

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

  await assertPostableAccounts([mappingAccount.arAccount, mappingAccount.apAccount]);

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
    'Columns with (*) are mandatory (Display Name, Contact Type, Emails). Province, City, Bank Name and Default Payment Term use dropdowns. See the "Reference & Options Guide" sheet for details.';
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

  const contactTypeOptions = ['Pelanggan', 'Supplier', 'Karyawan', 'Lainnya'];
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

  const applyValidation = (columnName, formula, error) => {
    const col = TEMPLATE_COLUMNS.indexOf(columnName) + 1;
    for (let i = TEMPLATE_FIRST_DATA_ROW; i <= lastDataRow; i += 1) {
      templateSheet.getCell(i, col).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [typeof formula === 'function' ? formula(i) : formula],
        showErrorMessage: true,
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
  applyValidation('Bank Name', `'Options'!$F$1:$F$${BANK_NAMES.length}`, 'Pilih nama bank yang tersedia');
  if (paymentTermOptions.length) {
    applyValidation(
      'Default Payment Term',
      `'Options'!$G$1:$G$${paymentTermOptions.length}`,
      'Pilih Payment Term dari master data'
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
    ['Display Name', 'Free text', 'Mandatory', 'PT Maju Jaya'],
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
    ['AR / AP Account Code', 'Account Number from Chart of Accounts', 'Must match an account of the same site', '1-10200'],
    [
      'Default Payment Term',
      paymentTermOptions.join(', ') || '(no payment term yet)',
      'Dropdown List. Empty = 30 days',
      paymentTermOptions[0] || '',
    ],
    ['Import Behaviour', 'All rows or nothing', 'If one row fails validation, all rows are canceled', '-'],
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
            general: getCell('Billing Alamat Lengkap') ?? getCell('Billing Address'),
            detail: {
              zipCode: getCell('Billing Zip Code'),
              city: getCell('Billing City'),
              province: getCell('Billing Province'),
            },
          },
          shipping: {
            isSameAsBilling: toBoolean(getCell('Shipping Same As Billing'), true),
            general: getCell('Shipping Alamat Lengkap') ?? getCell('Shipping Address'),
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

const resolvePaymentTermDays = (value, paymentTerms) => {
  if (value === null || value === undefined || String(value).trim() === '') return DEFAULT_PAYMENT_TERM_DAYS;
  const term = paymentTerms.find((item) => normalizeKey(item.name) === normalizeKey(value));
  if (term) return term.days;
  throw new Error(`Default Payment Term "${value}" not found`);
};

/** Validates Province/City against the Indonesia region list and returns canonical names. */
const resolveRegion = (label, detail = {}) => {
  const provinceValue = String(detail.province || '').trim();
  const cityValue = String(detail.city || '').trim();
  if (!provinceValue && !cityValue) return { province: '', city: '' };

  const province = provinceValue ? findProvince(provinceValue) : null;
  if (provinceValue && !province) throw new Error(`${label} Province "${provinceValue}" not found`);
  if (!cityValue) return { province: province || '', city: '' };

  const cities = province ? INDONESIA_REGIONS[province] : Object.values(INDONESIA_REGIONS).flat();
  const city = cities.find((name) => normalizeKey(name) === normalizeKey(cityValue));
  if (!city) {
    throw new Error(`${label} City "${cityValue}" not found${province ? ` in ${province}` : ''}`);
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
    const paymentTerms = await getSitePaymentTerms(parsedSiteId);
    const rowResults = await Promise.all(
      rows.map(async (row, index) => {
        try {
          const mappingAccount = {
            defaultPaymentTerm: resolvePaymentTermDays(row.mappingAccount?.defaultPaymentTerm, paymentTerms),
          };

          const billingRegion = resolveRegion('Billing', row.addresses.billing.detail);
          row.addresses.billing.detail = { ...row.addresses.billing.detail, ...billingRegion };
          if (!row.addresses.shipping.isSameAsBilling) {
            const shippingRegion = resolveRegion('Shipping', row.addresses.shipping.detail);
            row.addresses.shipping.detail = { ...row.addresses.shipping.detail, ...shippingRegion };
          }

          const bankName = row.bankAccounts[0]?.bankName;
          if (bankName) {
            const bank = BANK_NAMES.find((name) => normalizeKey(name) === normalizeKey(bankName));
            if (!bank) throw new Error(`Bank Name "${bankName}" not found`);
            row.bankAccounts[0].bankName = bank;
          }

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

          const emailList = (Array.isArray(payload.emails) ? payload.emails : splitByComma(payload.emails)).filter(Boolean);
          if (!emailList.length) throw new Error('Emails is required');
          const invalidEmail = emailList.find((email) => !EMAIL_PATTERN.test(email));
          if (invalidEmail) throw new Error(`Emails "${invalidEmail}" is not a valid email address`);
          payload.emails = emailList;
          if (!payload.contactType.length) throw new Error('Contact Type is required');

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
              row: rows[index].rowNumber,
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
    console.log('Exporting contact:', contact.displayName);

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
      shipping.isSameAsBilling !== undefined ? String(shipping.isSameAsBilling) : 'true',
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
