const { getDisplayStatus } = require('./sale.status');
const { salesPdfModel, renderSalesPdf } = require('./sale.documentPdf');

/** Build the customer-facing invoice HTML from the same stored amounts shown in the detail API. */
const generateInvoiceHtml = (sale, { siteName, customer, company, precision } = {}) => {
  const issuer = company || { name: siteName || '' };
  const model = salesPdfModel('invoice', sale, precision, { customer, status: getDisplayStatus(sale).code });
  return renderSalesPdf(model, issuer);
};

module.exports = { generateInvoiceHtml };
