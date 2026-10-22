export interface MediaStyleProfile {
  schemaVersion: 1;
  kind: 'animation' | 'anime' | 'k-pop';
  title: string;
  motion: { intensity: number; easing: 'linear' | 'ease-in-out'; notes: string };
  palette: string[];
  editing: { cutFrames: number; transition: 'cut' | 'dissolve' };
  sound: { tempoBpm: number; loudnessLufs: number };
  musicalStructure: string[];
  choreography: string[];
  fashion: string[];
  constraints: string[];
  references: { assetVersionId: string; licenseVersionId: string; purpose: string }[];
}
export function mediaStyleTemplate(kind: MediaStyleProfile['kind']): MediaStyleProfile {
  return {
    schemaVersion: 1,
    kind,
    title: kind + ' profile',
    motion: { intensity: 0.5, easing: 'linear', notes: 'Original motion' },
    palette: ['#19558c'],
    editing: { cutFrames: 48, transition: 'cut' },
    sound: { tempoBpm: 120, loudnessLufs: -16 },
    musicalStructure: kind === 'k-pop' ? ['intro', 'verse', 'chorus', 'bridge', 'outro'] : [],
    choreography: kind === 'k-pop' ? ['Original group formation'] : [],
    fashion: kind === 'k-pop' ? ['Original wardrobe'] : [],
    constraints: ['Use original licensed sources only'],
    references: [],
  };
}
export function validateMediaStyle(p: MediaStyleProfile) {
  const fields = [
    'schemaVersion',
    'kind',
    'title',
    'motion',
    'palette',
    'editing',
    'sound',
    'musicalStructure',
    'choreography',
    'fashion',
    'constraints',
    'references',
  ];
  if (
    !p ||
    Object.keys(p).sort().join('|') !== fields.sort().join('|') ||
    p.schemaVersion !== 1 ||
    !['animation', 'anime', 'k-pop'].includes(p.kind) ||
    typeof p.title !== 'string' ||
    !p.title.trim() ||
    p.title.length > 300
  )
    throw new Error('MEDIA_STYLE_INVALID');
  if (
    !p.motion ||
    !Number.isFinite(p.motion.intensity) ||
    p.motion.intensity < 0 ||
    p.motion.intensity > 1 ||
    !['linear', 'ease-in-out'].includes(p.motion.easing) ||
    typeof p.motion.notes !== 'string' ||
    p.motion.notes.length > 4000 ||
    !p.editing ||
    !Number.isInteger(p.editing.cutFrames) ||
    p.editing.cutFrames < 1 ||
    p.editing.cutFrames > 7200 ||
    !['cut', 'dissolve'].includes(p.editing.transition) ||
    !p.sound ||
    !Number.isFinite(p.sound.tempoBpm) ||
    p.sound.tempoBpm < 20 ||
    p.sound.tempoBpm > 300 ||
    !Number.isFinite(p.sound.loudnessLufs) ||
    p.sound.loudnessLufs < -40 ||
    p.sound.loudnessLufs > -5
  )
    throw new Error('MEDIA_STYLE_PARAMETERS_INVALID');
  for (const list of [p.palette, p.musicalStructure, p.choreography, p.fashion, p.constraints])
    if (
      !Array.isArray(list) ||
      list.length > 100 ||
      list.some((s) => typeof s !== 'string' || !s.trim() || s.length > 1000)
    )
      throw new Error('MEDIA_STYLE_LIST_INVALID');
  if (
    !p.palette.length ||
    p.palette.some((s) => !/^#[a-f0-9]{6}$/i.test(s)) ||
    !p.constraints.length ||
    !Array.isArray(p.references) ||
    p.references.length > 100
  )
    throw new Error('MEDIA_STYLE_INVALID');
  if (
    p.kind === 'k-pop' &&
    (!p.musicalStructure.length || !p.choreography.length || !p.fashion.length)
  )
    throw new Error('MEDIA_KPOP_STRUCTURE_REQUIRED');
  for (const r of p.references)
    if (
      !/^[a-f0-9-]{36}$/i.test(r.assetVersionId) ||
      !/^[a-f0-9-]{36}$/i.test(r.licenseVersionId) ||
      typeof r.purpose !== 'string' ||
      !r.purpose.trim() ||
      r.purpose.length > 1000
    )
      throw new Error('MEDIA_STYLE_REFERENCE_INVALID');
}
/** Future adapter contract. Creation is a plan, never an authorization to call a provider. */
export interface VideoAdapterInput {
  schemaVersion: 1;
  profileRevisionId: string;
  profileHash: string;
  timelineRevisionId: string;
  timelineHash: string;
  parameters: MediaStyleProfile;
  sourceRights: { assetVersionId: string; licenseVersionId: string; aiAllowed: boolean }[];
  realAdapterEnabled: false;
}
