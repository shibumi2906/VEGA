import { readFile, stat } from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DockerScanner } from '../../packages/application/dist/index.js';
export function validateMediaSpec(spec) {
  if (
    !spec ||
    !Number.isInteger(spec.width) ||
    spec.width < 16 ||
    spec.width > 3840 ||
    !Number.isInteger(spec.height) ||
    spec.height < 16 ||
    spec.height > 2160 ||
    !['24/1', '25/1', '30/1', '30000/1001'].includes(spec.fpsNum + '/' + spec.fpsDen) ||
    !Number.isSafeInteger(spec.frameCount) ||
    spec.frameCount < 1 ||
    (spec.frameCount * spec.fpsDen) / spec.fpsNum > 120 ||
    !['none', 'mono-48000', 'stereo-48000'].includes(spec.audio)
  )
    throw new Error('MEDIA_SAMPLE_SPEC_INVALID');
}
export function mediaBriefReadiness(brief) {
  validateMediaSpec(brief.spec);
  if (
    brief.schemaVersion !== 1 ||
    !Array.isArray(brief.shots) ||
    !brief.shots.length ||
    brief.shots.length > 100
  )
    throw new Error('MEDIA_SAMPLE_SHOTS_INVALID');
  let at = 0;
  const ids = new Set();
  for (const shot of brief.shots) {
    if (
      typeof shot.id !== 'string' ||
      !shot.id ||
      ids.has(shot.id) ||
      shot.startFrame !== at ||
      !Number.isSafeInteger(shot.durationFrames) ||
      shot.durationFrames < 1 ||
      typeof shot.action !== 'string' ||
      !shot.action.trim()
    )
      throw new Error('MEDIA_SAMPLE_SHOTS_INVALID');
    ids.add(shot.id);
    at += shot.durationFrames;
  }
  if (
    at !== brief.spec.frameCount ||
    typeof brief.style !== 'string' ||
    !brief.style.trim() ||
    !Array.isArray(brief.continuity) ||
    !brief.continuity.length ||
    brief.continuity.some((s) => typeof s !== 'string' || !s.trim())
  )
    throw new Error('MEDIA_SAMPLE_BRIEF_INVALID');
  const missing = [];
  if (
    brief.status !== 'approved' ||
    !brief.decision ||
    typeof brief.decision.reference !== 'string' ||
    !brief.decision.reference.trim() ||
    typeof brief.decision.by !== 'string' ||
    !brief.decision.by.trim() ||
    !Number.isFinite(Date.parse(brief.decision.at))
  )
    missing.push('productDecision');
  if (!/^[A-Z]{3}$/.test(brief.currency ?? '')) missing.push('currency');
  if (!Number.isSafeInteger(brief.maxCostMicros) || brief.maxCostMicros <= 0)
    missing.push('maxCostMicros');
  for (const field of ['provider', 'model', 'region', 'rightsEvidence'])
    if (typeof brief[field] !== 'string' || !brief[field].trim()) missing.push(field);
  if (!Number.isSafeInteger(brief.maxAttempts) || brief.maxAttempts < 1 || brief.maxAttempts > 10)
    missing.push('maxAttempts');
  return {
    ready: missing.length === 0,
    status: missing.length ? 'INPUT_REQUIRED' : 'BRIEF_RECORDED',
    missing,
    generationAllowed: false,
    note: 'Записанный brief не заменяет provider policy, grants, budget reservation и проверку прав.',
  };
}
export async function inspectMediaSample(bytes, spec, runner) {
  validateMediaSpec(spec);
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 16 * 1024 * 1024)
    throw new Error('MEDIA_SAMPLE_SIZE_INVALID');
  const scanner =
    runner ??
    new DockerScanner('vega-media:local', 60000, 24 * 1024 * 1024, {
      memory: '512m',
      tmpfs: '/tmp:rw,noexec,nosuid,size=67108864',
      pids: '64',
    });
  // Reuse the installed isolated media importer: ffprobe plus a complete proxy transcode.
  const result = await scanner.run({
    operation: 'media_import',
    mime: 'video/mp4',
    bytes: bytes.toString('base64'),
  });
  const metadata = result.metadata;
  if (
    !metadata ||
    !Array.isArray(metadata.streams) ||
    typeof result.proxy !== 'string' ||
    !result.proxy.length
  )
    throw new Error('MEDIA_SAMPLE_INSPECTION_FAILED');
  const video = metadata.streams.filter((s) => s.codec_type === 'video'),
    audio = metadata.streams.filter((s) => s.codec_type === 'audio'),
    issues = [];
  if (
    video.length !== 1 ||
    video[0].codec_name !== 'h264' ||
    video[0].width !== spec.width ||
    video[0].height !== spec.height ||
    video[0].avg_frame_rate !== spec.fpsNum + '/' + spec.fpsDen
  )
    issues.push('videoProfile');
  const duration = Number(metadata.durationSeconds),
    expected = (spec.frameCount * spec.fpsDen) / spec.fpsNum;
  if (
    !Number.isFinite(duration) ||
    Math.abs(duration - expected) > spec.fpsDen / spec.fpsNum + 0.001
  )
    issues.push('duration');
  if (
    spec.audio === 'none'
      ? audio.length !== 0
      : audio.length !== 1 ||
        audio[0].channels !== (spec.audio === 'mono-48000' ? 1 : 2) ||
        String(audio[0].sample_rate) !== '48000'
  )
    issues.push('audioProfile');
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    byteLength: bytes.length,
    metadata,
    issues,
    technicalStatus: issues.length ? 'FAIL' : 'PASS',
    decoder: 'existing isolated media_import',
    humanAcceptance: 'NOT_RUN',
    costEvidence: 'NOT_PROVIDED',
    note: 'Техническая проверка не оценивает художественное качество, continuity по шотам или стоимость. Proxy transcode не доказывает отсутствие всех визуальных дефектов.',
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, briefFile] = process.argv.slice(2);
  if (!file || !briefFile) throw new Error('Укажите локальный MP4 и JSON brief.');
  const brief = JSON.parse(await readFile(briefFile, 'utf8')),
    readiness = mediaBriefReadiness(brief);
  if ((await stat(file)).size > 16 * 1024 * 1024) throw new Error('MEDIA_SAMPLE_SIZE_INVALID');
  const report = await inspectMediaSample(await readFile(file), brief.spec);
  console.log(
    JSON.stringify({ brief: readiness, artifact: report, stage156: 'NOT_VERIFIED' }, null, 2),
  );
  if (!readiness.ready || report.issues.length) process.exitCode = 2;
}
