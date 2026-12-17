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
    const { defaults, makeFilter, queryBlock, address } = await server.ssrLoadModule('/src/selection.ts');
    const { switchLanguage, formatAddress, flatCount } = await server.ssrLoadModule('/src/i18n.ts');
    const unit = {
      slug: 'kai-yeung', id: 'A2506', block: 'A', floor: 25, unit: 6,
      estate: lang === 'en' ? 'Kai Yeung Court' : '啟陽苑',
      price: 3000000, areaSqft: 300, status: 'available',
    };
    for (const query of ['A2506', 'A座25樓6室', 'Block A 25/F Flat 6', 'Flat 6, 25/F, Block A', address(unit)]) {
      assert(makeFilter({ ...defaults, query })(unit));
    }
    for (const query of ['Flat 7', 'Flat 6, 24/F, Block A', 'Flat 6, 25/F, Block B']) {
      assert(!makeFilter({ ...defaults, query })(unit));
    }
    assert.equal(queryBlock('Flat 6, 25/F, Block A, Kai Yeung Court'), 'A');
    assert.equal(formatAddress({ unit: 6, block: 'A' }), lang === 'en' ? 'Flat 6, Block A' : 'A座 6室');
    assert.equal(formatAddress({ unit: 6, floor: 25 }), lang === 'en' ? 'Flat 6, 25/F' : '25樓 6室');
    assert.equal(flatCount(1), lang === 'en' ? '1 flat' : '1 伙');
    assert.equal(flatCount(0), lang === 'en' ? '0 flats' : '0 伙');
    const html = renderToStaticMarkup(createElement(Shortlist, {
      units: [unit], saved: [{ key: 'kai-yeung/A2506', category: '後備', note: '私人' }],
    }));
    assert.equal(document.documentElement.lang, lang);
    assert(html.includes(lang === 'en' ? 'Backup' : '後備'));
    assert(html.includes('value="後備" selected'));
    assert(html.includes('私人'));
    assert(html.includes(lang === 'en' ? 'Flat 6, 25/F, Block A, Kai Yeung Court' : '啟陽苑 A座 25樓 6室'));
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
