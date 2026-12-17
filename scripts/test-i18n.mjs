import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

for (const lang of ['zh-HK', 'en']) {
  const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom' });
  try {
    globalThis.document = { documentElement: {} };
    globalThis.location = new URL('https://example.org/?estate=kai-yeung&lang=' + lang);
    const { messages } = await server.ssrLoadModule('/src/messages.ts');
    for (const [key, translations] of Object.entries(messages)) {
      assert.match(key, /^[a-z][a-zA-Z0-9]*$/);
      assert.equal(typeof translations[lang], 'string', key);
    }
    const { Shortlist } = await server.ssrLoadModule('/src/components/Shortlist.tsx');
    const { defaults, makeFilter } = await server.ssrLoadModule('/src/selection.ts');
    const { switchLanguage } = await server.ssrLoadModule('/src/i18n.ts');
    const unit = {
      slug: 'kai-yeung', id: 'A2506', block: 'A', floor: 25, unit: 6,
      estate: lang === 'en' ? 'Kai Yeung Court' : '啟陽苑',
      price: 3000000, areaSqft: 300, status: 'available',
    };
    for (const query of ['A2506', 'A座25樓6室', 'Block A 25/F Flat 6']) {
      assert(makeFilter({ ...defaults, query })(unit));
    }
    assert(!makeFilter({ ...defaults, query: 'Flat 7' })(unit));
    const html = renderToStaticMarkup(createElement(Shortlist, {
      units: [unit], saved: [{ key: 'kai-yeung/A2506', category: '後備', note: '私人' }],
    }));
    assert.equal(document.documentElement.lang, lang);
    assert(html.includes(lang === 'en' ? 'Backup' : '後備'));
    assert(html.includes('value="後備" selected'));
    assert(html.includes('私人'));
    assert(html.includes(lang === 'en' ? 'Block A, 25/F, Flat 6' : 'A座 25樓 6室'));
    location.assign = url => {
      assert.equal(url.searchParams.get('estate'), 'kai-yeung');
      assert.equal(url.searchParams.get('lang'), lang === 'en' ? 'zh-HK' : 'en');
    };
    switchLanguage();
    console.log(lang, 'passed');
  } finally {
    await server.close();
  }
}
