/* eslint-disable no-await-in-loop, no-restricted-syntax */
/** Explicit repair of open legacy advance balances; default is read-only. See docs/PRO-167.md. */
process.env.SKIP_MIGRATION_ON_IMPORT = '1';

const run = async () => {
  const option = (name) => (process.argv.find((arg) => arg.startsWith(`--${name}=`)) || '').split('=').slice(1).join('=');
  const site = option('site');
  const actorId = option('actor');
  const date = option('date');
  const reason = option('reason');
  const apply = process.argv.includes('--apply');
  if (!/^[a-f\d]{24}$/i.test(site) || !/^[a-f\d]{24}$/i.test(actorId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !reason) {
    throw new Error('Wajib --site=<id> --actor=<id> --date=YYYY-MM-DD --reason="alasan"; tambahkan --apply setelah dry-run');
  }
  // Imports stay inside the command: reading help or importing this script never connects to a database.
  const mongoose = require('mongoose'); // eslint-disable-line global-require
  const config = require('../src/config/config'); // eslint-disable-line global-require
  const { User } = require('../src/models/user.model'); // eslint-disable-line global-require
  const { PettyCashAdvance } = require('../src/modules/pettyCash/pettyCashAdvance.model'); // eslint-disable-line global-require
  const { legacyAdvanceBalance } = require('../src/modules/pettyCash/pettyCashAdvance.accounting'); // eslint-disable-line global-require
  const { backfillLegacyAdvance } = require('../src/modules/pettyCash/pettyCashAdvance.service'); // eslint-disable-line global-require
  try {
    await mongoose.connect(config.mongoose.url, config.mongoose.options);
    const actor = await User.findOne({ _id: actorId, site, isActive: { $ne: false } });
    if (!actor) throw new Error('Actor aktif pada site ini tidak ditemukan');
    const advances = await PettyCashAdvance.find({
      site,
      status: { $in: ['DISBURSED', 'SETTLEMENT_SUBMITTED', 'CUSTODIAN_VERIFIED'] },
      disbursementJournal: null,
    }).setOptions({ autopopulate: false });
    for (const advance of advances) {
      const amount = legacyAdvanceBalance(advance);
      if (amount !== null) {
        const result = apply
          ? await backfillLegacyAdvance(advance._id, { date, reason }, { site, actor, ip: 'repair-script' })
          : { id: String(advance._id), amount, posted: false };
        console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', number: advance.advanceNumber, ...result }));
      }
    }
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  run().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
