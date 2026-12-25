/** Nobody has touched the page for this long, so stop asking. */
const IDLE_MS = 10 * 60_000;

let touched = 0;
let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  touched = Date.now();
  for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel']) window.addEventListener(e, () => (touched = Date.now()), { passive: true, capture: true });
}

/**
 * Refresh every `ms`, but only while someone is looking. A database that sleeps when idle (Neon) would
 * otherwise be kept awake all night by one forgotten tab. Coming back refreshes within a second.
 */
export function poll(refresh: () => unknown, ms: number): () => void {
  watch();
  let last = Date.now();
  const t = setInterval(() => {
    if (document.visibilityState !== 'visible' || Date.now() - touched > IDLE_MS || Date.now() - last < ms) return;
    last = Date.now();
    void refresh();
  }, 1_000);
  return () => clearInterval(t);
}
