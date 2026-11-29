// After the build: drop any design-kit demo pages, demo photographs and parts this site does not use, so only what
// the pages load is deployed. The repository keeps only those parts already; this guards a kit copied in whole again.
import fs from 'node:fs';
import path from 'node:path';

const assets = path.resolve(import.meta.dirname, '..', 'dist', 'assets');
const dropDirs = ['photos', 'objects', 'scenes', 'layout/img', 'icons/demo'];
for (const d of dropDirs) fs.rmSync(path.join(assets, d), { recursive: true, force: true });
let removed = 0;
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f), st = fs.statSync(p);
    if (st.isDirectory()) { if (f === '_demo' || f === '_lab') { fs.rmSync(p, { recursive: true }); removed++; } else walk(p); }
    else if (/\.(html|md|mjs)$/.test(f) && !/^(fx|moments|lib|mount|diagram|system|motion|layout|backgrounds|ui|icon|auto|kit)\./.test(f)) { fs.rmSync(p); removed++; }
  }
})(assets);
console.log(`prune: removed ${dropDirs.length} kit folders and ${removed} demo files from dist/assets`);
