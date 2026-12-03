import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Opening animation: start it once the app has rendered (so it doesn't
// compete with loading), let it play, then fade it out. Tap to skip.
const splash = document.getElementById('splash');
if (splash) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let gone = false;
  let timer;
  const hide = () => {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    splash.classList.add('splash-out');
    setTimeout(() => splash.remove(), 650);
  };
  // Start once the app's start-up work is done (the phone is idle), so every
  // frame of the animation gets drawn.
  const go = () => {
    if (gone || splash.classList.contains('go')) return;
    splash.classList.add('go');
    timer = setTimeout(hide, reduced ? 500 : 2300);
  };
  requestAnimationFrame(() => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 600 });
    else setTimeout(go, 120);
  });
  splash.addEventListener('click', hide, { once: true });
}

// Offline support for field use (production builds only).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
