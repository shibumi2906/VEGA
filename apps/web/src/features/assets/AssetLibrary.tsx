import { useEffect, useState } from 'react';
import { LicenseEditor } from '../rights/LicenseEditor';
interface Resource {
  id: string;
  name: string;
  versionId: string;
  version: number;
  uploadId: string;
  state: string;
  provenance: Record<string, unknown>;
  licenses: {
    id: string;
    version: number;
    terms: Record<string, unknown>;
    evidence_version_id: string | null;
  }[];
}
export function AssetLibrary({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [items, setItems] = useState<Resource[]>([]),
    [status, setStatus] = useState(''),
    [error, setError] = useState(''),
    [search, setSearch] = useState(''),
    [busy, setBusy] = useState(false);
  async function api(path: string, body?: unknown) {
    const r = await fetch(path, {
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
    });
    if (!r.ok) throw new Error('Запрос отклонён: ' + r.status);
    return r.json() as Promise<Record<string, unknown>>;
  }
  async function refresh() {
    const r = await api(
      '/v1/resources?projectId=' + projectId + '&search=' + encodeURIComponent(search),
    );
    setItems(r.items as unknown as Resource[]);
  }
  useEffect(() => {
    let live = true;
    void fetch('/v1/resources?projectId=' + projectId)
      .then(async (r) => {
        if (!r.ok) throw new Error('Нет доступа к библиотеке');
        const data = (await r.json()) as { items: Resource[] };
        if (live) setItems(data.items);
      })
      .catch((e) => {
        if (live) setError(String(e));
      });
    return () => {
      live = false;
    };
  }, [projectId]);
  return (
    <section aria-label="Библиотека файлов">
      <h3>Библиотека файлов</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void refresh().catch((e) => setError(String(e)));
        }}
      >
        <label>
          Поиск ресурсов
          <input value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <button>Найти</button>
      </form>
      <form
        aria-label="Загрузка ресурса"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            d = new FormData(form),
            file = d.get('file') as File,
            assetId = String(d.get('assetId') ?? '');
          if (!file?.size) return;
          setBusy(true);
          setError('');
          void (async () => {
            try {
              setStatus('Подготовка загрузки');
              const hash = Array.from(
                new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())),
                (b) => b.toString(16).padStart(2, '0'),
              ).join('');
              const mime = file.name.endsWith('.txt')
                ? 'text/plain'
                : file.name.endsWith('.png')
                  ? 'image/png'
                  : file.name.endsWith('.mp4')
                    ? 'video/mp4'
                    : file.name.endsWith('.wav')
                      ? 'audio/wav'
                      : 'application/zip';
              const upload = await api('/v1/assets/uploads', {
                projectId,
                filename: file.name,
                mime,
                hash,
                size: file.size,
              });
              await new Promise<void>((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                xhr.open('POST', '/v1/assets/uploads/' + String(upload.id) + '/content');
                xhr.setRequestHeader('content-type', 'application/octet-stream');
                xhr.setRequestHeader('x-csrf-token', csrf);
                xhr.upload.onprogress = (p) =>
                  setStatus('Загрузка ' + Math.round((p.loaded / file.size) * 100) + '%');
                xhr.onerror = () => reject(new Error('Обрыв загрузки'));
                xhr.onload = () =>
                  xhr.status === 200
                    ? resolve()
                    : reject(new Error('Загрузка отклонена: ' + xhr.status));
                xhr.send(file);
              });
              await api('/v1/assets/uploads/' + String(upload.id) + '/finalize', { hash });
              setStatus('Карантин: файл пока нельзя использовать');
              const scan = await api('/v1/assets/uploads/' + String(upload.id) + '/scan', {});
              if (scan.state !== 'clean') {
                setStatus('Файл нельзя использовать: ' + String(scan.state));
                return;
              }
              await api('/v1/resources', {
                uploadId: upload.id,
                name: file.name,
                provenance: { source: 'own-upload', filename: file.name },
                ...(assetId ? { assetId } : {}),
              });
              setStatus('Файл проверен. Укажите основания прав перед выпуском.');
              form.reset();
              await refresh();
            } catch (err) {
              setError(String(err));
            } finally {
              setBusy(false);
            }
          })();
        }}
      >
        <label>
          Собственный файл
          <input name="file" type="file" accept=".txt,.png,.zip,.mp4,.wav" required />
        </label>
        <label>
          Версия ресурса
          <select name="assetId">
            <option value="">Новый ресурс</option>
            {[...new Map(items.map((x) => [x.id, x])).values()].map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <button disabled={busy}>Загрузить ресурс</button>
      </form>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      <ul>
        {items.map((item) => (
          <li key={item.versionId}>
            <article>
              <h4>
                {item.name} — версия {item.version}
              </h4>
              <p>Источник: {JSON.stringify(item.provenance)}</p>
              <p>
                {item.licenses.length
                  ? 'Основания прав сохранены'
                  : 'Права неизвестны — выпуск заблокирован'}
              </p>
              {item.licenses.map((l) => (
                <p key={l.id}>
                  Права, версия {l.version}: {JSON.stringify(l.terms)}
                  {l.evidence_version_id && ' • Подтверждение: ' + l.evidence_version_id}
                </p>
              ))}
              {item.state === 'clean' ? (
                <a href={'/v1/assets/' + item.uploadId + '/download'}>Скачать {item.name}</a>
              ) : (
                <p>Файл недоступен: {item.state}</p>
              )}
              <LicenseEditor
                versionId={item.versionId}
                csrf={csrf}
                evidence={items}
                onSaved={refresh}
              />
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}
