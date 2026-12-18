// sitemap.xml (contract item 15): every public page, every price-range page, every number page.
// Not listed: /favorites (personal, on the visitor's device), /404, /admin.
import type { APIRoute } from 'astro';
import { all, BANDS } from '../lib/numbers';

export const GET: APIRoute = ({ site }) => {
  const paths = [
    '/', '/numbers', '/search', '/about', '/contact', '/faq', '/privacy',
    ...BANDS.map((b) => `/numbers/${b.key}`),
    ...all.map((n) => `/n/${n.msisdn}`),
  ];
  const urls = paths.map((p) => `<url><loc>${new URL(p, site).href.replace(/\/$/, p === '/' ? '/' : '')}</loc></url>`).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
