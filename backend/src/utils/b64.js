const b64e = (msg) => {
  return Buffer.from(msg).toString('base64');
};

const b64d = (msg) => {
  return Buffer.from(msg, 'base64').toString('ascii');
};

module.exports = {
  b64e,
  b64d,
};
