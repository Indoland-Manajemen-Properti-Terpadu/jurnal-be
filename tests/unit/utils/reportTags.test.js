const { normalize, query } = require('../../../src/utils/reportTags');

describe('report tag selection', () => {
  const first = '507f1f77bcf86cd799439011';
  const second = '507f1f77bcf86cd799439012';

  test('deduplicates selected tags so one journal can only contribute once', () => {
    expect(normalize([first, first, second])).toEqual({ ids: [first, second], untagged: false });
  });

  test('supports an untagged selection together with named tags', () => {
    expect(normalize(first, 'true')).toEqual({ ids: [first], untagged: true });
  });

  test('rejects malformed tag ids at the request boundary', () => {
    expect(query.tagIds.validate('invalid').error).toBeDefined();
    expect(query.tagIds.validate(first).error).toBeUndefined();
  });
});
