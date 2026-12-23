import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/plus-jakarta-sans';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
      if (registration?.active && !registration.installing) {
        // Check on entry even when another tab keeps the worker alive.
        void registration.update().catch(() => { /* Offline, keep the installed version. */ });
      }
    },
    onNeedReload() {
      // Navigations already fetch fresh HTML. Never reload someone else's open project.
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
