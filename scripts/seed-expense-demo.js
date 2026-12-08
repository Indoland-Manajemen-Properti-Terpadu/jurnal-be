/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax */
/**
 * Data demo Biaya yang sudah lewat jatuh tempo: 4 biaya "bayar nanti" (listrik, internet, air, kebersihan), satu di
 * antaranya sudah dibayar sebagian. Dibuat lewat service sungguhan (jurnal Dr biaya, Cr hutang usaha; pembayaran
 * Dr hutang usaha, Cr kas/bank), jadi saldo dan jurnalnya konsisten.
 * Menulis ke DB dari .env dan hanya untuk DB dev. Berhenti bila data demo sudah ada.
 *   node scripts/seed-expense-demo.js [siteId]
 * Syarat: site punya kontak, akun biaya (BOP/BLN/HPP), akun kas/bank (KB), dan pemetaan akun "accounts_payable".
 */
require('dotenv').config();
const mongoose = require('mongoose');
const moment = require('moment-timezone');
const expenseService = require('../src/modules/expense/expense.service');
const { Expense } = require('../src/modules/expense/expense.model');
const { ExpensePayment } = require('../src/modules/expense/expensePayment.model');
const { EXPENSE_CATEGORY_IDS } = require('../src/modules/expense/expense.constant');
const { Account } = require('../src/modules/account/account.model');
require('../src/modules/contact/contactGroup.model');
const { Contact } = require('../src/modules/contact/contact.model');
const { Tax } = require('../src/modules/tax/tax.model');
const { User } = require('../src/models/user.model');
const { Site } = require('../src/models/site.model');

const DEMO_PREFIX = 'DEMO-JT';

// days ago: transaction, due date (all in the past), what was paid so far
const EXPENSES = [
  { key: 'listrik', desc: 'Tagihan listrik gedung', amount: 12500000, tx: 60, due: 30, paid: 0 },
  { key: 'internet', desc: 'Langganan internet dedicated', amount: 2750000, tx: 40, due: 15, paid: 1000000 },
  { key: 'air', desc: 'Tagihan air PDAM', amount: 850000, tx: 25, due: 7, paid: 0 },
  { key: 'kebersihan', desc: 'Jasa kebersihan bulanan', amount: 4200000, tx: 20, due: 3, paid: 0, tax: true },
];

const daysAgo = (n) => moment().subtract(n, 'days').startOf('day').toDate();

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  // a collection that does not exist yet cannot be written to inside a transaction
  await Promise.all([Expense, ExpensePayment].map((Model) => Model.createCollection().then(() => Model.init())));
  const site = process.argv[2] ? await Site.findById(process.argv[2]) : await Site.findOne({}).sort({ createdAt: 1 });
  if (!site) throw new Error(`Site ${process.argv[2] || ''} tidak ditemukan di DB ini.`);
  const siteId = String(site._id);
  console.log(`Site: ${site.name} (${siteId})`);
  const findUser = (query) => User.findOne(query).setOptions({ autopopulate: false });
  const admin = (await findUser({ email: 'test.admin.admin@proapps.id' })) || (await findUser({ site: siteId }));
  if (!admin) throw new Error('Site belum punya user.');
  const actor = String(admin._id);
  // an expense waits for approval and is journaled only then: a super admin other than the maker approves it
  const approver = await User.findOne({ site: siteId, role: 'superadmin', _id: { $ne: admin._id } });
  if (!approver) throw new Error('Butuh satu user super admin selain pembuat untuk menyetujui biaya demo');

  if (await Expense.exists({ site: siteId, referenceNumber: new RegExp(`^${DEMO_PREFIX}`) })) {
    console.log('Data demo biaya sudah ada.');
    process.exit(0);
  }

  const withCategory = (query) =>
    Account.find({ site: siteId, deleted: false, isArchived: false, ...query })
      .setOptions({ autopopulate: false })
      .populate({ path: 'category', select: 'categoryID', options: { autopopulate: false } });
  const postable = (accounts) => accounts.filter((a) => !a.subAccount || a.subAccount.length === 0);

  const expenseAccounts = postable(await withCategory({})).filter((a) =>
    EXPENSE_CATEGORY_IDS.includes(a.category && a.category.categoryID)
  );
  const cashAccounts = postable(await withCategory({})).filter((a) => a.category && a.category.categoryID === 'KB');
  const contacts = await Contact.find({ site: siteId }).setOptions({ autopopulate: false }).limit(4);
  if (expenseAccounts.length === 0) throw new Error('Site belum punya akun biaya (BOP/BLN/HPP) yang bisa diposting.');
  if (cashAccounts.length === 0) throw new Error('Site belum punya akun kas/bank yang bisa diposting.');
  if (contacts.length === 0) throw new Error('Site belum punya kontak untuk dijadikan penerima.');

  // an account whose name fits the expense, else the next one of the list
  const accountFor = (item, index) =>
    expenseAccounts.find((a) => new RegExp(item.key.slice(0, 5), 'i').test(a.name)) ||
    expenseAccounts[index % expenseAccounts.length];
  const tax = await Tax.findOne({ site: siteId, purchaseAccount: { $ne: null } }).setOptions({ autopopulate: false });

  for (const [index, item] of EXPENSES.entries()) {
    let expense = await expenseService.createExpense(
      {
        transactionDate: daysAgo(item.tx),
        payLater: true,
        dueDate: daysAgo(item.due),
        contact: contacts[index % contacts.length]._id,
        referenceNumber: `${DEMO_PREFIX}-${String(index + 1).padStart(2, '0')}`,
        lines: [
          {
            expenseAccount: accountFor(item, index)._id,
            description: item.desc,
            amount: item.amount,
            ...(item.tax && tax ? { tax: tax._id } : {}),
            tags: [],
          },
        ],
        deductions: [],
        tags: [],
        memo: 'Data demo: sudah lewat jatuh tempo',
      },
      siteId,
      actor
    );
    expense = await expenseService.approveExpense(expense._id, '', siteId, approver);
    if (item.paid > 0) {
      expense = await expenseService.payExpense(
        expense._id,
        {
          transactionDate: daysAgo(item.due + 2),
          amount: item.paid,
          depositAccount: cashAccounts[0]._id,
          referenceNumber: `${DEMO_PREFIX}-PAY-${index + 1}`,
          memo: 'Pembayaran sebagian (demo)',
        },
        siteId,
        actor
      );
    }
    console.log(
      `${expense.transactionNumber}  ${item.desc}  jatuh tempo ${moment(expense.dueDate).format('DD/MM/YYYY')}  ` +
        `${expense.status}  sisa ${expense.remainingAmount}`
    );
  }
  console.log('Selesai: 4 biaya lewat jatuh tempo dibuat.');
  process.exit(0);
})().catch((err) => {
  console.error('Seeder biaya gagal:', err.message);
  process.exit(1);
});
