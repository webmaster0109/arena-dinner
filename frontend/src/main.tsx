import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh() {
    window.dispatchEvent(new Event('pwa:need-refresh'));
  },
  onOfflineReady() {
    window.dispatchEvent(new Event('pwa:offline-ready'));
  },
});

window.__ARENA_UPDATE_SW__ = updateServiceWorker;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
