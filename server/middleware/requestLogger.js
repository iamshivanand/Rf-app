const crypto = require('crypto');

const requestLogger = (req, res, next) => {
  const reqId = req.headers['x-request-id'] || crypto.randomUUID();
  req.id = reqId;
  res.setHeader('X-Request-Id', reqId);

  const start = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - start;
    if (process.env.NODE_ENV !== 'test') {
      const userTag = req.user ? ` [User: ${req.user.email} (${req.user.role})]` : '';
      console.log(`[${new Date().toISOString()}] [ReqId: ${reqId}] ${req.method} ${req.originalUrl || req.url} ${res.statusCode} (${duration}ms)${userTag}`);
    }
  });

  next();
};

module.exports = requestLogger;
