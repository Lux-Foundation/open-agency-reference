#!/usr/bin/env node
// Bundle the demo into ONE self-contained HTML file (dist/open-agency-demo.html)
// that runs from disk (file://) with no server and no network. The inline
// script and style are pinned by SHA-256 hashes in the Content-Security-Policy.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const IMPORT_RE = /import\s*\{([^}]*)\}\s*from\s*'([^']+)';/g;
const modules = new Map(); // abs path -> {name, code, exports}
const order = [];

function load(abs) {
  if (modules.has(abs)) return modules.get(abs);
  const src = readFileSync(abs, 'utf8');
  const mod = { name: `__m${modules.size}`, exports: [], code: '' };
  modules.set(abs, mod);
  let code = src.replace(IMPORT_RE, (_, names, spec) => {
    const dep = load(resolve(dirname(abs), spec));
    const binds = names.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/\s+as\s+/, ': '));
    return `const { ${binds.join(', ')} } = ${dep.name};`;
  });
  code = code.replace(/^export (async function|function|class|const|let) (\w+)/gm, (_, kw, name) => {
    mod.exports.push(name);
    return `${kw} ${name}`;
  });
  if (/^\s*(import|export)\s/m.test(code)) throw new Error(`unsupported import/export form in ${relative(root, abs)}`);
  mod.code = `// ---- ${relative(root, abs)}\nconst ${mod.name} = (() => {\n${code}\nreturn { ${mod.exports.join(', ')} };\n})();\n`;
  order.push(mod);
  return mod;
}

load(resolve(root, 'demo/app.js'));
const script = '\n' + order.map((m) => m.code).join('\n');
const style = '\n' + readFileSync(resolve(root, 'demo/style.css'), 'utf8');
const b64 = (s) => createHash('sha256').update(s, 'utf8').digest('base64');

let html = readFileSync(resolve(root, 'demo/index.html'), 'utf8');
const csp = `default-src 'none'; script-src 'sha256-${b64(script)}'; style-src 'sha256-${b64(style)}'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'`;
html = html
  .replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, `<meta http-equiv="Content-Security-Policy" content="${csp}">`)
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${style}</style>`)
  .replace('<script type="module" src="app.js"></script>', () => `<script type="module">${script}</script>`);
if (!html.includes(b64(script))) throw new Error('CSP injection failed');

mkdirSync(resolve(root, 'dist'), { recursive: true });
writeFileSync(resolve(root, 'dist/open-agency-demo.html'), html);
console.log(`wrote dist/open-agency-demo.html (${(html.length / 1024).toFixed(1)} KiB, ${order.length} modules)`);
