const winston = require('winston');
const config = require('./config');
const TelegramTransport = require('../utils/winstonTelegramTransport');

const enumerateErrorFormat = winston.format((info) => {
  if (info instanceof Error) {
    Object.assign(info, { message: info.stack });
  }
  return info;
});

const telegramFilter = winston.format((info) => {
  if (info.level !== 'error') return false;
  if (info.isOperational === true) return false;
  if (info.statusCode && info.statusCode < 500) return false;
  return info;
});

const logger = winston.createLogger({
  level: config.env === 'development' ? 'debug' : 'info',
  format: winston.format.combine(
    enumerateErrorFormat(),
    config.env === 'development' ? winston.format.colorize() : winston.format.uncolorize(),
    winston.format.splat(),
    winston.format.printf(({ level, message }) => `${level}: ${message}`)
  ),
  transports: [
    new winston.transports.Console({
      stderrLevels: ['error'],
    }),
    new TelegramTransport({
      level: 'error',
      format: winston.format.combine(
        telegramFilter(),
        winston.format.uncolorize()
      )
    })
  ],
});

module.exports = logger;
