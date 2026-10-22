import { useEffect, useRef, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
export function VisualVariants({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [loadedId, setLoadedId] = useState(''),
    request = useRef(0);
  const base = `/v1/projects/${projectId}/visual/proposals`,
    [source, setSource] = useState(''),
    [bible, setBible] = useState(''),
    [mask, setMask] = useState(''),
    [seed, setSeed] = useState(1),
    [id, setId] = useState(''),
    [message, setMessage] = useState(''),
    [review, setReview] = useState({
      identity: 'uncertain',
      space: 'uncertain',
      style: 'uncertain',
      notes: '',
    }),
    [metadata, setMetadata] = useState(''),
    [preview, setPreview] = useState('');
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  function clearView() {
    request.current++;
    setLoadedId('');
    setPreview('');
    setMetadata('');
    setReview({ identity: 'uncertain', space: 'uncertain', style: 'uncertain', notes: '' });
  }
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
    }
  }
  return (
    <section aria-label="Варианты изображения">
      <h2>Fake предложения изображений</h2>
      <p>Внешность, пространство и стиль требуют ручной проверки.</p>
      <label>
        Approved bible version
        <input value={bible} onChange={(e) => setBible(e.target.value)} />
      </label>
      <label>
        Source asset version
        <input value={source} onChange={(e) => setSource(e.target.value)} />
      </label>
      <label>
        Mask edit ID
        <input value={mask} onChange={(e) => setMask(e.target.value)} />
      </label>
      <label>
        Seed
        <input type="number" min="0" value={seed} onChange={(e) => setSeed(+e.target.value)} />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            const quote = await textRequest(`/v1/projects/${projectId}/ai/quotes`, csrf, {
              routeId: 'image.variant-fake-1',
              capability: 'image.variant',
              maxUnits: 1,
            });
            const r = await textRequest(base, csrf, {
              key: crypto.randomUUID(),
              sourceVersionId: source,
              bibleVersionId: bible,
              maskEditId: mask || null,
              quoteId: quote.id,
              seed,
            });
            setId(r.id);
            clearView();
            setMessage(`Fake job ${r.id}`);
          })
        }
      >
        Создать Fake вариант
      </button>
      <label>
        Proposal job ID
        <input
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            clearView();
          }}
        />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            const token = ++request.current,
              requestedId = id;
            const r = await textRequest(base + '/' + id, csrf);
            if (token !== request.current) return;
            let image: Blob | null = null;
            if (r.edit_id) {
              const edit = await textRequest(
                `/v1/projects/${projectId}/visual/edits/${r.edit_id}`,
                csrf,
              );
              const response = await fetch(`/v1/assets/${edit.uploadId}/download`);
              if (!response.ok) throw new Error('Изображение недоступно');
              image = await response.blob();
            }
            if (token !== request.current) return;
            setMetadata(
              JSON.stringify({
                result: r.job.result ?? { state: r.job.state },
                source: r.request.input.sourceVersionId,
                bible: r.request.input.bibleVersionId,
                mask: r.request.input.maskEditId,
              }),
            );
            setReview({ identity: 'uncertain', space: 'uncertain', style: 'uncertain', notes: '' });
            setPreview(image ? URL.createObjectURL(image) : '');
            setLoadedId(r.result_version_id && r.decision === 'pending' ? requestedId : '');
          })
        }
      >
        Открыть вариант
      </button>
      {preview && (
        <img
          src={preview}
          alt="Предлагаемый Fake вариант"
          style={{ width: 240, imageRendering: 'pixelated' }}
        />
      )}
      <p>{metadata}</p>
      {(['identity', 'space', 'style'] as const).map((k) => (
        <label key={k}>
          {k}
          <select
            aria-label={`Continuity ${k}`}
            value={review[k]}
            onChange={(e) => setReview({ ...review, [k]: e.target.value })}
          >
            {['uncertain', 'confirmed', 'rejected'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      ))}
      <label>
        Комментарий review
        <textarea
          aria-label="Комментарий review"
          value={review.notes}
          onChange={(e) => setReview({ ...review, notes: e.target.value })}
        />
      </label>
      {['accepted', 'rejected'].map((decision) => (
        <button
          key={decision}
          disabled={
            loadedId !== id ||
            !review.notes.trim() ||
            (decision === 'accepted' &&
              [review.identity, review.space, review.style].some((v) => v !== 'confirmed'))
          }
          onClick={() =>
            void run(async () => {
              await textRequest(base + '/' + id + '/decision', csrf, { decision, ...review });
              setLoadedId('');
              setMessage(`Review: ${decision}`);
            })
          }
        >
          {decision === 'accepted' ? 'Принять проверенный вариант' : 'Отклонить вариант'}
        </button>
      ))}
      <p role="status">{message}</p>
    </section>
  );
}
