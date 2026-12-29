// Folds the built script and styles into one HTML file, for publishing as a single page.
import { readFileSync, writeFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../dist/${path}`, import.meta.url), 'utf8');
let html = read('index.html');
// Replacement functions, so `$` in the bundle is not read as a pattern.
html = html.replace(/<script type="module" crossorigin src="\.\/([^"]+)"><\/script>/, (_, path) =>
  `<script type="module">${read(path).replaceAll('</script', '<\\/script')}</script>`,
);
html = html.replace(/<link rel="stylesheet" crossorigin href="\.\/([^"]+)">/, (_, path) => `<style>${read(path)}</style>`);
if (/(src|href)="\.\/assets\//.test(html)) throw new Error('An asset was left outside the page');
writeFileSync(new URL('../dist/cinderline.html', import.meta.url), html);
console.log(`dist/cinderline.html: ${Buffer.byteLength(html)} bytes`);
