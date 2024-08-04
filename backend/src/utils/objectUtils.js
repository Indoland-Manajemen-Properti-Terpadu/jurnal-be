const _ = require('lodash');

const mergeKeyObject = (key, ...obj) => {
  const keyByObject = obj.map((dt) => {
    return _.keyBy(dt, key);
  });
  return _.values(_.merge(...keyByObject));
};

module.exports = {
  mergeKeyObject,
};
