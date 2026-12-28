const httpStatus = require('http-status');
const { resolvePeriod } = require('../purchase/purchase.period');
const ApiError = require('../../utils/ApiError');
const settingService = require('../setting/setting.service');
const companyService = require('../companyProfile/companyProfile.service');
const expenseService = require('./purchaseBill.expense.service');
const { Tag } = require('../tag/tag.model');
const { expenseAmounts } = require('./purchaseBill.expense.presentation');
const { buildPurchaseList } = require('../purchase/purchase.list.calc');
const { buildPurchaseDocument } = require('../purchase/purchase.document.calc');
const listRenderers = require('../purchase/purchase.list.export');
const documentRenderers = require('../purchase/purchase.document.export');
const { withSignatureQrs } = require('../purchase/purchase.signatures');

const idOf = (value) => String(value?._id || value?.id || value || '');

/** Resolve tag names once for all matching expenses, restricted to the active site. */
const withTags = async (docs, site) => {
  const ids = [...new Set(docs.flatMap((doc) => (doc.tags || []).map(idOf)))];
  const tags = ids.length
    ? await Tag.find({ _id: { $in: ids }, site, deleted: false })
        .setOptions({ autopopulate: false })
        .select('_id name')
        .lean()
    : [];
  const names = new Map(tags.map((tag) => [idOf(tag), tag.name]));
  return docs.map((doc) => ({
    ...doc,
    exportTags: (doc.tags || [])
      .map((tag) => names.get(idOf(tag)) || '')
      .filter(Boolean)
      .join(', '),
  }));
};

/** Export the same search, filters and order as the expense list, without pagination. */
const exportExpenseList = async (site, query, actor) => {
  const { format = 'xlsx', page, limit, ...filters } = query;
  const precision = await settingService.getDecimalPrecision(site);
  const { items } = await expenseService.getExpenses(site, filters, actor, { all: true, precision });
  if (!items.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada dokumen sesuai filter untuk diekspor');
  const [docs, company] = await Promise.all([withTags(items, site), companyService.getCompanyForDocuments(site)]);
  const report = buildPurchaseList(
    'expenses',
    docs.map((doc) => {
      const amounts = expenseAmounts(doc);
      return { ...doc, amounts, expenseNames: [...new Set(amounts.lines.map((line) => line.name))].join(', ') };
    }),
    { precision, period: resolvePeriod(filters) }
  );
  const buffer = await { xlsx: listRenderers.toXlsx, csv: listRenderers.toCsv, pdf: listRenderers.toPdf }[format](
    report,
    company
  );
  return { buffer, filename: `${report.filename}.${format}` };
};

/** Export only the requested expense through its own site/type-scoped detail loader. */
const exportExpenseDocument = async (expenseId, site, actor, format = 'xlsx') => {
  const precision = await settingService.getDecimalPrecision(site);
  const [expense, company] = await Promise.all([
    expenseService.getExpense(expenseId, site, actor, { precision }),
    companyService.getCompanyForDocuments(site),
  ]);
  const [doc] = await withTags([expense], site);
  const latest = (actions) => [...(doc.expenseLog || [])].reverse().find((event) => actions.includes(event.action));
  const submission = latest(['SUBMITTED', 'RESUBMITTED']);
  const verification = latest(['VERIFIED']);
  const slot = (caption, action, event, fallback) => ({
    caption,
    action,
    name: (event?.by || fallback)?.name,
    title: event?.roleName || (event?.by || fallback)?.roles?.join(', '),
    at: event?.at,
  });
  const signatures = await withSignatureQrs(
    doc.transactionNumber,
    [
      slot('Diajukan oleh', 'Diajukan', submission, doc.createdByInfo),
      slot('Diverifikasi oleh', 'Diverifikasi', verification),
    ],
    { logo: company.logo, document: { model: 'PurchaseBill', id: expenseId } }
  );
  const model = buildPurchaseDocument('expenses', { expense: doc, precision, company, signatures });
  const buffer = await { xlsx: documentRenderers.toXlsx, csv: documentRenderers.toCsv, pdf: documentRenderers.toPdf }[
    format
  ](model);
  const filename = String(doc.transactionNumber).replace(/[^A-Za-z0-9._-]+/g, '-');
  return { buffer, filename: `${filename}.${format}` };
};
module.exports = { exportExpenseList, exportExpenseDocument };
