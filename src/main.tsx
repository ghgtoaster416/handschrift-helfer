import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AccessGate } from './access/AccessGate';
import App from './App';
import './styles.css';
import { initTheme } from './ui/theme';

initTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AccessGate>
      <App />
    </AccessGate>
  </StrictMode>,
);

// offline support + home-screen app (only in the built version)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
