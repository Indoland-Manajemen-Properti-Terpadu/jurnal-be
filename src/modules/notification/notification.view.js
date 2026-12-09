const idOf = (value) => String((value && (value._id || value.id)) || value);

const notificationView = (notification) => {
  if (!notification) return null;
  const result = notification.toJSON();
  const sender = notification.from;
  let from = null;
  if (sender) {
    const senderId = idOf(sender);
    from = { id: senderId, name: typeof sender === 'object' ? sender.name || null : null };
  }

  return {
    ...result,
    from,
    to: idOf(notification.user),
  };
};

module.exports = { notificationView };
