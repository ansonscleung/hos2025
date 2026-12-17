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
    const { switchLanguage, formatAddress, flatCount, statusCount, t } = await server.ssrLoadModule('/src/i18n.ts');
    const { FilterBar } = await server.ssrLoadModule('/src/components/FilterBar.tsx');
    const { HeaderStats } = await server.ssrLoadModule('/src/components/HeaderStats.tsx');
    const { EstateSwitcher } = await server.ssrLoadModule('/src/components/EstateSwitcher.tsx');
    const renderText = (Component, props) =>
      renderToStaticMarkup(createElement(Component, props)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    for (const count of [0, 1, 12]) {
      for (const key of ['available', 'selected', 'sold']) {
        const expected = lang === 'en' ? `${count} of 20 ${key}` : `${t(key)} ${count}/20`;
        assert.equal(statusCount(t(key), count, 20), expected);
      }
      const statusData = {
        lastUpdatedText: '2026年12月16日 19:40', totalAvailable: count, totalUnits: 20, quotas: { 一人申請者: 3 },
        blocks: { A: { available: count, total: 20 } },
      };
      const tabs = renderText(FilterBar, {
        blocks: ['A'], activeBlock: 'A', floorplanMode: 'heatmap', availableFloors: [],
        selectedUnitStack: null, filters: defaults, statusData,
      });
      assert(tabs.includes(lang === 'en' ? `${count} available ${count} of 20 available` : `餘 ${count} 餘 ${count}/20`), tabs);
      const estateMeta = { slug: 'kai-yeung', blocks: ['A','B'], totalAvailable: count, totalSelected: 1 };
      const header = renderText(HeaderStats, { statusData, unitsData: {}, estateMeta });
      const courts = renderText(EstateSwitcher, { estatesIndex: { ...statusData, estates: [estateMeta] } });
      for (const text of [header, courts]) {
        assert(text.includes(lang === 'en' ? `${count} of 20 flats available` : `尚餘 ${count} / 20 伙`), text);
      }
      assert(header.includes(lang === 'en' ? '1 flat selected' : '已選 1 伙'));
      if (lang === 'en') assert(!/\b(available|selected|sold) +\d/i.test(header + courts));
    }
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
