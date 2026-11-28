// After the build: every inline <script> in dist/ must be allowed by its SHA-256 hash in the Content-Security-Policy
// of vercel.json. Fails the build when one is missing; `npm run csp` (--write) puts the current hashes in.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const htmls = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.html')) htmls.push(p); } })(dist);
const hashes = new Set();
for (const f of htmls) {
  const html = fs.readFileSync(f, 'utf8');
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/(?:ld\+)?json")[^>]*>([\s\S]*?)<\/script>/g)) {
    if (m[1].trim()) hashes.add(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  }
}
const vjPath = path.join(root, 'vercel.json');
const vj = JSON.parse(fs.readFileSync(vjPath, 'utf8'));
const csp = vj.headers[0].headers.find((h) => h.key === 'Content-Security-Policy');
const missing = [...hashes].filter((h) => !csp.value.includes(h));
if (process.argv.includes('--write')) {
  csp.value = csp.value.replace(/script-src [^;]*/, `script-src 'self' 'wasm-unsafe-eval' ${[...hashes].sort().join(' ')} https://apis.google.com`);
  fs.writeFileSync(vjPath, JSON.stringify(vj, null, 2) + '\n');
  console.log(`csp: ${hashes.size} inline script hashes written to vercel.json`);
} else if (missing.length) {
  console.error(`csp: ${missing.length} inline script(s) are not in vercel.json's Content-Security-Policy. Run: npm run csp\n${missing.join('\n')}`);
  process.exit(1);
} else console.log(`csp: ${hashes.size} inline scripts, all allowed by hash`);
