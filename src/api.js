// In the packaged app, window.api is provided by the Electron preload script.
// In `npm run dev:web` (plain browser) we fall back to the dev bridge on loopback.
const DEV_BRIDGE = 'http://127.0.0.1:5174/invoke';

export async function invoke(ch, payload = {}) {
  let r;
  if (window.api) {
    r = await window.api.invoke(ch, payload);
  } else {
    try {
      const res = await fetch(DEV_BRIDGE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ch, payload }) });
      r = await res.json();
    } catch {
      throw new Error('Dev bridge is not running. Start it with: npm run dev:web');
    }
  }
  if (!r.ok) throw new Error(r.error || 'Something went wrong');
  return r.data;
}
