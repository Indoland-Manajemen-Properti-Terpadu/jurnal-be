const crypto = require('crypto');

const keyOf = (secret) => crypto.createHash('sha256').update(`purchase-signature-proof:v1:${secret}`).digest();

/** Encrypt and authenticate one recorded signature for its public verification link. */
const createProof = (signature, secret) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(signature), 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${encrypted.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}`;
};

/** Return only the signed fields. Invalid, altered, or oversized links are rejected. */
const readProof = (token, secret) => {
  if (
    typeof token !== 'string' ||
    token.length > 2048 ||
    !/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
  ) {
    return null;
  }
  try {
    const [, ivPart, encryptedPart, tagPart] = token.split('.');
    const iv = Buffer.from(ivPart, 'base64url');
    const encrypted = Buffer.from(encryptedPart, 'base64url');
    const tag = Buffer.from(tagPart, 'base64url');
    if (
      iv.length !== 12 ||
      tag.length !== 16 ||
      iv.toString('base64url') !== ivPart ||
      encrypted.toString('base64url') !== encryptedPart ||
      tag.toString('base64url') !== tagPart
    )
      return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyOf(secret), iv);
    decipher.setAuthTag(tag);
    const result = JSON.parse(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8'));
    if (!result || !result.number || !result.action || !result.name || !result.at) return null;
    return result;
  } catch (error) {
    return null;
  }
};

module.exports = { createProof, readProof };
