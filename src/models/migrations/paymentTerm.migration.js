/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
const { PaymentTerm } = require('../../modules/paymentTerm/paymentTerm.model');
const { Site } = require('../site.model');

const defaultPaymentTerms = [
  {
    name: 'Kirim bertahap — bayar per penerimaan',
    days: 30,
    appliesTo: 'goods',
    advanceType: 'none',
    billingSplit: 'milestone',
    defaultInstallments: 3,
    dueBasis: 'receipt_date',
  },
  { name: 'Cash on Delivery', days: 0 },
  { name: 'Net 30', days: 30 },
  { name: 'Net 15', days: 15 },
  { name: 'Net 60', days: 60 },
  { name: 'Custom', days: 0 },
].map((pt) => ({ ...pt, hasDueTerm: pt.days > 0, defaultDueDays: pt.days }));

/**
 * Terms saved before the mechanism fields existed (only name + days): a single bill without advance, due `days` after
 * the vendor invoice (no due term when days is 0). Idempotent: only touches terms without `appliesTo`.
 */
const backfillMechanism = async () => {
  const result = await PaymentTerm.collection.updateMany({ appliesTo: { $exists: false } }, [
    {
      $set: {
        appliesTo: 'both',
        description: '',
        usageExample: '',
        advanceType: 'none',
        billingSplit: 'single',
        hasDueTerm: { $gt: [{ $ifNull: ['$days', 0] }, 0] },
        dueBasis: 'vendor_invoice_date',
        hasRetention: false,
        advanceOutsideInstallments: false,
        defaultDueDays: { $ifNull: ['$days', 0] },
        isActive: true,
      },
    },
  ]);
  if (result.modifiedCount) console.log(`  Payment term mechanism filled for ${result.modifiedCount} term(s)`);
};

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

    await backfillMechanism();

    console.log('End migration Payment Terms');
  } catch (e) {
    console.error('Error migrating payment terms:', e);
  }
};

module.exports = { migrate };
