// Both demos are served below /orchestra-concert/ on GitHub Pages.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../dist/', import.meta.url);
for (const [path, label, other] of [
  ['index.html', 'Canon in D', 'studio/'],
  ['studio/index.html', 'Instrument Studio', ''],
]) {
  const url = new URL(path, root);
  const html = fs.readFileSync(url, 'utf8');
  const nav = html.match(/<nav class="demo-switch".*?<\/nav>/s)?.[0];
  assert.ok(nav, 'Missing demo switcher in ' + path);
  assert.equal(nav.match(/aria-current="page"/g)?.length, 1);
  assert.ok(nav.match(/aria-current="page".*?<\/span>/s)?.[0].includes(label));
  assert.equal(new URL(nav.match(/href="([^"]+)"/)[1], url).href, new URL(other, root).href);
  for (const [, relative] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
    if (relative.startsWith('https://')) continue;
    const asset = new URL(relative, url);
    assert.ok(asset.href.startsWith(root.href) && fs.existsSync(asset), path + ' → ' + relative);
  }
}
console.log('Checked the built demo switcher, styles, scripts and credits');
