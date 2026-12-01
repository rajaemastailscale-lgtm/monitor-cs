// New version on the server → reload the page by itself.
// The CS app and the customer tablet (Android WebView) stay open for days, so a deploy would otherwise
// only show after someone closes and reopens the app. The page compares its own bundle
// (/assets/index-<hash>.js) with the one the server's index page names now — every 5 minutes, when
// the app comes back to the screen, and when the network returns — and reloads when they differ.
// Never in the middle of work: only after a minute without taps or keys, and not while a text field
// has focus (a form being filled, a signature being drawn). All state lives on the server, so a
// reload just reconnects.

const CHECK_MS = 5 * 60_000;
const IDLE_MS = 60_000;

const bundleOf = (html: string) => /\/assets\/index-[\w-]+\.js/.exec(html)?.[0] ?? null;

export function startAutoUpdate() {
  const mine = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')]
    .map((s) => new URL(s.src, location.href).pathname)
    .find((p) => /^\/assets\/index-[\w-]+\.js$/.test(p));
  if (!mine) return; // dev server (vite) — nothing to compare

  let lastInput = Date.now();
  let pending = false;
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, () => (lastInput = Date.now()), { passive: true, capture: true });

  const busy = () => {
    const a = document.activeElement as HTMLElement | null;
    const typing = !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
    return typing || Date.now() - lastInput < IDLE_MS;
  };
  const tryReload = () => {
    if (pending && (document.visibilityState === 'hidden' || !busy())) location.reload();
  };
  const check = async () => {
    try {
      const res = await fetch('/', { cache: 'no-store', headers: { accept: 'text/html' } });
      if (!res.ok) return;
      const theirs = bundleOf(await res.text());
      if (theirs && theirs !== mine) pending = true;
    } catch {
      return; // offline: try again later
    }
    tryReload();
  };

  setInterval(check, CHECK_MS);
  setInterval(tryReload, 15_000); // a found update waits for a quiet moment
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void check());
  window.addEventListener('online', () => void check());
  setTimeout(check, 20_000);
}
