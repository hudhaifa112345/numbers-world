// "Is the public site updated yet?" After each save the worker starts a rebuild (GitHub Actions). This pill in
// the top bar shows it: يتحدث… → محدَّث. If the automatic update is not switched on yet, it stays hidden.
import { get } from './api';
import { toast } from './ui';

interface Run { status: string; conclusion: string | null; at: string }
const pill = document.querySelector<HTMLElement>('[data-live]')!;
const text = pill.querySelector<HTMLElement>('[data-live-text]')!;
let enabled = false;
let savedAt = 0;
let timer: number | undefined;

function show(state: 'ok' | 'busy' | 'bad') {
  pill.hidden = false;
  pill.classList.toggle('is-busy', state === 'busy');
  pill.classList.toggle('is-bad', state === 'bad');
  text.textContent = state === 'busy' ? 'الموقع يتحدث…' : state === 'bad' ? 'التحديث تعطّل' : 'الموقع محدَّث';
  pill.title = state === 'bad' ? 'آخر تحديث للموقع ما كمل. التعديلات محفوظة؛ بلّغ حذيفة.' : '';
}

async function check() {
  try {
    const { deploy } = await get<{ deploy: Run | null }>('deploy');
    if (!deploy) { enabled = false; pill.hidden = true; return; }
    enabled = true;
    const fresh = Date.parse(deploy.at) >= savedAt - 5000;
    if (deploy.status !== 'completed' || (savedAt && !fresh)) { show('busy'); schedule(15000); return; }
    show(deploy.conclusion === 'success' ? 'ok' : deploy.conclusion === 'cancelled' ? 'busy' : 'bad');
    if (deploy.conclusion === 'cancelled') schedule(15000);
    else savedAt = 0;
  } catch { /* the pill is a nicety; ignore */ }
}
function schedule(ms: number) { clearTimeout(timer); timer = window.setTimeout(check, ms); }

export const liveEnabled = () => enabled;
/** call after every successful save */
export function changed() {
  savedAt = Date.now();
  if (!enabled) return;
  show('busy');
  schedule(12000);
}
export function startLive() { check(); }

/** the green "saved" message after a change, saying when the public site will show it */
export function saved(what = 'انحفظ') {
  changed();
  toast(enabled ? `${what} ✓ الموقع يتحدث خلال دقيقتين تقريباً.` : `${what} ✓`);
}
