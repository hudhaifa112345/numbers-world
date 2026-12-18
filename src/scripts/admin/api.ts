// Calls to /api/admin/* (same origin; the HttpOnly session cookie goes along by itself).
// A 401 means the session ended: back to the sign-in page.

export interface DbNumber {
  id: string; msisdn: string; price: number | null; price_on_request: boolean;
  pattern: 'vip' | 'repeated' | 'sequence' | 'regular'; pattern_override: DbNumber['pattern'] | null;
  status: 'available' | 'reserved' | 'sold' | 'hidden';
  is_featured: boolean; featured_order: number | null; created_at: string; updated_at: string;
}
export interface Settings { whatsapp: string; new_days: number; updated_at: string }
export interface AdminData { numbers: DbNumber[]; settings: Settings | null; email: string | null }

export class ApiError extends Error {}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/admin/${path}`, { credentials: 'same-origin', ...init });
  } catch {
    throw new ApiError('ماكو اتصال. تأكد من الإنترنت وجرّب مرة ثانية.');
  }
  let data: { ok?: boolean; error?: string } & Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401) {
    location.replace('/admin/login');
    throw new ApiError(data.error || 'انتهت الجلسة.');
  }
  if (!res.ok || data.ok === false) throw new ApiError(data.error || 'صار خلل، جرّب مرة ثانية.');
  return data as T;
}

export const get = <T>(path: string) => call<T>(path);
export const post = <T>(path: string, body: unknown) =>
  call<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
