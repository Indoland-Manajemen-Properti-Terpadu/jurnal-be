const { notificationView } = require('../../../src/modules/notification/notification.view');

describe('notificationView', () => {
  test('exposes sender and individual recipient as from/to', () => {
    const notification = {
      toJSON: () => ({ id: 'notification-1', user: 'recipient-1' }),
      from: { _id: 'sender-1', name: 'Rizky' },
      user: 'recipient-1',
    };

    expect(notificationView(notification)).toMatchObject({
      from: { id: 'sender-1', name: 'Rizky' },
      to: 'recipient-1',
    });
  });

  test('keeps legacy notifications readable without a sender', () => {
    const notification = {
      toJSON: () => ({ id: 'notification-2', user: 'recipient-2' }),
      from: null,
      user: 'recipient-2',
    };

    expect(notificationView(notification)).toMatchObject({ from: null, to: 'recipient-2' });
  });
});
