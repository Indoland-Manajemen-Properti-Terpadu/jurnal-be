const httpStatus = require('http-status');
const moment = require('moment');
const pdf = require('html-pdf');
const { format } = require('@fast-csv/format');
const { pick, values, filter } = require('lodash');
const reportService = require('./report.service');
const catchAsync = require('../../utils/catchAsync');

module.exports.getReportJournalEntry = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, transactionNumber: { $ne: 0 } };

  if (req.query.fromDate || req.query.toDate) {
    filter.transactionDate = {};

    if (req.query.fromDate) {
      filter.transactionDate.$gte = new Date(req.query.fromDate);
    }

    if (req.query.toDate) {
      filter.transactionDate.$lte = new Date(req.query.toDate);
    }
  }

  const data = await reportService.getReportJournalEntry(filter);

  res.status(httpStatus.OK).send(data);
});

module.exports.getReportBalance = catchAsync(async (req, res) => {
  const filter2 = { site: req.site.id };
  const filter1 = { site: req.site.id, deleted: false };

  // Add date range filtering
  if (req.query.fromDate || req.query.toDate) {
    filter2.transactionDate = {};

    if (req.query.fromDate) {
      filter2.transactionDate.$gte = new Date(req.query.fromDate);
    }

    if (req.query.toDate) {
      filter2.transactionDate.$lte = new Date(req.query.toDate);
    }
  }

  const reports = await reportService.getReportBalance(filter1, filter2, req);

  res.status(httpStatus.OK).send(reports);
});

module.exports.getIncomeStatement = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate']) };
  const datas = await reportService.getIncomeStatement(filter);
  res.status(httpStatus.OK).send(datas);
});

module.exports.downloadIncomeStatement = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate', 'type']) };
  const datas = await reportService.getIncomeStatement(filter);
  const $filename = `income-statement-${moment().format('YYYY-MM-DD_HH-mm')}`;
  if (filter.type === 'csv') {
    res.setHeader('Content-Disposition', `attachment; filename="${$filename}.csv"`);
    res.setHeader('Content-Type', 'text/csv');
    const rows = [];

    values(datas).forEach((section) => {
      section.accounts.forEach((account) => {
        const name = account.accountNumber ? `${account.accountNumber} - ${account.name}` : account.name;
        rows.push({
          Category: section.name,
          Name: name,
          Total: account.totalAmount,
        });
      });
    });

    const csvStream = format({ headers: true });

    csvStream.pipe(res);

    rows.forEach((row) => csvStream.write(row));
    csvStream.end();
  } else {
    res.setHeader('Content-Disposition', `attachment; filename="${$filename}.pdf"`);
    res.setHeader('Content-Type', 'application/pdf');
    // -------- html-pdf ---------
    const dataValues = values(datas);
    const html = `
    <html>
    <head>
        <style>
        body { font-family: Arial, sans-serif; }
        table {
            width: 100%;
            border-collapse: collapse;
            margin: 20px 0;
            page-break-inside: auto;
        }
        th, td {
            border: 1px solid #ddd;
            padding: 8px;
        }
        th {
            background-color: #f4f4f4;
        }
        .category-header {
            font-weight: bold;
            background-color: #cccccc;
            page-break-before: always;
        }
        .total-row {
            font-weight: bold;
            background-color: #f9f9f9;
        }
        .total-cell {
            text-align: right;
        }
        @media print {
            tr {
                page-break-inside: avoid;
            }
        }
        </style>
    </head>
    <body>
        <h1>Report Income Statement</h1>
        <table>
            ${dataValues
              .map(
                (section) =>
                  `
                <tr class="category-header">
                    <td colspan="2">${section.name}</td>
                </tr>
                ${section.accounts
                  .map((account) => {
                    const formattedTotal = new Intl.NumberFormat('id-ID', {
                      style: 'currency',
                      currency: 'IDR',
                    }).format(Math.abs(account.totalAmount));
                    const total = account.totalAmount < 0 ? `(${formattedTotal})` : formattedTotal;

                    return `
                    <tr ${account.isBold ? 'class="total-row"' : ''}>
                        <td>${account.accountNumber ? `${account.accountNumber} - ${account.name}` : account.name}</td>
                        <td class="total-cell">${total}</td>
                    </tr>
                `;
                  })
                  .join('')}`
              )
              .join('')}
        </table>
    </body>
    </html>
    `;

    const options = {
      format: 'A4',
      border: '10mm',
    };

    pdf.create(html, options).toBuffer((err, buffer) => {
      if (err) {
        return res.status(500).send('Error generating PDF');
      }
      res.setHeader('Content-Disposition', `attachment; filename="${$filename}.pdf"`);
      res.setHeader('Content-Type', 'application/pdf');
      res.send(buffer);
    });
  }
});

module.exports.getTrialBalanceReport = catchAsync(async (req, res) => {
  const filter1 = { site: req.site.id };
  const filter2 = { site: req.site.id };

  if (req.query.fromDate || req.query.toDate) {
    filter1.period = {};
    filter2.transactionDate = {};

    if (req.query.fromDate) {
      filter1.period.$gte = new Date(req.query.fromDate);
      filter2.transactionDate.$gte = new Date(req.query.fromDate);
    }

    if (req.query.toDate) {
      filter1.period.$lte = new Date(req.query.toDate);
      filter2.transactionDate.$lte = new Date(req.query.toDate);
    }
  }

  const reports = await reportService.getTrialBalanceReport(filter1, filter2, req);

  res.status(httpStatus.OK).send(reports);
});
