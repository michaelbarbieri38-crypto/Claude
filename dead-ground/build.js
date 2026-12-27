#!/usr/bin/env node
// Packs the game into one self-contained HTML file: dist/index.html
const fs = require('fs');
const path = require('path');

const root = __dirname;
const files = [
  ...['rng', 'data', 'map', 'path', 'sim', 'combat', 'ai'].map((f) => `src/sim/${f}.js`),
  ...['render', 'audio', 'input', 'tutorial', 'main'].map((f) => `src/ui/${f}.js`),
];
const bundle = files.map((f) => `// ---- ${f}\n${fs.readFileSync(path.join(root, f), 'utf8')}`).join('\n');
if (bundle.includes('</script')) throw new Error('A source file contains "</script", which would break the page.');
const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8').replace('/*__BUNDLE__*/', () => bundle);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/index.html'), html);
console.log(`dist/index.html ${(html.length / 1024).toFixed(0)} KB`);
