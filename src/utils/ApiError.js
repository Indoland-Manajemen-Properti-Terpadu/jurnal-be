class ApiError extends Error {
  constructor(statusCode, message, isOperational = true, stack = '') {
    super(message);
    this.statusCode = statusCode;
    
    // Support passing `data` directly in place of `isOperational` for convenience
    if (isOperational !== undefined && typeof isOperational !== 'boolean') {
      this.data = isOperational;
      this.isOperational = true;
    } else {
      this.isOperational = isOperational;
    }

    if (stack) {
      this.stack = stack;
    } else {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}

module.exports = ApiError;
