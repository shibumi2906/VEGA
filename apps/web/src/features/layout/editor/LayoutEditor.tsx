import { NativeRefinementPanel } from '../../projects/NativeRefinementPanel';
import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { layoutTemplate, type LayoutDocument, type LayoutFrame } from '@vega/domain/layout';
import { paperSizesMm } from '@vega/domain/releases/profiles';
import { snapMillimeters } from '@vega/ui';
import { textRequest } from '../../collaboration/TextWorkspace';
import { StudioExports } from '../../jobs/StudioExports';
import { localePolicy } from '@vega/i18n';
import './layout.css';
interface Row {
  canonical_hash: string;
  id: string;
  document_id: string;
  version: number;
  document: LayoutDocument;
  content: Record<string, { text: string }>;
}
interface Source {
  sourceId: string | null;
  workId: string;
  branchId: string;
  nodeId: string;
  revisionId: string;
  title: string;
  text: string;
}
export function LayoutEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [translations, setTranslations] = useState<
    Record<string, { id: string; locale: string; version: number; text: string }[]>
  >({});
  const base = `/v1/projects/${projectId}/layouts`,
    [items, setItems] = useState<{ id: string; title: string; version: number }[]>([]),
    [row, setRow] = useState<Row | null>(null),
    [d, setD] = useState<LayoutDocument>(() => layoutTemplate(() => crypto.randomUUID())),
    [lease, setLease] = useState(''),
    [pageId, setPageId] = useState(''),
    [selected, setSelected] = useState(''),
    [sources, setSources] = useState<Source[]>([]),
    [source, setSource] = useState(''),
    [assets, setAssets] = useState<
      { versionId: string; uploadId: string; name: string; state: string }[]
    >([]),
    [asset, setAsset] = useState(''),
    [snap, setSnap] = useState(true),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const active = useRef<{ id: string; token: string } | null>(null),
    drag = useRef<{
      id: string;
      cx: number;
      cy: number;
      x: number;
      y: number;
      w: number;
      h: number;
      sx: number;
      sy: number;
      resize: boolean;
    } | null>(null);
  const spread = d.spreads.find((s) => s.pages.some((p) => p.id === pageId)) ?? d.spreads[0]!,
    page = spread.pages.find((p) => p.id === pageId) ?? spread.pages[0]!,
    frame = page.frames.find((f) => f.id === selected),
    editable = !busy && (!row || !!lease) && !spread.locked,
    master = d.masters.find((m) => m.id === page.masterId)!;
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage(operatorError(e));
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setItems((await textRequest(base, csrf)).items);
    setSources((await textRequest(base + '/sources', csrf)).items);
    setAssets((await textRequest('/v1/resources?projectId=' + projectId, csrf)).items);
  }
  async function open(id: string, keep = false) {
    if (!keep && active.current) {
      await textRequest(base + '/' + active.current.id + '/lock', csrf, {
        action: 'release',
        token: active.current.token,
      });
      active.current = null;
      setLease('');
    }
    const next = (await textRequest(base + '/' + id, csrf)) as Row;
    setRow(next);
    setD(next.document);
    setPageId(next.document.spreads[0]!.pages[0]!.id);
    setSelected(next.document.spreads[0]!.pages[0]!.frames[0]?.id ?? '');
    if (!keep) {
      const lock = await textRequest(base + '/' + id + '/lock', csrf, { action: 'acquire' });
      setLease(lock.token);
      active.current = { id, token: lock.token };
    } else if (active.current) active.current.id = id;
  }
  useEffect(() => {
    void run(refresh);
    return () => {
      if (active.current)
        void textRequest(base + '/' + active.current.id + '/lock', csrf, {
          action: 'release',
          token: active.current.token,
        }).catch(() => {});
    };
  }, [projectId, csrf]);
  useEffect(() => {
    if (!row || !lease) return;
    const timer = setInterval(() => {
      void textRequest(base + '/' + row.id + '/lock', csrf, {
        action: 'renew',
        token: lease,
      }).catch((e) => {
        setLease('');
        setMessage(ui('ui.a085158d630c') + String(e));
      });
    }, 20000);
    return () => clearInterval(timer);
  }, [row?.id, lease]);
  function change(fn: (next: LayoutDocument) => void) {
    if (!editable) return;
    setD((old) => {
      const next = structuredClone(old);
      fn(next);
      return next;
    });
  }
  function patch(values: Partial<LayoutFrame>) {
    change((next) =>
      Object.assign(
        next.spreads
          .flatMap((s) => s.pages)
          .find((p) => p.id === page.id)!
          .frames.find((f) => f.id === selected)!,
        values,
      ),
    );
  }
  async function persist() {
    const saved = await textRequest(base, csrf, {
      document: d,
      expectedVersion: row?.version ?? 0,
      ...(row ? { documentId: row.document_id, lockToken: lease } : {}),
    });
    await open(saved.id, !!row);
    await refresh();
    return saved;
  }
  function start(e: PointerEvent<SVGElement>, f: LayoutFrame, resize = false) {
    setSelected(f.id);
    if (!editable) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    drag.current = {
      id: f.id,
      cx: e.clientX,
      cy: e.clientY,
      x: f.x,
      y: f.y,
      w: f.width,
      h: f.height,
      sx: (d.size.width + 2 * d.size.bleed) / rect.width,
      sy: (d.size.height + 2 * d.size.bleed) / rect.height,
      resize,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const r = drag.current;
    if (!r || !editable) return;
    const dx = (e.clientX - r.cx) * r.sx,
      dy = (e.clientY - r.cy) * r.sy;
    change((next) => {
      const f = next.spreads
        .flatMap((s) => s.pages)
        .flatMap((p) => p.frames)
        .find((f) => f.id === r.id)!;
      if (r.resize) {
        f.width = Math.max(
          1,
          Math.min(d.size.width + d.size.bleed - f.x, snapMillimeters(r.w + dx, d.grid.step, snap)),
        );
        f.height = Math.max(
          1,
          Math.min(
            d.size.height + d.size.bleed - f.y,
            snapMillimeters(r.h + dy, d.grid.step, snap),
          ),
        );
      } else {
        f.x = Math.max(
          -d.size.bleed,
          Math.min(
            d.size.width + d.size.bleed - f.width,
            snapMillimeters(r.x + dx, d.grid.step, snap),
          ),
        );
        f.y = Math.max(
          -d.size.bleed,
          Math.min(
            d.size.height + d.size.bleed - f.height,
            snapMillimeters(r.y + dy, d.grid.step, snap),
          ),
        );
      }
    });
  }
  function add(kind: 'text' | 'image' | 'toc') {
    change((next) => {
      const p = next.spreads.flatMap((s) => s.pages).find((p) => p.id === page.id)!,
        f: LayoutFrame = {
          id: crypto.randomUUID(),
          kind,
          x: next.size.safe,
          y: next.size.safe,
          width: next.size.width - 2 * next.size.safe,
          height: next.size.height - 2 * next.size.safe,
          z: p.frames.length,
          wrap: 'none',
          objectStyleId: next.styles.object[0]!.id,
          storyId: null,
          nextFrameId: null,
          assetVersionId: kind === 'image' ? asset : null,
        };
      if (kind === 'text') {
        const s = sources.find((s) => s.nodeId === source);
        if (!s) return;
        const story = {
          id: crypto.randomUUID(),
          blocks: [
            {
              id: crypto.randomUUID(),
              source: {
                kind: 'revision' as const,
                projectId,
                workId: s.workId,
                branchId: s.branchId,
                revisionId: s.revisionId,
                nodeId: s.nodeId,
              },
              role: 'paragraph' as const,
              paragraphStyleId: next.styles.paragraph[0]!.id,
              translationTargetId: null,
            },
          ],
        };
        next.stories.push(story);
        f.storyId = story.id;
      }
      p.frames.push(f);
      setSelected(f.id);
    });
  }
  const dimensions = {
    x: 'Позиция X, мм',
    y: 'Позиция Y, мм',
    width: 'Ширина фрейма, мм',
    height: 'Высота фрейма, мм',
    z: 'Порядок наложения',
  };
  return (
    <section className="vega-layout" aria-label={ui('ui.5bc2ba86ec87')} data-testid="layout-editor">
      <h2>{ui('ui.fb1ab00fbfe5')}</h2>
      {row && <StudioExports base={base} sourceId={row.id} csrf={csrf} formats={['pdf', 'json']} />}
      {row && spread.locked && (
        <button
          onClick={() =>
            void run(async () => {
              await textRequest(base + '/' + row.id + '/approve-spread', csrf, {
                spreadId: spread.id,
                hash: row.canonical_hash,
              });
              setMessage(ui('ui.cf198c5f0b13'));
            })
          }
        >
          {ui('ui.3907a9eda290')}
        </button>
      )}
      <p role="status" aria-label={ui('ui.d642623c0c80')}>
        {message}
      </p>
      <fieldset disabled={busy}>
        <legend>{ui('ui.2737364ed265')}</legend>
        <label>
          {ui('ui.f9b66f1829e3')}
          <select
            aria-label={ui('ui.f9b66f1829e3')}
            value={row?.id ?? ''}
            onChange={(e) => void run(() => open(e.target.value))}
          >
            <option value="">{ui('ui.29690873ab56')}</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title} · {i.version}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={!editable}
          onClick={() =>
            void run(async () => {
              await persist();
              setMessage(ui('ui.a957fb9f7177'));
            })
          }
        >
          {ui('ui.db8c0be7c4b5')}
        </button>
        {row && lease && (
          <button
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/' + row.id + '/lock', csrf, {
                  action: 'release',
                  token: lease,
                });
                setLease('');
                active.current = null;
              })
            }
          >
            {ui('ui.21f7d6462161')}
          </button>
        )}
        {row && !lease && (
          <button onClick={() => void run(() => open(row.id))}>{ui('ui.727ce4f00851')}</button>
        )}
      </fieldset>
      <fieldset disabled={!editable}>
        <legend>{ui('ui.1d4e2d8a96ab')}</legend>
        <label>
          Формат книжного макета
          <select
            value=""
            disabled={d.spreads.some((s) => s.locked)}
            onChange={(e) => {
              const [format, target] = e.target.value.split('-');
              const size = paperSizesMm[format as keyof typeof paperSizesMm];
              if (!size) return;
              change((n) => {
                n.size.width = target === 'cover' ? 2 * size.width + 4 : size.width;
                n.size.height = size.height;
              });
              setMessage(
                target === 'cover'
                  ? 'Для обложки подставлен контрольный корешок 4 мм. При необходимости измените ширину и проверьте кадры.'
                  : 'Размер страницы изменён. Проверьте расположение кадров и совпадение с профилем выпуска.',
              );
            }}
          >
            <option value="">Выберите A4 или A5</option>
            <option value="A4-block">A4 · внутренний блок</option>
            <option value="A5-block">A5 · внутренний блок</option>
            <option value="A4-cover">A4 · обложка с корешком</option>
            <option value="A5-cover">A5 · обложка с корешком</option>
          </select>
        </label>
        <label>
          {ui('ui.e14cd51f263f')}
          <input
            value={d.title}
            onChange={(e) =>
              change((n) => {
                n.title = e.target.value;
              })
            }
          />
        </label>
        {(['width', 'height', 'bleed', 'safe'] as const).map((k) => (
          <label key={k}>
            {
              {
                width: 'Ширина страницы, мм',
                height: 'Высота страницы, мм',
                bleed: 'Вылеты, мм',
                safe: 'Безопасная зона, мм',
              }[k]
            }
            <input
              type="number"
              value={d.size[k]}
              onChange={(e) =>
                change((n) => {
                  n.size[k] = Number(e.target.value);
                })
              }
            />
          </label>
        ))}
        <label>
          {ui('ui.d884fd3c171a')}
          <input
            type="number"
            value={d.grid.step}
            onChange={(e) =>
              change((n) => {
                n.grid.step = Number(e.target.value);
              })
            }
          />
        </label>
        <label>
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
          {ui('ui.b33eb5e9b48f')}
        </label>
        <button
          onClick={() =>
            change((n) => {
              if (n.spreads.find((s) => s.id === spread.id)!.pages.length === 1)
                n.spreads
                  .find((s) => s.id === spread.id)!
                  .pages.push({ id: crypto.randomUUID(), masterId: master.id, frames: [] });
              else
                n.spreads.push({
                  id: crypto.randomUUID(),
                  locked: false,
                  pages: [{ id: crypto.randomUUID(), masterId: master.id, frames: [] }],
                });
            })
          }
        >
          {ui('ui.4ecb5370eed3')}
        </button>
        <button
          onClick={() =>
            change((n) => {
              n.guides.push({ axis: 'x', position: n.size.width / 2 });
            })
          }
        >
          {ui('ui.86edf9f0413e')}
        </button>
        <button
          onClick={() =>
            change((n) => {
              n.masters.push({
                id: crypto.randomUUID(),
                name: 'Новый мастер',
                header: '',
                footer: '{page}',
              });
            })
          }
        >
          {ui('ui.079f8a61dcc1')}
        </button>
        <label>
          {ui('ui.1f2929b265f2')}
          <select
            value={page.masterId}
            onChange={(e) =>
              change((n) => {
                n.spreads.flatMap((s) => s.pages).find((p) => p.id === page.id)!.masterId =
                  e.target.value;
              })
            }
          >
            {d.masters.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ui('ui.08d9b9693945')}
          <input
            value={master.header}
            onChange={(e) =>
              change((n) => {
                n.masters.find((m) => m.id === master.id)!.header = e.target.value;
              })
            }
          />
        </label>
        <label>
          {ui('ui.a4f15c2e66f5')}
          <input
            value={master.footer}
            onChange={(e) =>
              change((n) => {
                n.masters.find((m) => m.id === master.id)!.footer = e.target.value;
              })
            }
          />
        </label>
      </fieldset>
      <label>
        {ui('ui.0104e0a2abd3')}
        <select
          aria-label={ui('ui.0104e0a2abd3')}
          value={page.id}
          onChange={(e) => {
            setPageId(e.target.value);
            setSelected('');
          }}
        >
          {d.spreads
            .flatMap((s) => s.pages)
            .map((p, i) => (
              <option key={p.id} value={p.id}>
                {i + 1}
              </option>
            ))}
        </select>
      </label>
      <p>{spread.locked ? 'Разворот заблокирован' : 'Рабочий разворот'}</p>
      {row && lease && (
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const saved = spread.locked ? row : await persist();
              const result = await textRequest(base + '/' + saved.id + '/spread-lock', csrf, {
                spreadId: spread.id,
                locked: !spread.locked,
                lockToken: lease,
              });
              await open(result.id, true);
              await refresh();
            })
          }
        >
          {spread.locked ? 'Разблокировать рабочий разворот' : 'Сохранить и заблокировать разворот'}
        </button>
      )}
      <svg
        aria-label={ui('ui.a0b554c30ce2')}
        viewBox={`${-d.size.bleed} ${-d.size.bleed} ${d.size.width + 2 * d.size.bleed} ${d.size.height + 2 * d.size.bleed}`}
        onPointerMove={move}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <defs>
          <pattern
            id={'grid-' + projectId}
            width={d.grid.step}
            height={d.grid.step}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${d.grid.step} 0 L 0 0 0 ${d.grid.step}`}
              fill="none"
              stroke="#ddd"
              strokeWidth="0.15"
            />
          </pattern>
        </defs>
        <rect
          x={0}
          y={0}
          width={d.size.width}
          height={d.size.height}
          fill={'url(#grid-' + projectId + ')'}
          stroke="#000"
          strokeWidth="0.3"
        />
        <rect
          x={d.size.safe}
          y={d.size.safe}
          width={d.size.width - 2 * d.size.safe}
          height={d.size.height - 2 * d.size.safe}
          fill="none"
          stroke="#008060"
          strokeWidth="0.3"
          strokeDasharray="2 1"
        />
        {d.guides.map((g, i) => (
          <line
            key={i}
            x1={g.axis === 'x' ? g.position : 0}
            x2={g.axis === 'x' ? g.position : d.size.width}
            y1={g.axis === 'y' ? g.position : 0}
            y2={g.axis === 'y' ? g.position : d.size.height}
            stroke="#06c"
            strokeWidth="0.2"
          />
        ))}
        {[...page.frames]
          .sort((a, b) => a.z - b.z)
          .map((f, i) => (
            <g
              key={f.id}
              role="button"
              tabIndex={0}
              aria-label={'Выбрать фрейм ' + (i + 1)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setSelected(f.id);
                  return;
                }
                if (
                  ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) &&
                  editable
                ) {
                  e.preventDefault();
                  setSelected(f.id);
                  change((n) => {
                    const v = n.spreads
                      .flatMap((s) => s.pages)
                      .flatMap((p) => p.frames)
                      .find((v) => v.id === f.id)!;
                    v.x += e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
                    v.y += e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                  });
                }
              }}
              onPointerDown={(e) => start(e, f)}
            >
              <rect
                x={f.x}
                y={f.y}
                width={f.width}
                height={f.height}
                fill={f.kind === 'image' ? '#ddd' : '#ffffffaa'}
                stroke={f.id === selected ? '#05f' : '#777'}
                strokeWidth="0.5"
              />
              {f.kind === 'image' && assets.find((a) => a.versionId === f.assetVersionId) && (
                <image
                  pointerEvents="none"
                  x={f.x}
                  y={f.y}
                  width={f.width}
                  height={f.height}
                  href={
                    '/v1/assets/' +
                    assets.find((a) => a.versionId === f.assetVersionId)!.uploadId +
                    '/download'
                  }
                />
              )}
              <text pointerEvents="none" x={f.x + 2} y={f.y + 5} fontSize="3">
                {f.kind === 'toc'
                  ? 'Оглавление'
                  : f.kind === 'image'
                    ? 'Изображение'
                    : (row?.content[
                        d.stories.find((s) => s.id === f.storyId)?.blocks[0]?.id ?? ''
                      ]?.text.slice(0, 35) ?? 'Текстовый фрейм')}
              </text>
              <rect
                aria-label={'Изменить размер фрейма ' + (i + 1)}
                x={f.x + f.width - 3}
                y={f.y + f.height - 3}
                width={3}
                height={3}
                fill="#05f"
                onPointerDown={(e) => start(e, f, true)}
              />
            </g>
          ))}
      </svg>
      <ul aria-label={ui('ui.1a0a5bc75944')}>
        {page.frames.map((f, i) => (
          <li key={f.id}>
            <button onClick={() => setSelected(f.id)}>
              {ui('ui.1e143bd04c2a')}
              {i + 1} ·{' '}
              {f.kind === 'text' ? 'текст' : f.kind === 'image' ? 'изображение' : 'оглавление'}
            </button>
          </li>
        ))}
      </ul>
      <fieldset disabled={!editable}>
        <legend>{ui('ui.22234c8afc15')}</legend>
        <label>
          {ui('ui.290773056a2d')}
          <select
            aria-label={ui('ui.290773056a2d')}
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="">{ui('ui.556a85dee7b9')}</option>
            {sources.map((s) => (
              <option key={s.nodeId} value={s.nodeId}>
                {s.title}: {s.text.slice(0, 50)}
              </option>
            ))}
          </select>
        </label>
        <button disabled={!source} onClick={() => add('text')}>
          {ui('ui.e666a5840196')}
        </button>
        <label>
          {ui('ui.e5f534734c36')}
          <select value={asset} onChange={(e) => setAsset(e.target.value)}>
            <option value="">{ui('ui.79bb9eb965cb')}</option>
            {assets
              .filter((a) => a.state === 'clean')
              .map((a) => (
                <option key={a.versionId} value={a.versionId}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
        <button disabled={!asset} onClick={() => add('image')}>
          {ui('ui.2e4fc7c7f938')}
        </button>
        <button onClick={() => add('toc')}>{ui('ui.b2493b363fde')}</button>
        <button
          disabled={!frame}
          onClick={() =>
            change((n) => {
              for (const p of n.spreads.flatMap((s) => s.pages))
                p.frames = p.frames.filter((f) => f.id !== selected);
              for (const f of n.spreads.flatMap((s) => s.pages).flatMap((p) => p.frames))
                if (f.nextFrameId === selected) f.nextFrameId = null;
              setSelected('');
            })
          }
        >
          {ui('ui.5c843e088d33')}
        </button>
        <button
          onClick={() =>
            change((n) => {
              n.stories = n.stories.filter((s) =>
                n.spreads
                  .flatMap((s) => s.pages)
                  .flatMap((p) => p.frames)
                  .some((f) => f.storyId === s.id),
              );
            })
          }
        >
          {ui('ui.4904db6c82c3')}
        </button>
        {frame && (
          <>
            {(['x', 'y', 'width', 'height', 'z'] as const).map((k) => (
              <label key={k}>
                {dimensions[k]}
                <input
                  aria-label={dimensions[k]}
                  type="number"
                  step="0.1"
                  value={frame[k]}
                  onChange={(e) => patch({ [k]: Number(e.target.value) })}
                />
              </label>
            ))}
            <label>
              {ui('ui.cfdb42b15a2f')}
              <select
                value={frame.wrap}
                onChange={(e) => patch({ wrap: e.target.value as 'none' | 'around' })}
              >
                <option value="none">{ui('ui.43e5ab70f691')}</option>
                <option value="around">{ui('ui.4d68dde790d4')}</option>
              </select>
            </label>
            {frame.kind === 'text' && (
              <>
                <label>
                  {ui('ui.5868d30c2169')}
                  <select
                    value={frame.storyId ?? ''}
                    onChange={(e) => patch({ storyId: e.target.value, nextFrameId: null })}
                  >
                    {d.stories.map((s, i) => (
                      <option key={s.id} value={s.id}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {ui('ui.202219652e1e')}
                  <select
                    value={frame.nextFrameId ?? ''}
                    onChange={(e) => patch({ nextFrameId: e.target.value || null })}
                  >
                    <option value="">{ui('ui.ed5cd71d86cd')}</option>
                    {d.spreads
                      .flatMap((s) => s.pages)
                      .flatMap((p) => p.frames)
                      .filter(
                        (f) =>
                          f.kind === 'text' && f.storyId === frame.storyId && f.id !== frame.id,
                      )
                      .map((f, i) => (
                        <option key={f.id} value={f.id}>
                          {ui('ui.1e143bd04c2a')}
                          {i + 1}
                        </option>
                      ))}
                  </select>
                </label>
              </>
            )}
          </>
        )}
        {d.styles.paragraph.map((style) => (
          <div key={style.id}>
            <h3>{style.name}</h3>
            {(['fontSizePt', 'lineHeight', 'spaceAfterPt', 'widows', 'orphans'] as const).map(
              (k) => (
                <label key={k}>
                  {
                    {
                      fontSizePt: 'Кегль, пт',
                      lineHeight: 'Межстрочный интервал',
                      spaceAfterPt: 'После абзаца, пт',
                      widows: 'Висячие строки в конце',
                      orphans: 'Висячие строки в начале',
                    }[k]
                  }
                  <input
                    type="number"
                    value={style[k]}
                    onChange={(e) =>
                      change((n) => {
                        n.styles.paragraph.find((s) => s.id === style.id)![k] = Number(
                          e.target.value,
                        );
                      })
                    }
                  />
                </label>
              ),
            )}
          </div>
        ))}
      </fieldset>
      <fieldset disabled={!editable}>
        <legend>{ui('ui.1b4c2847934c')}</legend>
        <label>
          {ui('ui.01bd13021cea')}
          <select
            value={d.locale}
            onChange={(e) =>
              change((n) => {
                n.locale = e.target.value;
              })
            }
          >
            {localePolicy.metadataCoverage.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </label>
        {d.stories.map((story) => (
          <fieldset key={story.id}>
            <legend>{ui('ui.5868d30c2169')}</legend>
            {story.blocks.map((block) => (
              <div key={block.id}>
                <p>{row?.content[block.id]?.text.slice(0, 80) ?? 'Новый блок'}</p>
                <label>
                  {ui('ui.a76d59486a56')}
                  <select
                    value={block.role}
                    onChange={(e) =>
                      change((n) => {
                        n.stories
                          .find((s) => s.id === story.id)!
                          .blocks.find((b) => b.id === block.id)!.role = e.target.value as
                          'heading' | 'paragraph' | 'note';
                      })
                    }
                  >
                    <option value="paragraph">{ui('ui.cd2f3410f544')}</option>
                    <option value="heading">{ui('ui.9981b227c31b')}</option>
                    <option value="note">{ui('ui.be82302ae801')}</option>
                  </select>
                </label>
                <label>
                  {ui('ui.5d204e650aea')}
                  <select
                    value={block.paragraphStyleId}
                    onChange={(e) =>
                      change((n) => {
                        n.stories
                          .find((s) => s.id === story.id)!
                          .blocks.find((b) => b.id === block.id)!.paragraphStyleId = e.target.value;
                      })
                    }
                  >
                    {d.styles.paragraph.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                {block.role === 'note' && (
                  <label>
                    {ui('ui.ae3d096c3944')}
                    <select
                      value={block.noteForBlockId ?? ''}
                      onChange={(e) =>
                        change((n) => {
                          const b = n.stories
                            .find((s) => s.id === story.id)!
                            .blocks.find((b) => b.id === block.id)!;
                          if (e.target.value) b.noteForBlockId = e.target.value;
                          else delete b.noteForBlockId;
                        })
                      }
                    >
                      <option value="">{ui('ui.d5a3ef1e95ee')}</option>
                      {story.blocks
                        .filter((b) => b.role !== 'note')
                        .map((b, i) => (
                          <option key={b.id} value={b.id}>
                            {ui('ui.0874a0ff528f')}
                            {i + 1}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <button
                  onClick={() =>
                    void run(async () => {
                      const candidate = sources.find(
                        (s) => s.nodeId === block.source.nodeId && s.workId === block.source.workId,
                      );
                      if (candidate?.sourceId) {
                        const doc = await textRequest(
                          `/v1/projects/${projectId}/localization/sources/${candidate.sourceId}`,
                          csrf,
                        );
                        setTranslations((old) => ({ ...old, [block.id]: doc.targets }));
                      } else setMessage(ui('ui.868726882c81'));
                    })
                  }
                >
                  {ui('ui.43350bb3abb4')}
                </button>
                <label>
                  {ui('ui.3475c749e354')}
                  <select
                    value={block.translationTargetId ?? ''}
                    onChange={(e) =>
                      change((n) => {
                        n.stories
                          .find((s) => s.id === story.id)!
                          .blocks.find((b) => b.id === block.id)!.translationTargetId =
                          e.target.value || null;
                      })
                    }
                  >
                    <option value="">{ui('ui.60e45643c109')}</option>
                    {block.translationTargetId &&
                      !translations[block.id]?.some((t) => t.id === block.translationTargetId) && (
                        <option value={block.translationTargetId}>{ui('ui.c105ba6a5044')}</option>
                      )}
                    {translations[block.id]
                      ?.filter((t) => t.locale === d.locale)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.locale} · {t.version} · {t.text.slice(0, 40)}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            ))}
            <button
              disabled={!source}
              onClick={() =>
                change((n) => {
                  const s = sources.find((s) => s.nodeId === source);
                  if (!s) return;
                  const target = n.stories.find((t) => t.id === story.id)!;
                  target.blocks.push({
                    id: crypto.randomUUID(),
                    source: {
                      kind: 'revision',
                      projectId,
                      workId: s.workId,
                      branchId: s.branchId,
                      revisionId: s.revisionId,
                      nodeId: s.nodeId,
                    },
                    role: 'paragraph',
                    paragraphStyleId: n.styles.paragraph[0]!.id,
                    translationTargetId: null,
                  });
                })
              }
            >
              {ui('ui.68ee80899812')}
            </button>
          </fieldset>
        ))}
        {d.styles.character.map((style) => (
          <fieldset key={style.id}>
            <legend>{style.name}</legend>
            <label>
              <input
                type="checkbox"
                checked={style.bold}
                onChange={(e) =>
                  change((n) => {
                    n.styles.character.find((s) => s.id === style.id)!.bold = e.target.checked;
                  })
                }
              />
              {ui('ui.89b37b1cec3c')}
            </label>
            <label>
              <input
                type="checkbox"
                checked={style.italic}
                onChange={(e) =>
                  change((n) => {
                    n.styles.character.find((s) => s.id === style.id)!.italic = e.target.checked;
                  })
                }
              />
              {ui('ui.c05eb6bbb430')}
            </label>
            <label>
              {ui('ui.d76a10ce552f')}
              <input
                type="color"
                value={style.color}
                onChange={(e) =>
                  change((n) => {
                    n.styles.character.find((s) => s.id === style.id)!.color = e.target.value;
                  })
                }
              />
            </label>
          </fieldset>
        ))}
        {d.styles.object.map((style) => (
          <fieldset key={style.id}>
            <legend>{style.name}</legend>
            <label>
              {ui('ui.2b49cd4c6de2')}
              <input
                type="number"
                value={style.borderMm}
                onChange={(e) =>
                  change((n) => {
                    n.styles.object.find((s) => s.id === style.id)!.borderMm = Number(
                      e.target.value,
                    );
                  })
                }
              />
            </label>
            <label>
              {ui('ui.31837810e514')}
              <input
                type="color"
                value={style.fill}
                onChange={(e) =>
                  change((n) => {
                    n.styles.object.find((s) => s.id === style.id)!.fill = e.target.value;
                  })
                }
              />
            </label>
          </fieldset>
        ))}
      </fieldset>
      {row && (
        <NativeRefinementPanel
          key={row.document_id}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'layout', id: row.id }}
          currentDocument={d}
          lockToken={lease || undefined}
          onSaved={async (ref) => {
            await open(ref.id, true);
            await refresh();
          }}
        />
      )}
    </section>
  );
}
