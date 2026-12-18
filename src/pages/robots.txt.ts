// robots.txt follows SITE_LIVE in src/lib/seo.ts: open (except the dashboard and the API) with the sitemap, or all closed.
import type { APIRoute } from 'astro';
import { SITE_LIVE } from '../lib/seo';

export const GET: APIRoute = ({ site }) => {
  const body = SITE_LIVE
    ? `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${new URL('/sitemap.xml', site).href}\n`
    : '# Closed to search engines (SITE_LIVE in src/lib/seo.ts)\nUser-agent: *\nDisallow: /\n';
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
