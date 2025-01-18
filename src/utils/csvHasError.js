const _ = require('lodash');

module.exports.csvHasError = (result) => {
  const errors = _.chain(result).map('errors').flatten().uniq().value();
  return errors.length > 0;
};
