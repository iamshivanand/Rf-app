const { AppError } = require('../utils/errors');

const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';

  // Handle Mongoose Duplicate Key Error
  if (err.code === 11000) {
    statusCode = 400;
    const field = Object.keys(err.keyValue || {})[0];
    if (field === 'email') {
      message = 'Email already registered';
    } else if (field === 'serial_no') {
      message = 'Serial number already exists';
    } else {
      message = `${field || 'Field'} already exists`;
    }
  }

  // Handle Zod Validation Error
  if (err.name === 'ZodError') {
    statusCode = 400;
    const messages = (err.errors || []).map(e => e.message);
    message = messages[0] || 'Validation failed';
  }

  // Handle Mongoose CastError (invalid ObjectId)
  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path}: ${err.value}`;
  }

  // Handle JWT errors
  if (err.name === 'JsonWebTokenError') {
    statusCode = 401;
    message = 'Invalid token';
  } else if (err.name === 'TokenExpiredError') {
    statusCode = 401;
    message = 'Token has expired';
  }

  if (statusCode === 500 && process.env.NODE_ENV !== 'test') {
    console.error(`[Error] [ReqId: ${req.id || 'N/A'}] Unhandled Exception:`, err);
  }

  res.status(statusCode).json({
    error: message,
    ...(err.details && { details: err.details }),
    ...(process.env.NODE_ENV === 'development' && statusCode === 500 && { stack: err.stack }),
  });
};

module.exports = errorHandler;
