const uuid = { type: 'string', format: 'uuid' };
export const generationBatchSchema = {
  type: 'object',
  required: ['key', 'planId', 'quoteId', 'formats'],
  additionalProperties: false,
  properties: {
    key: { type: 'string', minLength: 1, maxLength: 100 },
    planId: uuid,
    quoteId: uuid,
    formats: {
      type: 'array',
      minItems: 1,
      maxItems: 10,
      uniqueItems: true,
      items: { type: 'string', maxLength: 100 },
    },
  },
};
