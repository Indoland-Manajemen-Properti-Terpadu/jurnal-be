const https = require('https');

/**
 * Service class for sending messages to Telegram
 */
class TelegramService {
  /**
   * Send a text message to a specific Telegram Chat
   * @param {string} text - Message text
   * @param {string} [chatId] - Telegram Chat ID (defaults to TELEGRAM_GROUP_CHAT_ID env)
   * @param {string} [token] - Telegram Bot Token (defaults to TELEGRAM_BOT_TOKEN env)
   * @param {string} [parseMode='Markdown'] - Parse mode (Markdown, HTML, etc)
   * @returns {Promise<void>}
   */
  static sendMessage(
    text,
    chatId = process.env.TELEGRAM_GROUP_CHAT_ID,
    token = process.env.TELEGRAM_BOT_TOKEN,
    parseMode = 'Markdown'
  ) {
    return new Promise((resolve, reject) => {
      if (!token || !chatId) {
        return reject(new Error('Telegram token or chat ID is missing.'));
      }

      const payload = JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: parseMode,
      });

      const options = {
        hostname: 'api.telegram.org',
        port: 443,
        path: `/bot${token}/sendMessage`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      };

      const req = https.request(options, (res) => {
        let responseData = '';

        res.on('data', (chunk) => {
          responseData += chunk;
        });

        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(JSON.parse(responseData));
          } else {
            reject(new Error(`Failed to send Telegram message: ${res.statusCode} ${responseData}`));
          }
        });
      });

      req.on('error', (error) => {
        reject(error);
      });

      req.write(payload);
      req.end();
    });
  }
}

module.exports = TelegramService;
