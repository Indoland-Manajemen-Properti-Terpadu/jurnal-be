const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const ApiError = require('../../utils/ApiError');

const canonical = (value) => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object' && !Buffer.isBuffer(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])])
    );
  }
  return value;
};
const fingerprint = (value) =>
  crypto
    .createHash('sha256')
    .update(Buffer.isBuffer(value) ? value : JSON.stringify(canonical(value)))
    .digest('hex');

/** Sign the exact preview, scoped to its site and requesting user, for 30 minutes. */
const signPreview = (context, secret) => jwt.sign(context, secret, { algorithm: 'HS256', expiresIn: '30m' });

/** Verify that a commit still refers to the same file/data, user and site. */
const verifyPreview = (token, expected, secret) => {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (!Object.entries(expected).every(([key, value]) => payload[key] === value)) throw new Error('Preview changed');
    return payload;
  } catch (error) {
    throw new ApiError(400, 'Pratinjau tidak valid atau sudah kedaluwarsa. Jalankan pratinjau file kembali.');
  }
};

/** An invalid parent makes all descendant rows invalid too. */
const invalidateDependentAccounts = (correctData, wrongData, wrongMessages) => {
  const invalid = new Set(wrongData.map(({ item }) => item.accountNumber));
  let changed = true;
  while (changed) {
    const dependents = correctData.filter((item) => item.headAccountNumber && invalid.has(item.headAccountNumber));
    changed = dependents.length > 0;
    dependents.forEach((item) => {
      correctData.splice(correctData.indexOf(item), 1);
      wrongData.push({ item, errorItem: ['headAccountNumber'] });
      wrongMessages.push([`Baris ${item.rowNumber}, akun induk ${item.headAccountNumber} memiliki kesalahan pada file.`]);
      invalid.add(item.accountNumber);
    });
  }
};

module.exports = { fingerprint, signPreview, verifyPreview, invalidateDependentAccounts };
