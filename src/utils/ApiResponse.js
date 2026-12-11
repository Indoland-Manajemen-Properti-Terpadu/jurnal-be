const httpStatus = require('http-status');

class ApiResponse {
  /**
   * Create a standard API response
   * @param {number} code - HTTP status code
   * @param {string} message - Response message
   * @param {any} [data] - Response data (optional)
   */
  constructor(code, message, data) {
    this.code = code;
    this.message = message;
    if (data !== undefined) {
      this.data = data;
    }
  }

  /**
   * Helper method to send a formatted API response
   * @param {object} res - Express response object
   * @param {number} code - HTTP status code
   * @param {string} message - Response message
   * @param {any} [data] - Response payload
   */
  static success(res, code = httpStatus.OK, message = 'Success', data) {
    const response = new ApiResponse(code, message, data);
    return res.status(code).send(response);
  }
}

module.exports = ApiResponse;
