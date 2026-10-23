import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useRef, useState } from 'react';
export function AssetPreview({ uploadId, alt }: { uploadId: string; alt: string }) {
  const [url, setUrl] = useState(''),
    [error, setError] = useState(''),
    generation = useRef(0);
  useEffect(() => {
    generation.current++;
    setUrl('');
    return () => {
      generation.current++;
    };
  }, [uploadId]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  async function show() {
    const token = generation.current;
    try {
      const response = await fetch(`/v1/assets/${uploadId}/download`);
      if (!response.ok) throw new Error('Референс недоступен');
      const blob = await response.blob(),
        next = URL.createObjectURL(blob);
      if (token !== generation.current) {
        URL.revokeObjectURL(next);
        return;
      }
      setUrl(next);
      setError('');
    } catch (e) {
      if (token === generation.current) setError(operatorError(e));
    }
  }
  return (
    <figure>
      {url ? (
        <>
          <img
            src={url}
            alt={alt}
            style={{ maxWidth: 220, maxHeight: 220, imageRendering: 'pixelated' }}
          />
          <button onClick={() => setUrl('')}>{ui('ui.c1b1b3696079')}</button>
        </>
      ) : (
        <button onClick={() => void show()}>
          {ui('ui.657b94a5a234')}
          {alt}
        </button>
      )}
      {error && <p role="status">{error}</p>}
    </figure>
  );
}
