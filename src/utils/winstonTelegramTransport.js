const Transport = require('winston-transport');
const config = require('../config/config');
const TelegramService = require('../services/telegram.service');

class TelegramTransport extends Transport {
  constructor(opts) {
    super(opts);
    this.token = opts.token || process.env.TELEGRAM_BOT_TOKEN;
    this.chatId = opts.chatId || process.env.TELEGRAM_GROUP_CHAT_ID;
  }

  log(info, callback) {
    setImmediate(() => {
      this.emit('logged', info);
    });

    // Skip sending if credentials are not configured
    if (!this.token || !this.chatId) {
      if (callback) return callback();
      return;
    }

    let text = `🚨 *SYSTEM ERROR ALARM* 🚨\n\n`;
    text += `*Env:* \`${config.env}\`\n`;
    text += `*Level:* \`${info.level}\`\n`;
    
    // Only capture stack if present, else fallback to message
    if (info.stack) {
      text += `*Message:* \`${info.stack.split('\n')[0]}\`\n`;
      text += `\n*Stack Trace:* \n\`\`\`\n${info.stack.substring(0, 500)}\n\`\`\``; 
    } else {
      text += `*Message:* ${info.message}\n`;
    }

    // Call the reusable telegram service
    TelegramService.sendMessage(text, this.chatId, this.token)
      .catch((error) => {
        console.error('Failed to send error to Telegram:', error.message);
      });

    if (callback) {
      callback();
    }
  }
}

module.exports = TelegramTransport;
