const { z } = require('zod');
const { ValidationError } = require('../utils/errors');

const validate = (schema) => (req, res, next) => {
  try {
    if (schema.body) {
      req.body = schema.body.parse(req.body);
    }
    if (schema.query) {
      req.query = schema.query.parse(req.query);
    }
    if (schema.params) {
      req.params = schema.params.parse(req.params);
    }
    // Direct body schema fallback
    if (!schema.body && !schema.query && !schema.params && schema instanceof z.ZodType) {
      req.body = schema.parse(req.body);
    }
    next();
  } catch (err) {
    if (err.name === 'ZodError' || err instanceof z.ZodError) {
      const messages = (err.errors || []).map(e => e.message);
      const firstMessage = messages[0] || 'Validation failed';
      return res.status(400).json({
        error: firstMessage,
        details: (err.errors || []).map(e => ({ path: e.path ? e.path.join('.') : '', message: e.message }))
      });
    }
    next(err);
  }
};

module.exports = { validate };
