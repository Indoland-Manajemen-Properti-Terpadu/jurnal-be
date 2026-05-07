/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const { PaymentTerm } = require('../../modules/paymentTerm/paymentTerm.model');
const { Site } = require('../site.model');

const defaultPaymentTerms = [
  { name: 'Cash on Delivery', days: 0 },
  { name: 'Net 30', days: 30 },
  { name: 'Net 15', days: 15 },
  { name: 'Net 60', days: 60 },
  { name: 'Custom', days: 0 },
];

const migrate = async () => {
  try {
    console.log('Start migration Payment Terms...');
    const sites = await Site.find();

    for (const site of sites) {
      for (const pt of defaultPaymentTerms) {
        const existing = await PaymentTerm.findOne({ name: pt.name, site: site._id });
        if (!existing) {
          await PaymentTerm.create({ ...pt, site: site._id, isDefault: true });
          console.log(`  Payment term "${pt.name}" created for site ${site.name}`);
        }
      }
    }

    console.log('End migration Payment Terms');
  } catch (e) {
    console.error('Error migrating payment terms:', e);
  }
};

module.exports = { migrate };
