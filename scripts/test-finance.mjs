import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false },
  appType: 'custom',
});

try {
  const {
    DEFAULT_BUDGET,
    calcPurchaseBreakdown,
    calcStampDuty,
    maxLtvForPrice,
    solveMaxAffordablePrice,
  } = await server.ssrLoadModule('/src/finance.ts');

  // 1. 2025/26 Ad Valorem Stamp Duty (Scale 2) boundaries
  assert.equal(calcStampDuty(0), 0);
  assert.equal(calcStampDuty(2_500_000), 100);
  assert.equal(calcStampDuty(3_999_999), 100);
  assert.equal(calcStampDuty(4_000_000), 100);
  assert.equal(calcStampDuty(4_000_001), 101);
  assert.equal(calcStampDuty(4_323_780), 64_856);
  assert.equal(calcStampDuty(4_500_000), 67_500);
  assert.equal(calcStampDuty(4_935_480), 111_048);
  assert.equal(calcStampDuty(6_000_000), 135_000);
  assert.equal(calcStampDuty(6_642_860), 199_286);
  assert.equal(calcStampDuty(9_000_000), 270_000);
  assert.equal(calcStampDuty(10_080_000), 378_000);
  assert.equal(calcStampDuty(20_000_000), 750_000);
  assert.equal(calcStampDuty(25_000_000), 1_062_500);

  // 2. Max LTV rules across buyer profiles
  assert.equal(maxLtvForPrice(5_000_000, 'hosGreen', true), 95);
  assert.equal(maxLtvForPrice(5_000_000, 'hosWhite', true), 90);
  assert.equal(maxLtvForPrice(5_000_000, 'hkhs', true), 90);
  assert.equal(maxLtvForPrice(5_000_000, 'private', false), 70);
  assert.equal(maxLtvForPrice(8_000_000, 'private', true), 90);
  assert.equal(maxLtvForPrice(10_000_000, 'private', true), 90);
  assert(Math.abs(maxLtvForPrice(10_500_000, 'private', true) - (9_000_000 / 10_500_000) * 100) < 1e-6);
  assert.equal(maxLtvForPrice(12_000_000, 'private', true), 80);
  assert(Math.abs(maxLtvForPrice(16_000_000, 'private', true) - (12_000_000 / 16_000_000) * 100) < 1e-6);
  assert.equal(maxLtvForPrice(20_000_000, 'private', true), 70);

  // 3. Reverse affordability solver consistency across all profiles
  const cases = [
    { ...DEFAULT_BUDGET, profile: 'hosGreen', ltvPct: 95, cashOnHand: 350_000, monthlyIncome: 45_000 },
    { ...DEFAULT_BUDGET, profile: 'hosWhite', ltvPct: 90, cashOnHand: 600_000, monthlyIncome: 55_000 },
    { ...DEFAULT_BUDGET, profile: 'hkhs', ltvPct: 90, cashOnHand: 800_000, monthlyIncome: 50_000 },
    { ...DEFAULT_BUDGET, profile: 'private', ltvPct: 90, cashOnHand: 1_200_000, monthlyIncome: 75_000, useMip: true, financeMip: true },
    { ...DEFAULT_BUDGET, profile: 'private', ltvPct: 90, cashOnHand: 1_200_000, monthlyIncome: 75_000, useMip: true, financeMip: false },
  ];

  for (const cfg of cases) {
    const res = solveMaxAffordablePrice(cfg);
    assert(res.maxPrice > 0, `expected positive maxPrice for ${cfg.profile}`);
    const atMax = calcPurchaseBreakdown(res.maxPrice, 400, cfg);
    assert(atMax.canAffordCash, `cash exceeded at maxPrice for ${cfg.profile}: ${atMax.upfrontCash} > ${cfg.cashOnHand}`);
    assert(atMax.canAffordIncome, `income exceeded at maxPrice for ${cfg.profile}: ${atMax.dsrPct} > ${cfg.maxDsrPct}`);
    const over = calcPurchaseBreakdown(res.maxPrice + 5_000, 400, cfg);
    assert(!over.canAffordCash || !over.canAffordIncome, `expected constraint breach above maxPrice for ${cfg.profile}`);
  }

  console.log('finance tests passed:', cases.length, 'profiles verified');

  // 4. Floorplan scale estimation across all 7 estates
  const { estimateBlockPxPerMetre, formatMetresAndFeet } = await server.ssrLoadModule('/src/floorplanScale.ts');
  assert.equal(formatMetresAndFeet(0), `0.00m (0'0")`);
  assert.equal(formatMetresAndFeet(2.44), `2.44m (8'0")`);
  const estates = ['kai-yeung', 'wui-hei', 'ying-fai', 'long-fung', 'yu-fung', 'hemma-sky', 'hemma-sapphire'];
  let blocksChecked = 0;
  for (const slug of estates) {
    const unitsData = JSON.parse(fs.readFileSync(`public/data/estates/${slug}/units.json`, 'utf8'));
    const fpCoords = JSON.parse(fs.readFileSync(`public/data/estates/${slug}/floorplan_coords.json`, 'utf8'));
    for (const [blk, cfg] of Object.entries(fpCoords.blocks)) {
      const blkUnits = unitsData.units.filter((u) => u.block === blk);
      const res = estimateBlockPxPerMetre(cfg, blkUnits);
      assert(res.pxPerMetre >= 10 && res.pxPerMetre <= 60, `${slug} ${blk} out of range: ${res.pxPerMetre}`);
      assert(res.sampleCount > 0, `${slug} ${blk} expected sampleCount > 0`);
      blocksChecked++;
    }
  }
  console.log('floorplanScale tests passed:', blocksChecked, 'blocks verified');
} finally {
  await server.close();
}
