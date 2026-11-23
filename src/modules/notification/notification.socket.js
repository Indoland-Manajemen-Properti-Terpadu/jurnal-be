const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const config = require('../../config/config');
const logger = require('../../config/logger');
const { tokenTypes } = require('../../config/tokens');
const { User } = require('../../models');

const EVENTS = {
  NEW: 'notification:new',
  UNREAD_COUNT: 'notification:unread-count',
};

let io = null;

const userRoom = (userId) => `user:${userId}`;

const authenticate = async (socket, next) => {
  try {
    const { token } = socket.handshake.auth || {};
    const payload = jwt.verify(token, config.jwt.secret);
    if (payload.type !== tokenTypes.ACCESS) throw new Error('Invalid token type');
    const user = await User.findById(payload.sub).select('isActive');
    if (!user || user.isActive === false) throw new Error('Inactive user');
    // eslint-disable-next-line no-param-reassign
    socket.data.userId = String(user.id);
    return next();
  } catch (error) {
    return next(new Error('Please authenticate'));
  }
};

/**
 * Attach Socket.IO to the HTTP server. Each authenticated user joins a private room.
 * @param {import('http').Server} server
 */
const initSocket = (server) => {
  io = new Server(server, { cors: { origin: '*' } });
  io.use(authenticate);
  io.on('connection', (socket) => {
    socket.join(userRoom(socket.data.userId));
  });
  logger.info('Socket.IO ready');
  return io;
};

const closeSocket = () => {
  if (io) io.close();
  io = null;
};

/**
 * Push an event to every connected device of a user. No-op when the socket server is not running.
 * @param {string} userId
 * @param {string} event
 * @param {Object} payload
 */
const emitToUser = (userId, event, payload) => {
  if (io) io.to(userRoom(userId)).emit(event, payload);
};

module.exports = { EVENTS, initSocket, closeSocket, emitToUser };
