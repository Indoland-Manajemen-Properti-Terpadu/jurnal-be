const xlsx = require('xlsx');
const fs = require('fs');
const { ReconciliationDetail } = require('../models');
const AccountModule = require('../modules/account');

const { Account } = AccountModule.model;

function excelDateToJSDate(serial) {
  const utc_days = Math.floor(serial - 25569);
  const date_info = new Date(utc_days * 86400 * 1000);
  const fractional_day = serial - Math.floor(serial) + 0.0000001;
  let total_seconds = Math.floor(86400 * fractional_day);

  const seconds = total_seconds % 60;
  total_seconds -= seconds;

  const hours = Math.floor(total_seconds / (60 * 60));
  const minutes = Math.floor(total_seconds / 60) % 60;

  return new Date(date_info.getFullYear(), date_info.getMonth(), date_info.getDate(), hours, minutes, seconds);
}

// Function to format JS Date object to dd-mm-yyyy
function formatDate(date) {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
}

const importReconciliation = async (req) => {
  const filePath = req.file.path;

  // Load the Excel file
  const workbook = xlsx.readFile(filePath);

  // Get the first sheet name
  const sheetName = workbook.SheetNames[0];

  // Get the first sheet
  const sheet = workbook.Sheets[sheetName];

  // Convert the sheet to JSON
  const data = xlsx.utils.sheet_to_json(sheet);

  let reconciliationIds;

  const formattedData = data.map((row) => {
    const date = excelDateToJSDate(row.TransactionDate);

    let newData = {
      transactionDate: formatDate(date),
      credit: row.Received,
      debit: row.Spent,
      desc: row.Desc,
    };

    return newData;
  });

  const createRecon = await ReconciliationDetail.create(formattedData);
  reconciliationIds = createRecon.map((np) => np.id);

  await Account.findByIdAndUpdate({ _id: req.body.account }, { reconciliationDetail: reconciliationIds });

  fs.unlinkSync(filePath);

  return formattedData;
};

module.exports = {
  importReconciliation,
};
