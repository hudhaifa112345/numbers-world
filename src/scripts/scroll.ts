// One scroll clock for the whole site. Native scrolling everywhere (27 Nov: the smoothed wheel felt laggy on
// weak computers and slow connections); effects run at most once per frame on the scroll event.


/** run fn on every scroll frame (and once now) */
export function onScroll(fn: () => void) {
  let queued = false;
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; fn(); }); } }, { passive: true });
  fn();
}
