const text = { type: 'string', maxLength: 10000 };
const uuid = { type: 'string', format: 'uuid' };
const ms = { type: 'integer', minimum: 0, maximum: 86400000 };
const duration = { ...ms, minimum: 1 };
const array = (items: object, maxItems = 1000) => ({ type: 'array', items, maxItems });
const object = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
export const directorDocumentSchema = object({
  schemaVersion: { const: 1 },
  revisionId: uuid,
  source: object({
    organizationId: uuid,
    projectId: uuid,
    workId: uuid,
    branchId: uuid,
    revisionId: uuid,
    hash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
  }),
  title: text,
  episode: text,
  targetMs: ms,
  transitionProfile: { enum: ['cuts', 'overlap'] },
  productionNotes: text,
  scenes: array(
    object({
      id: uuid,
      number: text,
      title: text,
      summary: text,
      beat: text,
      function: text,
      characters: array(text),
      timeOfDay: text,
      environment: text,
      arcs: array(text),
      gags: array(object({ id: uuid, text, character: text, beat: text })),
      skipReason: text,
      shots: array(
        object({
          id: uuid,
          sceneId: uuid,
          number: text,
          sourceNodeIds: array(uuid),
          location: text,
          camera: object({
            size: text,
            position: text,
            composition: text,
            angle: text,
            movement: text,
            lens: text,
            montage: text,
          }),
          action: text,
          startMs: ms,
          durationMs: duration,
          overlapMs: ms,
          sound: array(
            object({
              id: uuid,
              kind: { enum: ['speech', 'music', 'fx'] },
              track: text,
              text,
              notes: text,
              assetVersionId: { anyOf: [uuid, { type: 'null' }] },
              startMs: ms,
              durationMs: duration,
            }),
          ),
          characters: array(text),
          beat: text,
          comments: text,
        }),
      ),
    }),
  ),
});
