import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Opening animation: let it play, then fade it out (tap to skip).
const splash = document.getElementById('splash');
if (splash) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let gone = false;
  const hide = () => {
    if (gone) return;
    gone = true;
    splash.classList.add('splash-out');
    setTimeout(() => splash.remove(), 520);
  };
  const timer = setTimeout(hide, reduced ? 500 : 2100);
  splash.addEventListener('click', () => { clearTimeout(timer); hide(); }, { once: true });
}

// Offline support for field use (production builds only).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
