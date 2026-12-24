import { createRoot } from 'react-dom/client';
import '@fontsource-variable/readex-pro/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import './ui/style.css';
import { App } from './ui/App';

// Another site must not be able to show the vault inside a frame.
if (window.top === window.self) {
  createRoot(document.getElementById('root')!).render(<App />);
  if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js');
}
