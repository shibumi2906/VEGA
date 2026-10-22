const uuid = { type: 'string', format: 'uuid' },
  text = { type: 'string', minLength: 1, maxLength: 10000 };
const object = (properties: Record<string, object>, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
export const versionRefSchema = {
  anyOf: [
    object({
      kind: { const: 'revision' },
      projectId: uuid,
      workId: uuid,
      branchId: uuid,
      revisionId: uuid,
      nodeId: uuid,
    }),
    object({
      kind: { const: 'director' },
      projectId: uuid,
      workId: uuid,
      branchId: uuid,
      revisionId: uuid,
      fragmentId: uuid,
    }),
    object({ kind: { const: 'canon' }, projectId: uuid, versionId: uuid }),
    object({ kind: { const: 'ai_job' }, projectId: uuid, jobId: uuid }),
  ],
};
const strings = { type: 'array', maxItems: 1000, items: text };
export const formatProfileSchema = object({
  schemaVersion: { const: 1 },
  format: {
    enum: [
      'film',
      'series',
      'vertical',
      'shorts',
      'book',
      'comic',
      'manhwa',
      'coloring',
      'education',
      'storyboard',
      'animatic',
      'animation',
      'video',
      'game',
    ],
  },
  audience: { ...text, maxLength: 1000 },
  locale: { ...text, maxLength: 100 },
  constraints: strings,
  style: { type: 'string', maxLength: 10000 },
});
export const creativeMandateSchema = object({
  schemaVersion: { const: 1 },
  sources: { type: 'array', minItems: 1, maxItems: 100, items: versionRefSchema },
  required: strings,
  forbidden: strings,
  allowedChanges: strings,
  strict: { type: 'boolean' },
  checkpoints: strings,
  knownFacts: strings,
});
