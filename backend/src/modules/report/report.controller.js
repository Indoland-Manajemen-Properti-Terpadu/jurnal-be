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
      tbody: dataValues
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

module.exports.downloadIncomeStatement = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate', 'type']) };
  let filename = '';

  if (moment(filter.fromDate).format('DD-MM-YYYY') === moment(filter.toDate).format('DD-MM-YYYY')) {
    filename = `income_statement_${moment(filter.fromDate).format('DD-MM-YYYY')}`;
  } else {
    filename = `income_statement_${moment(filter.fromDate).format('DD-MM-YYYY')}_${moment(filter.toDate).format(
      'DD-MM-YYYY'
    )}`;
  }

  return download({
    title: 'Report Income Statement',
    res,
    filter,
    datas: await reportService.getIncomeStatement(filter),
    $filename: filename,
  });
});

module.exports.downloadBalanceSheet = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate', 'type']) };
  let filename = '';

  if (moment(filter.fromDate).format('DD-MM-YYYY') === moment(filter.toDate).format('DD-MM-YYYY')) {
    filename = `balance_sheet_${moment(filter.fromDate).format('DD-MM-YYYY')}`;
  } else {
    filename = `balance_sheet_${moment(filter.fromDate).format('DD-MM-YYYY')}_${moment(filter.toDate).format('DD-MM-YYYY')}`;
  }

  return download({
    title: 'Report Balance Sheet',
    res,
    filter,
    datas: (await reportService.getReportBalance(filter)).account,
    $filename: filename,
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

module.exports.downloadTrialBalanceReport = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate', 'type']) };
  const filter1 = { site: req.site.id };
  const filter2 = { site: req.site.id };

  const $filename = `trial_balance-${moment(filter.fromDate).format('DD-MM-YYYY')}_${moment(filter.toDate).format(
    'DD-MM-YYYY'
  )}`;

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

  res.setHeader('Content-Disposition', `attachment; filename="${$filename}.pdf"`);
  res.setHeader('Content-Type', 'application/pdf');
  // -------- html-pdf ---------

  const formmater = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
  });
  const html = templateHtmlPdf({
    title: 'Report Trial Balance',
    thead: `
      <tr>
        <th rowspan="2">Account</th>
        <th colspan="2" style="width: 30%">Begining Balance</th>
        <th colspan="2" style="width: 30%">Changes</th>
        <th colspan="2" style="width: 30%">Ending Balance</th>
      </tr>
      <tr>
        <th>Debit</th>
        <th>Credit</th>
        <th>Debit</th>
        <th>Credit</th>
        <th>Debit</th>
        <th>Credit</th>
      </tr>
    `,
    tbody: [
      ...reports.data.map(
        (section) =>
          `
                <tr class="category-header">
                    <td colspan="7">${section.category}</td>
                </tr>
                ${section.account
                  .map((account) => {
                    const begining = [account.beginningBalance.debit || 0, account.beginningBalance.credit || 0];
                    const changes = [account.changes.debit || 0, account.changes.credit || 0];
                    const ending = [account.endingBalance.debit || 0, account.endingBalance.credit || 0];

                    return `
                    <tr ${account.isBold ? 'class="total-row"' : ''}>
                        <td>${account.accountNumber ? `${account.name} (${account.accountNumber})` : account.name}</td>
                        <td class="total-cell">${
                          begining[0] < 0 ? `(${formmater.format(Math.abs(begining[0]))})` : formmater.format(begining[0])
                        }</td>
                        <td class="total-cell">${
                          begining[1] < 0 ? `(${formmater.format(Math.abs(begining[1]))})` : formmater.format(begining[1])
                        }</td>
                        <td class="total-cell">${
                          changes[0] < 0 ? `(${formmater.format(Math.abs(changes[0]))})` : formmater.format(changes[0])
                        }</td>
                        <td class="total-cell">${
                          changes[1] < 0 ? `(${formmater.format(Math.abs(changes[1]))})` : formmater.format(changes[1])
                        }</td>
                        <td class="total-cell">${
                          ending[0] < 0 ? `(${formmater.format(Math.abs(ending[0]))})` : formmater.format(ending[0])
                        }</td>
                        <td class="total-cell">${
                          ending[1] < 0 ? `(${formmater.format(Math.abs(ending[1]))})` : formmater.format(ending[1])
                        }</td>
                    </tr>
                `;
                  })
                  .join('')}`
      ),

      `
      <tr class="total-row">
        <td>Total</td>
        <td class="total-cell">${
          (reports.total.totalDebitBeginningBalance || 0) < 0
            ? `(${formmater.format(Math.abs(reports.total.totalDebitBeginningBalance || 0))})`
            : formmater.format(reports.total.totalDebitBeginningBalance || 0)
        }</td>
        <td class="total-cell">${
          (reports.total.totalCreditBeginningBalance || 0) < 0
            ? `(${formmater.format(Math.abs(reports.total.totalCreditBeginningBalance || 0))})`
            : formmater.format(reports.total.totalCreditBeginningBalance || 0)
        }</td>
        <td class="total-cell">${
          (reports.total.totalDebitChanges || 0) < 0
            ? `(${formmater.format(Math.abs(reports.total.totalDebitChanges || 0))})`
            : formmater.format(reports.total.totalDebitChanges || 0)
        }</td>
        <td class="total-cell">${
          (reports.total.totalCreditChanges || 0) < 0
            ? `(${formmater.format(Math.abs(reports.total.totalCreditChanges || 0))})`
            : formmater.format(reports.total.totalCreditChanges || 0)
        }</td>
        <td class="total-cell">${
          (reports.total.totalDebitEndingBalance || 0) < 0
            ? `(${formmater.format(Math.abs(reports.total.totalDebitEndingBalance || 0))})`
            : formmater.format(reports.total.totalDebitEndingBalance || 0)
        }</td>
        <td class="total-cell">${
          (reports.total.totalCreditEndingBalance || 0) < 0
            ? `(${formmater.format(Math.abs(reports.total.totalCreditEndingBalance || 0))})`
            : formmater.format(reports.total.totalCreditEndingBalance || 0)
        }</td>
      </tr>
    `,
    ].join(''),
  });

  const options = {
    format: 'A4',
    border: '10mm',
    orientation: 'landscape',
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
});

module.exports.getEquityChangesReport = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate']) };

  const result = await reportService.getEquityChangesReport(filter);

  res.status(httpStatus.OK).send(result);
});

module.exports.getGeneralLedgerReport = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate']) };

  const result = await reportService.getGeneralLedgerReport(filter);

  res.status(httpStatus.OK).send(result);
});
