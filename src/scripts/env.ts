// Device capability flags shared by every effect.
type NavExtra = Navigator & { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string; downlink?: number } };
const nav = navigator as NavExtra;

export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const touch = matchMedia('(hover: none)').matches;

/** slow connection: data saver, 2g/3g, or under ~5 Mbps measured → no background videos, no 3D download */
/** ?hq in the address forces the full experience (for checking the 3D / video on a slow line) */
const forceHQ = new URLSearchParams(location.search).has('hq');
export const slowNet = !forceHQ && (
  !!nav.connection?.saveData ||
  /(^|-)?(2g|3g)$/.test(nav.connection?.effectiveType ?? '') ||
  (nav.connection?.downlink != null && nav.connection.downlink < 5));

/** lite mode: weak phone, data saver or slow network → static images instead of WebGL / video scrub */
export const lite =
  reduced || slowNet ||
  !!nav.connection?.saveData ||
  /(^|-)2g$/.test(nav.connection?.effectiveType ?? '') ||
  ((nav.deviceMemory ?? 8) <= 2) ||
  ((nav.hardwareConcurrency ?? 8) <= 2);

/** run after first paint, when the main thread is free */
export function onIdle(fn: () => void, delay = 0) {
  const go = () => setTimeout(() => {
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: object) => void }).requestIdleCallback;
    ric ? ric(fn, { timeout: 2500 }) : fn();
  }, delay);
  if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
}
