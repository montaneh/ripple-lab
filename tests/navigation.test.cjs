'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const root = new URL('https://example.org/ripple-lab/');
const routes = ['', 'next/', 'agent/', 'sea/'];
const labels = ['自由实验', '下一拍', '汐 · 声音伙伴', '声音之海'];
const read = (file) => readFileSync(resolve(__dirname, '..', file), 'utf8');

for (const [i, path] of routes.entries()) {
  test(
    labels[i] + ' links to all sibling instruments in the same tab under a project subpath',
    () => {
      const html = read(path + 'index.html');
      const nav = html.match(/<nav[^>]*data-labs[^>]*>([\s\S]*?)<\/nav>/)[1];
      const items = [...nav.matchAll(/<(a|span)\b([^>]*)>([^<]+)<\/\1>/g)];
      assert.deepEqual(
        items.map((item) => item[3]),
        labels,
      );
      const page = new URL(path, root);
      items.forEach(([, tag, attrs], idx) => {
        if (idx === i) {
          assert.match(attrs, /aria-current="page"/);
          assert.equal(tag, 'span');
        } else {
          assert.equal(tag, 'a');
          assert.doesNotMatch(attrs, /target=|aria-current/);
          const href = attrs.match(/href="([^"]+)"/)[1];
          assert.equal(new URL(href, page).href, new URL(routes[idx], root).href);
        }
      });
      const modulePath = html.match(/<script src="([^"]*src\/labs\.js\?v=\d+)"/)[1];
      assert.equal(new URL(modulePath, page).href, new URL('src/labs.js?v=4', root).href);
    },
  );
}
