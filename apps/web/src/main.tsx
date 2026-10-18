import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
const Router = lazy(async () => ({ default: (await import('./app/router')).Router }));
const Prototype = lazy(async () => ({ default: (await import('./Prototype')).Prototype }));
const Collaboration = lazy(async () => ({
  default: (await import('../../../prototype/collaboration/Collaboration')).Collaboration,
}));

const root = document.getElementById('root');
if (!root) throw new Error('Application root is missing');

createRoot(root).render(
  <StrictMode>
    <Suspense fallback={<p role="status">Загрузка VEGA…</p>}>
      {new URLSearchParams(location.search).get('prototype') === 'collaboration' ? (
        <Collaboration />
      ) : new URLSearchParams(location.search).get('prototype') === 'studio' ? (
        <Prototype />
      ) : (
        <Router />
      )}
    </Suspense>
  </StrictMode>,
);
