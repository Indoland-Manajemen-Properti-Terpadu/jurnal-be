/* eslint-disable import/no-extraneous-dependencies */
const _ = require('lodash');

const idMap = (e) => e.id;
const accountMap = (e) => e.account;

const fieldMap =
  (...field) =>
  (e) => {
    if (field.length > 1) return _.pick(e, field);
    return e[field[0]];
  };

const everyIsTrue = (data) => data === true;

module.exports = { idMap, accountMap, fieldMap, everyIsTrue };
