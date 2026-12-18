import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import { english, language } from './i18n';
const society = new URLSearchParams(location.search).get('scheme') === 'hkhs2026';
const App = society ? lazy(() => import('./HousingSociety')) : lazy(() => import('./App'));
if (society) document.title = english ? 'HKHS 2026' : '房協資助出售房屋 2026';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <nav className="flex justify-center gap-2 py-2 text-sm font-semibold">
      {[english ? 'HOS 2025' : '房委會 居屋 2025', english ? 'HKHS 2026' : '房協 2026'].map((name,i) =>
        <a key={name} aria-current={Boolean(i) === society ? 'page' : undefined}
          className="rounded-full px-4 py-2 aria-[current=page]:bg-teal-800 aria-[current=page]:text-white"
          href={Boolean(i) === society ? location.href : '?lang='+language+(i ? '&scheme=hkhs2026' : '')}>{name}</a>)}
    </nav>
    <Suspense fallback="…"><App /></Suspense>
  </StrictMode>,
);
