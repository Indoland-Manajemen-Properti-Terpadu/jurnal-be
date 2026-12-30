const v8 = require('v8');
const { pack, unpack, serializeError, deserializeError, OBJECT_ID_KEY } = require('../../../src/workers/transfer');
const ApiError = require('../../../src/utils/ApiError');

// the serializer postMessage uses between threads (structured clone)
const clone = (value) => v8.deserialize(v8.serialize(value));

// Stand-in for a BSON ObjectId: what structured clone drops is the class, not the hex string.
class FakeObjectId {
  constructor(hex) {
    this.hex = hex;
    this._bsontype = 'ObjectId';
  }

  toHexString() {
    return this.hex;
  }
}
const oid = (hex) => new FakeObjectId(hex);
const revive = (hex) => oid(hex);
const roundTrip = (value) => unpack(clone(pack(value)), revive);

describe('report worker transfer', () => {
  test('ObjectIds survive the thread boundary at any depth, in arrays, maps and sets', () => {
    const value = {
      _id: oid('a'.repeat(24)),
      rows: [{ party: { id: oid('b'.repeat(24)), name: 'PT A' } }],
      byId: new Map([['x', { account: oid('c'.repeat(24)) }]]),
      ids: new Set([oid('d'.repeat(24))]),
    };
    const out = roundTrip(value);
    expect(out._id).toBeInstanceOf(FakeObjectId);
    expect(out._id.toHexString()).toBe('a'.repeat(24));
    expect(out.rows[0].party.id.toHexString()).toBe('b'.repeat(24));
    expect(out.rows[0].party.name).toBe('PT A');
    expect(out.byId.get('x').account.toHexString()).toBe('c'.repeat(24));
    expect([...out.ids][0].toHexString()).toBe('d'.repeat(24));
  });

  test('without pack, structured clone loses the ObjectId (why pack exists)', () => {
    const cloned = clone({ id: oid('e'.repeat(24)) });
    expect(cloned.id).not.toBeInstanceOf(FakeObjectId);
  });

  test('dates, numbers, null and undefined stay as they are', () => {
    const when = new Date('2026-12-30T00:00:00Z');
    const out = roundTrip({ when, amount: 1.2345, none: null, missing: undefined, text: 'x' });
    expect(Object.prototype.toString.call(out.when)).toBe('[object Date]');
    expect(out.when.getTime()).toBe(when.getTime());
    expect(out).toMatchObject({ amount: 1.2345, none: null, text: 'x' });
    expect('missing' in out).toBe(true);
  });

  test('shared references stay shared and cycles do not loop', () => {
    const party = { id: oid('f'.repeat(24)) };
    const value = { a: party, b: party };
    value.self = value;
    const out = roundTrip(value);
    expect(out.a).toBe(out.b);
    expect(out.self).toBe(out);
  });

  test('a plain object that only looks like a marker by having more keys is left alone', () => {
    const value = { [OBJECT_ID_KEY]: 'x', other: 1 };
    expect(roundTrip(value)).toEqual(value);
  });

  test('an ApiError comes back with its status code, data and stack', () => {
    const original = new ApiError(400, 'Data laporan melebihi batas aman', { limit: 10 });
    const error = deserializeError(clone(serializeError(original)), ApiError);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe('Data laporan melebihi batas aman');
    expect(error.data).toEqual({ limit: 10 });
    expect(error.isOperational).toBe(true);
    expect(error.stack).toBe(original.stack);
  });

  test('a non-operational ApiError stays non-operational', () => {
    const error = deserializeError(serializeError(new ApiError(500, 'boom', false)), ApiError);
    expect(error.isOperational).toBe(false);
  });

  test('an unexpected error comes back as a plain Error with its name, code and stack', () => {
    const original = new TypeError('bad input');
    original.code = 'E_BAD';
    const error = deserializeError(clone(serializeError(original)), ApiError);
    expect(error).not.toBeInstanceOf(ApiError);
    expect(error.name).toBe('TypeError');
    expect(error.message).toBe('bad input');
    expect(error.code).toBe('E_BAD');
    expect(error.stack).toBe(original.stack);
  });
});
