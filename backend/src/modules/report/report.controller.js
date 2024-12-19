const httpStatus = require('http-status');
const moment = require('moment');
const pdf = require('html-pdf');
const { pick } = require('lodash');
const { format } = require('@fast-csv/format');
const reportService = require('./report.service');
const catchAsync = require('../../utils/catchAsync');
const { templateHtmlPdf } = require('./report.template');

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
  // const filter2 = { site: req.site.id };
  // const filter1 = { site: req.site.id, deleted: false };

  // // Add date range filtering
  // if (req.query.fromDate || req.query.toDate) {
  //   filter2.transactionDate = {};

  //   if (req.query.fromDate) {
  //     filter2.transactionDate.$gte = new Date(req.query.fromDate);
  //   }

  //   if (req.query.toDate) {
  //     filter2.transactionDate.$lte = new Date(req.query.toDate);
  //   }
  // }
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate']) };

  const reports = await reportService.getReportBalance(filter);

  res.status(httpStatus.OK).send(reports);
});

module.exports.getIncomeStatement = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate']) };
  const datas = await reportService.getIncomeStatement(filter);
  res.status(httpStatus.OK).send(datas);
});

const download = ({ title, res, filter, datas, $filename }) => {
  if (filter.type === 'csv') {
    res.setHeader('Content-Disposition', `attachment; filename="${$filename}.csv"`);
    res.setHeader('Content-Type', 'text/csv');
    const rows = [];

    datas.forEach((section) => {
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
    const dataValues = datas;
    const html = templateHtmlPdf({
      title,
      tbody: () =>
        dataValues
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
                        <td>${account.accountNumber ? `${account.name} (${account.accountNumber})` : account.name}</td>
                        <td class="total-cell">${total}</td>
                    </tr>
                `;
                  })
                  .join('')}`
          )
          .join(''),
    });

    const options = {
      format: 'A4',
      border: '10mm',
    };

    pdf.create(html, options).toBuffer((err, buffer) => {
      if (err) {
        return res.status(500).send('Error generating PDF');
      }
      res.header('Access-Control-Expose-Headers', 'Content-Disposition');
      res.setHeader('Content-Disposition', `attachment; filename="${$filename}.pdf"`);
      res.setHeader('Content-Type', 'application/pdf');
      res.send(buffer);
    });
  }
};

// module.exports.downloadIncomeStatement = catchAsync(async (req, res) => {
//   const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate', 'type']) };
//   const datas = await reportService.getIncomeStatement(filter);
//   const $filename = `income-statement-${moment().format('YYYY-MM-DD_HH-mm')}`;
//   if (filter.type === 'csv') {
//     res.setHeader('Content-Disposition', `attachment; filename="${$filename}.csv"`);
//     res.setHeader('Content-Type', 'text/csv');
//     const rows = [];

//     datas.forEach((section) => {
//       section.accounts.forEach((account) => {
//         const name = account.accountNumber ? `${account.accountNumber} - ${account.name}` : account.name;
//         rows.push({
//           Category: section.name,
//           Name: name,
//           Total: account.totalAmount,
//         });
//       });
//     });

//     const csvStream = format({ headers: true });

//     csvStream.pipe(res);

//     rows.forEach((row) => csvStream.write(row));
//     csvStream.end();
//   } else {
//     res.setHeader('Content-Disposition', `attachment; filename="${$filename}.pdf"`);
//     res.setHeader('Content-Type', 'application/pdf');
//     // -------- html-pdf ---------
//     const dataValues = datas;
//     const html = templateHtmlPdf({
//       title: 'Report Income Statement',
//       tbody: () =>
//         dataValues
//           .map(
//             (section) =>
//               `
//                 <tr class="category-header">
//                     <td colspan="2">${section.name}</td>
//                 </tr>
//                 ${section.accounts
//                   .map((account) => {
//                     const formattedTotal = new Intl.NumberFormat('id-ID', {
//                       style: 'currency',
//                       currency: 'IDR',
//                     }).format(Math.abs(account.totalAmount));
//                     const total = account.totalAmount < 0 ? `(${formattedTotal})` : formattedTotal;

//                     return `
//                     <tr ${account.isBold ? 'class="total-row"' : ''}>
//                         <td>${account.accountNumber ? `${account.name} (${account.accountNumber})` : account.name}</td>
//                         <td class="total-cell">${total}</td>
//                     </tr>
//                 `;
//                   })
//                   .join('')}`
//           )
//           .join(''),
//     });

//     const options = {
//       format: 'A4',
//       border: '10mm',
//     };

//     pdf.create(html, options).toBuffer((err, buffer) => {
//       if (err) {
//         return res.status(500).send('Error generating PDF');
//       }
//       res.header('Access-Control-Expose-Headers', 'Content-Disposition');
//       res.setHeader('Content-Disposition', `attachment; filename="${$filename}.pdf"`);
//       res.setHeader('Content-Type', 'application/pdf');
//       res.send(buffer);
//     });
//   }
// });

module.exports.downloadIncomeStatement = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate', 'type']) };

  return download({
    title: 'Report Income Statement',
    res,
    filter,
    datas: await reportService.getIncomeStatement(filter),
    $filename: `income-statement-${moment().format('YYYY-MM-DD_HH-mm')}`,
  });
});

module.exports.downloadBalanceSheet = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate', 'type']) };

  return download({
    title: 'Report Balance Sheet',
    res,
    filter,
    datas: (await reportService.getReportBalance(filter)).account,
    $filename: `balance-sheet-${moment().format('YYYY-MM-DD_HH-mm')}`,
  });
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
