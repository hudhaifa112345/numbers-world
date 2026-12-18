// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

// Every page is static, the dashboard too: /admin's HTML is only handed out by the worker after it has checked the
// admin session (worker/admin/pages.js), and its data comes from /api/admin/* (worker/admin/api.js).
export default defineConfig({
  site: 'https://new-site.invalid', // TODO: new site's domain
  trailingSlash: 'never',
  devToolbar: { enabled: false },
  build: { inlineStylesheets: 'always' },
  vite: {
    plugins: [tailwindcss()],
    build: {
      // the /admin pages run under a CSP that allows scripts from this site only (no inline code), so their small
      // scripts must stay separate files; everything else keeps Vite's default (inline under 4KB)
      assetsInlineLimit: (file) => (/(^|\/)(login|reset)\.astro_astro_type_script/.test(file) ? false : undefined),
    },
  },
});
