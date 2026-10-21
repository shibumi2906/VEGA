export interface SceneProposal {
  schemaVersion: 1;
  sceneId: string;
  heading: string;
  text: string;
  assumptions: string[];
}
export function validateScene(
  json: string,
  expected: { sceneId?: string; heading?: string; targetWords?: number },
): SceneProposal {
  if (typeof json !== 'string' || json.length > 200000) throw new Error('AI_OUTPUT_SIZE');
  const v = JSON.parse(json) as SceneProposal;
  if (
    !v ||
    Array.isArray(v) ||
    Object.keys(v).sort().join(',') !== 'assumptions,heading,sceneId,schemaVersion,text' ||
    v.schemaVersion !== 1 ||
    typeof v.sceneId !== 'string' ||
    !v.sceneId ||
    v.sceneId.length > 100 ||
    typeof v.heading !== 'string' ||
    !v.heading.trim() ||
    v.heading.length > 200 ||
    typeof v.text !== 'string' ||
    !v.text.trim() ||
    v.text.length > 100000 ||
    !Array.isArray(v.assumptions) ||
    v.assumptions.length > 100 ||
    v.assumptions.some((x) => typeof x !== 'string' || x.length > 1000)
  )
    throw new Error('AI_OUTPUT_SCHEMA');
  if (
    (expected.sceneId && v.sceneId !== expected.sceneId) ||
    (expected.heading && v.heading !== expected.heading) ||
    Array.from(v.text).some((c) => c.charCodeAt(0) < 32 && ![9, 10, 13].includes(c.charCodeAt(0)))
  )
    throw new Error('AI_OUTPUT_SEMANTIC');
  if (expected.targetWords) {
    const words = v.text.trim().split(/\s+/).length;
    if (words < expected.targetWords * 0.5 || words > expected.targetWords * 2)
      throw new Error('AI_OUTPUT_LENGTH');
  }
  return v;
}
