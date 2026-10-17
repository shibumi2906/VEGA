import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Application root is missing');

createRoot(root).render(
  <StrictMode>
    <main>
      <p className="brand">VEGA</p>
      <h1>Среда разработки готова</h1>
      <p>Функции платформы будут появляться по мере реализации этапов.</p>
    </main>
  </StrictMode>,
);
