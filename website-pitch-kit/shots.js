// Save phone and desktop pictures of a built page.
// Usage: node shots.js out/index.html out/shots     (needs Playwright)
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

(async () => {
  const [page_, folder] = process.argv.slice(2);
  if (!folder) { console.error('Usage: node shots.js page.html out-folder'); process.exit(1); }
  const browser = await chromium.launch();
  try {
    for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]]) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
      await page.goto(pathToFileURL(path.resolve(page_)).href);
      await page.screenshot({ path: path.join(folder, `${name}.png`) });
      console.log(`Wrote ${path.join(folder, name)}.png`);
    }
  } finally { await browser.close(); }
})();
