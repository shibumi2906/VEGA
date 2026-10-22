import { canonicalJson } from '@vega/domain';
import { directorTiming, type DirectorDocument } from '@vega/domain/director';
import { csvCell } from '../screenplay/reports.js';
export const directorColumns = [
  'Кадр / source blocks',
  'Локация',
  'Камера',
  'Действие',
  'Время ms',
  'Звук',
  'Персонажи / бит',
  'Комментарии',
];
export function directorView(document: DirectorDocument) {
  const timing = directorTiming(document);
  return {
    document,
    timing,
    columns: directorColumns,
    scenes: document.scenes.map((scene) => ({
      title: `Серия ${document.episode} → Сцена ${scene.number}: ${scene.title}`,
      metadata: `Summary: ${scene.summary}\nBeat: ${scene.beat}\nFunction: ${scene.function}\nCharacters: ${scene.characters.join(', ')}\nTime: ${scene.timeOfDay}\nEnvironment: ${scene.environment}\nArcs: ${scene.arcs.join(', ')}\nGags: ${canonicalJson(scene.gags)}\nSkip: ${scene.skipReason}`,
      rows: scene.shots.map((shot) => [
        shot.number + '\n' + shot.id + '\n' + shot.sourceNodeIds.join('\n'),
        shot.location,
        Object.entries(shot.camera)
          .map(([k, v]) => k + ': ' + v)
          .join('\n'),
        shot.action,
        `${shot.startMs} + ${shot.durationMs} = ${shot.startMs + shot.durationMs}\noverlap ${shot.overlapMs}`,
        shot.sound
          .map(
            (s) =>
              `${s.kind} / ${s.track}: ${s.text}\n${s.startMs} + ${s.durationMs} ms\n${s.notes}\nasset: ${s.assetVersionId ?? ''}`,
          )
          .join('\n'),
        shot.characters.join(', ') + '\n' + shot.beat,
        shot.comments,
      ]),
    })),
  };
}
export function directorJson(d: DirectorDocument) {
  return canonicalJson({ schemaVersion: 1, document: d, timing: directorTiming(d) });
}
export function directorCsv(d: DirectorDocument) {
  const rows = [
      [
        'revision_id',
        'source_revision_id',
        'episode',
        'scene_id',
        'scene_number',
        'scene_metadata_json',
        'shot_id',
        'shot_number',
        'source_blocks_json',
        'location',
        'camera_json',
        'action',
        'start_ms',
        'duration_ms',
        'end_ms',
        'overlap_ms',
        'sound_json',
        'characters_json',
        'beat',
        'comments',
        'target_ms',
        'computed_ms',
      ],
    ],
    total = String(directorTiming(d).computedMs);
  for (const scene of d.scenes) {
    for (const shot of scene.shots)
      rows.push([
        d.revisionId,
        d.source.revisionId,
        d.episode,
        scene.id,
        scene.number,
        canonicalJson({ ...scene, shots: [] }),
        shot.id,
        shot.number,
        canonicalJson(shot.sourceNodeIds),
        shot.location,
        canonicalJson(shot.camera),
        shot.action,
        String(shot.startMs),
        String(shot.durationMs),
        String(shot.startMs + shot.durationMs),
        String(shot.overlapMs),
        canonicalJson(shot.sound),
        canonicalJson(shot.characters),
        shot.beat,
        shot.comments,
        String(d.targetMs),
        total,
      ]);
    if (!scene.shots.length)
      rows.push([
        d.revisionId,
        d.source.revisionId,
        d.episode,
        scene.id,
        scene.number,
        canonicalJson({ ...scene, shots: [] }),
        ...Array<string>(14).fill(''),
        String(d.targetMs),
        total,
      ]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
const escape = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
export function directorHtml(d: DirectorDocument, fonts: { mono: string; arabic: string }) {
  if (![fonts.mono, fonts.arabic].every((f) => /^[A-Za-z0-9+/=]+$/.test(f)))
    throw new Error('FONT_INVALID');
  const view = directorView(d),
    header = `${d.title} · Revision ${d.revisionId} · Source ${d.source.revisionId} · Target ${d.targetMs} ms · Computed ${view.timing.computedMs} ms`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';font-src data:"><style>@font-face{font-family:Vega;src:url(data:font/ttf;base64,${fonts.mono})}@font-face{font-family:Arabic;src:url(data:font/ttf;base64,${fonts.arabic})}@page{size:A4 landscape;margin:24pt}body{font:8pt/1.3 Vega,Arabic}h1{font-size:14pt}h2{font-size:11pt;break-after:avoid}p{white-space:pre-wrap;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid}td,th{border:0.5pt solid #777;padding:4pt;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#eee}footer{margin-top:10pt}</style></head><body><h1>${escape(header)}</h1><p>${escape(d.productionNotes)}</p>${view.scenes.map((s) => `<h2>${escape(s.title)}</h2><p>${escape(s.metadata)}</p><table><thead><tr>${view.columns.map((c) => `<th>${escape(c)}</th>`).join('')}</tr></thead><tbody>${s.rows.map((r) => `<tr>${r.map((c) => `<td dir="auto">${escape(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('')}<footer>Computed ${view.timing.computedMs} ms · ${escape(canonicalJson(view.timing.issues))}</footer></body></html>`;
}
