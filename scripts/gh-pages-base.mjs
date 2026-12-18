// GitHub Pages serves this site under a sub-path (https://<user>.github.io/<repo>/), but every link in the site starts
// at the root ("/numbers", "/fonts/…"). After `astro build`, this puts the sub-path in front of every root link in
// the built files. Run: node scripts/gh-pages-base.mjs dist /numbers-world
// Not needed (and never run) once the site has its own domain on Cloudflare.
import { readdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const [dir = 'dist', base = '/numbers-world'] = process.argv.slice(2);
const TOP = 'n|numbers|search|favorites|about|contact|faq|privacy|og|fonts|bg|brand|img|_astro|admin|api|favicon\\.svg|admin\\.webmanifest|robots\\.txt|sitemap\\.xml|404';
const root = new RegExp(`(?<=[="'\`(\\s,])/(${TOP})(?=[/"'\`?#)\\s,.]|$)`, 'g');
const home = /(?<=href=["'])\/(?=["'])/g;
const TEXT = new Set(['.html', '.js', '.css', '.webmanifest', '.xml', '.txt', '.svg']);

// the dashboard and the API need the Cloudflare worker: on GitHub Pages they could only show a broken screen
for (const gone of ['admin', '_headers', '_redirects']) rmSync(join(dir, gone), { recursive: true, force: true });

let files = 0;
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!TEXT.has(extname(p))) continue;
    const s = readFileSync(p, 'utf8');
    const out = s.replace(root, `${base}/$1`).replace(home, `${base}/`);
    if (out !== s) { writeFileSync(p, out); files++; }
  }
};
walk(dir);
console.log(`gh-pages-base: ${base} added in ${files} files`);
