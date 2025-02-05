/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
// const config = require('../../config/config');

const { MasterBank } = require('../masterBank');
const { MasterContactType } = require('../masterContactType');
const { MasterIdentityType } = require('../masterIdentityType');
const { MasterPaymentTerms } = require('../masterPaymentTerms');

const migrate = async () => {
  const masterContactType = [
    {
      name: 'Employee',
    },
    {
      name: 'Customer',
    },
    {
      name: 'Supplier',
    },
    {
      name: 'Other',
    },
  ];

  const masterContacts = await MasterContactType.find({
    name: {
      $in: masterContactType.map((m) => m.name),
    },
  });

  if (!masterContacts.length > 0) {
    const results = await MasterContactType.create(masterContactType);
    if (results.length === masterContactType.length) {
      console.log('MasterContactType created');
    }
  }

  const masterIdentityType = [
    {
      type: 'KTP',
    },
    {
      type: 'SIM',
    },
    {
      type: 'Passport',
    },
  ];

  const masterIdentities = await MasterIdentityType.find({
    type: {
      $in: masterIdentityType.map((m) => m.type),
    },
  });

  if (!masterIdentities.length > 0) {
    const results = await MasterIdentityType.create(masterIdentityType);
    if (results.length === masterIdentityType.length) {
      console.log('MasterIdentityType created');
    }
  }

  const masterPaymentTerms = [
    {
      name: 'COD',
      isCustom: false,
      isCOD: true,
      daysCount: 0,
    },
    {
      name: '60 Days',
      isCustom: false,
      isCOD: false,
      daysCount: 60,
    },
    {
      name: '30 Days',
      isCustom: false,
      isCOD: false,
      daysCount: 30,
    },
    {
      name: '15 Days',
      isCustom: false,
      isCOD: false,
      daysCount: 15,
    },
    {
      name: '7 Days',
      isCustom: false,
      isCOD: false,
      daysCount: 7,
    },
    {
      name: 'Custom',
      isCustom: true,
      isCOD: false,
      daysCount: 0,
    },
  ];

  const masterPaymentTerm = await MasterPaymentTerms.find({
    name: {
      $in: masterPaymentTerms.map((m) => m.name),
    },
  });

  if (!masterPaymentTerm.length > 0) {
    const results = await MasterPaymentTerms.create(masterPaymentTerms);
    if (results.length === masterPaymentTerms.length) {
      console.log('MasterPaymentTerms created');
    }
  }

  const masterBanks = [
    {
      name: 'BCA',
    },
    {
      name: 'BNI',
    },
    {
      name: 'BRI',
    },
    {
      name: 'MANDIRI',
    },
  ];

  const masterBank = await MasterBank.find({
    name: {
      $in: masterBanks.map((m) => m.name),
    },
  });

  if (!masterBank.length > 0) {
    const results = await MasterBank.create(masterBanks);
    if (results.length === masterBanks.length) {
      console.log('MasterBank created');
    }
  }
};

module.exports = { migrate };
