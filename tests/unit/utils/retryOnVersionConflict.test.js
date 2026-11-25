const retryOnVersionConflict = require('../../../src/utils/retryOnVersionConflict');

const versionError = () => Object.assign(new Error('No matching document found'), { name: 'VersionError' });

describe('retryOnVersionConflict', () => {
  test('returns the result when nothing conflicts', async () => {
    const task = jest.fn().mockResolvedValue('ok');
    await expect(retryOnVersionConflict(task)).resolves.toBe('ok');
    expect(task).toHaveBeenCalledTimes(1);
  });

  test('runs the task again after a version conflict, with the attempt number', async () => {
    const task = jest
      .fn()
      .mockRejectedValueOnce(versionError())
      .mockRejectedValueOnce(versionError())
      .mockResolvedValue('ok');
    await expect(retryOnVersionConflict(task)).resolves.toBe('ok');
    expect(task.mock.calls.map((c) => c[0])).toEqual([1, 2, 3]);
  });

  test('gives up after the attempts and throws the conflict', async () => {
    const task = jest.fn().mockRejectedValue(versionError());
    await expect(retryOnVersionConflict(task, 3)).rejects.toMatchObject({ name: 'VersionError' });
    expect(task).toHaveBeenCalledTimes(3);
  });

  test('another error is thrown at once', async () => {
    const task = jest.fn().mockRejectedValue(new Error('boom'));
    await expect(retryOnVersionConflict(task)).rejects.toThrow('boom');
    expect(task).toHaveBeenCalledTimes(1);
  });
});
