const csv = require('csv');
const { ld } = require('./lodash');

module.exports = {
  csvParse: (data) => {
    return new Promise((resolve, reject) => {
      const csvData = [];
      csv
        .parse(data, {
          columns: true,
          trim: true,
        })
        .on('error', (error) => reject(error))
        .on('data', (row) => {
          csvData.push(row);
        })
        .on('end', () => {
          resolve(csvData);
        });
    });
  },
};
