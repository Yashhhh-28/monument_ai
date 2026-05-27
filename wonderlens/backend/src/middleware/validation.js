/**
 * Request validation middleware using Joi schemas
 */
const validate = (schema, target = 'body') => {
  return (req, res, next) => {
    const data = target === 'query' ? req.query
      : target === 'params' ? req.params
      : req.body;

    const { error, value } = schema.validate(data, {
      abortEarly: false,
      stripUnknown: true,
    });

    if (error) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: error.details.map(d => ({
          field: d.path.join('.'),
          message: d.message,
        })),
      });
    }

    // Replace with validated/sanitized values
    if (target === 'query') req.query = value;
    else if (target === 'params') req.params = value;
    else req.body = value;

    next();
  };
};

module.exports = { validate };
