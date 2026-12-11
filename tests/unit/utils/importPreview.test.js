const jwt = require('jsonwebtoken');
const {
  fingerprint,
  signPreview,
  verifyPreview,
  invalidateDependentAccounts,
} = require('../../../src/modules/dataImport/import.preview');

const secret = 'test-preview-secret';
const context = { kind: 'ACCOUNT', site: 'a', actor: 'user', fingerprint: fingerprint(Buffer.from('file')) };

test('stable data digests survive object key order but detect edited amounts and files', () => {
  expect(fingerprint({ a: 1, b: { x: 2 } })).toBe(fingerprint({ b: { x: 2 }, a: 1 }));
  expect(fingerprint({ a: 1.125 })).not.toBe(fingerprint({ a: 1.12 }));
  expect(fingerprint(Buffer.from('a'))).not.toBe(fingerprint(Buffer.from('b')));
});

test('approvals expire and cannot be used for another kind, site, actor or dataset', () => {
  const token = signPreview(context, secret);
  expect(verifyPreview(token, context, secret)).toMatchObject(context);
  expect(() => verifyPreview(token, { ...context, kind: 'JOURNAL' }, secret)).toThrow('Pratinjau tidak valid');
  expect(() => verifyPreview(token, { ...context, site: 'b' }, secret)).toThrow('Pratinjau tidak valid');
  expect(() => verifyPreview(token, { ...context, actor: 'other' }, secret)).toThrow('Pratinjau tidak valid');
  const expired = jwt.sign({ ...context, exp: 1 }, secret);
  expect(() => verifyPreview(expired, context, secret)).toThrow('kedaluwarsa');
});

test('invalid parent rows propagate through an arbitrarily ordered hierarchy', () => {
  const correct = [
    { accountNumber: 'c', headAccountNumber: 'b', rowNumber: 2 },
    { accountNumber: 'b', headAccountNumber: 'a', rowNumber: 3 },
  ];
  const wrong = [{ item: { accountNumber: 'a' }, errorItem: ['name'] }];
  const messages = [];
  invalidateDependentAccounts(correct, wrong, messages);
  expect(correct).toEqual([]);
  expect(wrong).toHaveLength(3);
  expect(messages).toHaveLength(2);
});
