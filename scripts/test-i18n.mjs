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
    const { unitType } = await server.ssrLoadModule('/src/unitType.ts');
    const { FilterBar } = await server.ssrLoadModule('/src/components/FilterBar.tsx');
    const { HeaderStats } = await server.ssrLoadModule('/src/components/HeaderStats.tsx');
    const { TopBar } = await server.ssrLoadModule('/src/components/TopBar.tsx');
    const { ProjectDirectory } = await server.ssrLoadModule('/src/components/ProjectDirectory.tsx');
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
      const estateMeta = { slug: 'kai-yeung', schemeId: 'hos2025', name: lang === 'en' ? 'Kai Yeung Court' : '啟陽苑', nameEn: 'Kai Yeung Court', district: lang === 'en' ? 'Kai Tak' : '啟德', address: '', blocks: ['A','B'], totalAvailable: count, totalUnits: 20, totalSelected: 1 };
      const schemeData = { ...statusData, estates: [estateMeta] };
      const header = renderText(HeaderStats, { statusData, unitsData: {}, estateMeta });
      const directory = renderText(ProjectDirectory, {
        schemes: { hos2025: schemeData },
        estatesIndex: schemeData,
        onSelectEstate: () => {},
        onSearchScheme: () => {},
      });
      for (const text of [header, directory]) {
        assert(text.includes(lang === 'en' ? `${count} of 20 flats available` : `尚餘 ${count} / 20 伙`), text);
      }
      assert(header.includes(lang === 'en' ? '1 flat selected' : '已選 1 伙'));
      if (lang === 'en') assert(!/\b(available|selected|sold) +\d/i.test(header + directory));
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
    assert.equal(unitType(657).category, 'threeBed');

    // HKHS 2026 tower/letter formatting, filtering, and scheme switching
    const hkhsUnit = {
      slug: 'hemma-sky', id: '1A-12-A', block: '1A', floor: 12, unit: 1, unitLabel: 'A',
      blockStyle: 'tower', flatStyle: 'letter', schemeId: 'hkhs2026', priceListNo: 1,
      estate: lang === 'en' ? 'Hemma Sky' : '翱然',
      price: 5000000, areaSqft: 430, status: 'available',
    };
    for (const query of ['1A-12-A', '1A12A', '1A座12樓A室', 'Tower 1A 12/F Flat A', 'Flat A, 12/F, Tower 1A', address(hkhsUnit)]) {
      assert(makeFilter({ ...defaults, query })(hkhsUnit), query);
    }
    for (const query of ['Flat B', '1A-13-A', '2A-12-A']) {
      assert(!makeFilter({ ...defaults, query })(hkhsUnit), query);
    }
    assert.equal(queryBlock('Flat A, 12/F, Tower 1A, Hemma Sky'), '1A');
    assert.equal(
      formatAddress({ estate: hkhsUnit.estate, block: '1A', floor: 12, unit: 1, blockStyle: 'tower', flatStyle: 'letter' }),
      lang === 'en' ? 'Flat A, 12/F, Tower 1A, Hemma Sky' : '翱然 1A座 12樓 A室',
    );
    const hkhsMeta = {
      slug: 'hemma-sky', schemeId: 'hkhs2026', name: lang === 'en' ? 'Hemma Sky' : '翱然', nameEn: 'Hemma Sky',
      district: lang === 'en' ? 'Kai Tak' : '啟德', address: '沐禮街3號', blocks: ['1A', '1B', '2A', '2B'],
      blockStyle: 'tower', flatStyle: 'letter', salesStarted: false, totalAvailable: 1800, totalUnits: 1800,
    };
    const hkhsStatus = { lastUpdatedText: '2026年12月17日 價單', totalAvailable: 1800, totalUnits: 1800, quotas: {}, blocks: { '1A': { available: 450, total: 450 } } };
    const hkhsHeader = renderText(HeaderStats, { statusData: hkhsStatus, unitsData: { estate: hkhsMeta.name, priceListNo: 1, priceListDate: '2026-12-17', sourceUrl: 'https://example.org' }, estateMeta: hkhsMeta });
    assert(hkhsHeader.includes(lang === 'en' ? 'HKHS website' : '房協項目網站'), hkhsHeader);
    const schemeMap = {
      hos2025: { lastUpdatedText: '2026年12月16日 19:40', totalAvailable: 100, totalUnits: 200, estates: [{ slug: 'ying-fai', name: lang === 'en' ? 'Ying Fai Court' : '影輝苑', nameEn: 'Ying Fai Court', district: '將軍澳', address: '', blocks: ['A', 'B'], totalAvailable: 100, totalUnits: 200 }] },
      hkhs2026: { ...hkhsStatus, estates: [hkhsMeta] },
    };
    const topBarHtml = renderToStaticMarkup(createElement(TopBar, {
      view: 'plan',
      onChangeView: () => {},
      activeSlug: 'hemma-sky',
      schemes: schemeMap,
      onSelectEstate: () => {},
      savedCount: 3,
    }));
    const topBar = topBarHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert(topBar.includes(lang === 'en' ? 'HK New Homes' : '香港新盤平面圖'), topBar);
    assert(topBar.includes('繁') && topBar.includes('EN'), topBar);
    assert(topBarHtml.includes(lang === 'en' ? 'HKHS 2026' : '房協 2026'), topBarHtml);
    const directoryHkhs = renderText(ProjectDirectory, {
      schemes: schemeMap,
      estatesIndex: { totalAvailable: 1900, totalUnits: 2000, estates: [schemeMap.hos2025.estates[0], hkhsMeta] },
      onSelectEstate: () => {},
      onSearchScheme: () => {},
    });
    assert(directoryHkhs.includes(lang === 'en' ? 'HKHS Subsidised Sale Flats 2026' : '房協資助出售房屋項目 2026'), directoryHkhs);
    assert(directoryHkhs.includes(lang === 'en' ? '4 wings' : '4翼'), directoryHkhs);
    assert(directoryHkhs.includes(lang === 'en' ? 'Price list out' : '價單已出'), directoryHkhs);
    const html = renderToStaticMarkup(createElement(Shortlist, {
      units: [unit], saved: [{ key: 'kai-yeung/A2506', category: '後備', note: '私人' }],
    }));

    // West-sun filter & new Phase 1/2 components SSR smoke test
    const sunNoneUnit = { ...unit, sunlight: { summerAm: 120, summerPm: 0, equinoxPm: 0, winterAm: 90, winterPm: 0, grade: 0 } };
    const sunStrongUnit = { ...unit, sunlight: { summerAm: 0, summerPm: 240, equinoxPm: 180, winterAm: 0, winterPm: 150, grade: 3 } };
    assert(makeFilter({ ...defaults, westSun: 'none' })(sunNoneUnit));
    assert(!makeFilter({ ...defaults, westSun: 'none' })(sunStrongUnit));
    assert(makeFilter({ ...defaults, westSun: 'mildOrLess' })(sunNoneUnit));
    assert(!makeFilter({ ...defaults, westSun: 'mildOrLess' })(sunStrongUnit));

    const { DEFAULT_BUDGET } = await server.ssrLoadModule('/src/finance.ts');
    const { default: BudgetPlanner } = await server.ssrLoadModule('/src/components/BudgetPlanner.tsx');
    const budgetText = renderText(BudgetPlanner, {
      budget: DEFAULT_BUDGET,
      onChangeBudget: () => {},
      estatesIndex: { estates: [schemeMap.hos2025.estates[0], hkhsMeta] },
      units: [sunNoneUnit],
      loadingCatalogue: false,
      onApplyToSearch: () => {},
    });
    assert(budgetText.includes(lang === 'en' ? 'Max affordable price' : '最高可負擔樓價'), budgetText);

    const { NeighbourhoodPanel } = await server.ssrLoadModule('/src/components/NeighbourhoodPanel.tsx');
    const nbrText = renderText(NeighbourhoodPanel, {
      slug: 'kai-yeung',
      pois: {
        slug: 'kai-yeung',
        schoolNet: { primaryCode: '34', districtZh: '九龍城區', districtEn: 'Kowloon City' },
        nearestNoiseRoute: { name: '太子道東', distanceM: 271 },
        items: [{ id: 't0', name: '港鐵宋皇臺站', category: 'transit', lat: 22.3256, lng: 114.1906, distanceM: 310, walkMin: 5 }],
      },
    });
    assert(nbrText.includes(lang === 'en' ? 'Net 34' : '34校網'), nbrText);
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
