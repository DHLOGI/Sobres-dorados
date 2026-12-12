// Genera docs/ (GitHub Pages) reutilizando los estilos y el 3D de public/.
import { appendFileSync, cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs');
const copy = (from, to) => cpSync(path.join(root, from), path.join(out, to));

rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, 'js/views'), { recursive: true });
mkdirSync(path.join(out, 'css'));
copy('demo/index.html', 'index.html');
copy('demo/app.js', 'js/app.js');
for (const f of ['js/dom.js', 'js/card3d.js', 'js/views/landing.js', 'css/styles.css']) copy(`public/${f}`, f);
appendFileSync(path.join(out, 'css/styles.css'),
  '\n.demo-banner { margin:0; padding:6px 12px; text-align:center; background:var(--accent); color:#17130a; font-weight:700; font-size:13px; }\n.tabs.center { justify-content:center; }\n');
writeFileSync(path.join(out, '.nojekyll'), '');
console.log('Demo generada en docs/');
