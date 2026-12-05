/**
 * widget.js entry. Install:  <script async src="https://<dashboard>/widget.js" data-bot-id="bot_…"></script>
 * Also exposes window.__aiw.mount() for the dashboard preview.
 */
import { mountWidget, type MountOptions } from './widget';

const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

function storage(): Storage | null {
  try { const s = window.localStorage; s.setItem('aiw:t', '1'); s.removeItem('aiw:t'); return s; } catch { return null; }
}

declare global {
  interface Window { __aiw?: { mount: (o: Omit<MountOptions, 'apiUrl'> & { apiUrl?: string }) => ReturnType<typeof mountWidget>; loaded?: boolean } }
}

if (!window.__aiw?.loaded) {
  window.__aiw = { loaded: true, mount: (o) => mountWidget({ apiUrl: API_URL, storage: storage(), ...o }) };
  const script = document.currentScript as HTMLScriptElement | null;
  const botId = script?.dataset.botId;
  if (botId && API_URL) {
    const start = () => void mountWidget({ botId, apiUrl: API_URL, storage: storage() });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
}
