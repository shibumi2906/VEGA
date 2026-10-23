import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useRef, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
type Operation = { type: string; [key: string]: string | number };
export function ImageEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/visual/edits`,
    [resources, setResources] = useState<{ versionId: string; name: string; uploadId: string }[]>(
      [],
    ),
    [source, setSource] = useState(''),
    [id, setId] = useState(''),
    [operations, setOperations] = useState<Operation[]>([]),
    [ppi, setPpi] = useState(300),
    [kind, setKind] = useState('crop'),
    [x, setX] = useState(0),
    [y, setY] = useState(0),
    [width, setWidth] = useState(32),
    [height, setHeight] = useState(32),
    [radius, setRadius] = useState(4),
    [color, setColor] = useState('#19558C'),
    [value, setValue] = useState(0),
    [brightness, setBrightness] = useState(0),
    [saturation, setSaturation] = useState(1),
    [layer, setLayer] = useState(''),
    [opacity, setOpacity] = useState(1),
    [message, setMessage] = useState(''),
    [mask, setMask] = useState(''),
    [url, setUrl] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    void textRequest('/v1/resources?projectId=' + projectId, csrf)
      .then((r) => setResources(r.items))
      .catch((e) => setMessage(operatorError(e)));
  }, [projectId, csrf]);
  useEffect(() => {
    if (!url) return;
    const image = new Image();
    image.onload = () => {
      const c = canvas.current;
      if (c) {
        c.width = image.width;
        c.height = image.height;
        c.getContext('2d')!.drawImage(image, 0, 0);
      }
    };
    image.src = url;
  }, [url]);
  useEffect(
    () => () => {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    },
    [url],
  );
  async function show(uploadId: string) {
    const r = await fetch(`/v1/assets/${uploadId}/download`);
    if (!r.ok) throw new Error('Изображение недоступно');
    setUrl(URL.createObjectURL(await r.blob()));
  }
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(operatorError(e));
    }
  }
  function add() {
    const op: Operation =
      kind === 'crop'
        ? { type: kind, x, y, width, height }
        : kind === 'scale'
          ? { type: kind, width, height }
          : kind === 'mask'
            ? { type: kind, x, y, radius, value }
            : kind === 'brush'
              ? { type: kind, x, y, radius, color }
              : kind === 'layer'
                ? { type: kind, assetVersionId: layer, x, y, opacity }
                : { type: 'color', brightness, saturation };
    setOperations([...operations, op]);
  }
  const number = (label: string, v: number, set: (n: number) => void, step = 1) => (
    <label>
      {label}
      <input type="number" value={v} step={step} onChange={(e) => set(+e.target.value)} />
    </label>
  );
  return (
    <section className="vega-image-editor" aria-label={ui('ui.2e70f28753e9')}>
      <h2>{ui('ui.b785c71c3e2f')}</h2>
      <select
        aria-label={ui('ui.0c3234753e85')}
        value={source}
        onChange={(e) =>
          void run(async () => {
            setSource(e.target.value);
            setOperations([]);
            setMask('');
            const r = resources.find((r) => r.versionId === e.target.value)!;
            await show(r.uploadId);
          })
        }
      >
        <option value="">{ui('ui.79bb9eb965cb')}</option>
        {resources.map((r) => (
          <option key={r.versionId} value={r.versionId}>
            {r.name} {r.versionId}
          </option>
        ))}
      </select>
      <label>
        {ui('ui.252c749a4971')}
        <input value={id} onChange={(e) => setId(e.target.value)} />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base + '/' + id, csrf);
            setSource(r.sourceVersionId);
            setPpi(r.spec.ppi);
            setOperations(r.spec.operations);
            setMask(r.mask);
            await show(r.uploadId);
            setMessage(
              `${r.width}×${r.height}; ${Number(r.widthMm).toFixed(2)}×${Number(r.heightMm).toFixed(2)} мм; ${r.ppi} PPI`,
            );
          })
        }
      >
        {ui('ui.f954ee2eff86')}
      </button>
      <canvas
        ref={canvas}
        style={{
          display: 'block',
          width: 'min(100%, 360px)',
          maxWidth: '100%',
          border: '1px solid #777',
          imageRendering: 'pixelated',
        }}
        aria-label={ui('ui.b2c92adcdf5f')}
      />
      {mask && (
        <img
          alt={ui('ui.939fc31a730c')}
          src={'data:image/png;base64,' + mask}
          style={{ maxWidth: 200 }}
        />
      )}
      <select
        aria-label={ui('ui.f9ef26c0b5b3')}
        value={kind}
        onChange={(e) => setKind(e.target.value)}
      >
        {['crop', 'scale', 'layer', 'mask', 'brush', 'color'].map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      {number('X', x, setX)}
      {number('Y', y, setY)}
      {number('Ширина px', width, setWidth)}
      {number('Высота px', height, setHeight)}
      {number('Радиус px', radius, setRadius)}
      {number('Маска 0–255', value, setValue)}
      {number('Яркость −1…1', brightness, setBrightness, 0.1)}
      {number('Насыщенность 0…2', saturation, setSaturation, 0.1)}
      {number('Непрозрачность слоя', opacity, setOpacity, 0.1)}
      {number('PPI', ppi, setPpi)}
      <label>
        {ui('ui.0f4bf7d713ca')}
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
      </label>
      <select
        aria-label={ui('ui.26e77ec288db')}
        value={layer}
        onChange={(e) => setLayer(e.target.value)}
      >
        <option value="">{ui('ui.17267b36fffa')}</option>
        {resources.map((r) => (
          <option key={r.versionId} value={r.versionId}>
            {r.name} {r.versionId}
          </option>
        ))}
      </select>
      <button onClick={add}>{ui('ui.891ca7f531c3')}</button>
      <button disabled={!operations.length} onClick={() => setOperations(operations.slice(0, -1))}>
        {ui('ui.8d99a0c8d093')}
      </button>
      <ol>
        {operations.map((op, i) => (
          <li key={i}>
            {op.type}:{' '}
            {Object.entries(op)
              .filter(([k]) => k !== 'type')
              .map(([k, v]) => `${k}=${v}`)
              .join(', ')}
          </li>
        ))}
      </ol>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base, csrf, {
              key: crypto.randomUUID(),
              sourceVersionId: source,
              spec: { schemaVersion: 1, ppi, operations },
            });
            setId(r.id);
            setMask(r.mask);
            await show(r.uploadId);
            setMessage(
              `Edit ${r.id}; новая версия ${r.resultVersionId}; ${Number(r.widthMm).toFixed(2)}×${Number(r.heightMm).toFixed(2)} мм; ${r.ppi} PPI`,
            );
          })
        }
      >
        {ui('ui.5eae43f7dd1a')}
      </button>
      <p role="status">{message}</p>
    </section>
  );
}
