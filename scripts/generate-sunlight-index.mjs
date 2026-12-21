import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const ROOT = process.cwd();
const STEP_MIN = 15;
const DATES = {
  summer: '2026-06-21',
  equinox: '2026-03-20',
  winter: '2026-12-21',
};
const RAD = Math.PI / 180;

// Exact projection parameters matching src/mapProjection.ts (Leaflet-free)
const MAP_SCALES = {
  'kai-yeung': 4.76,
  'wui-hei': 5.6,
  'ying-fai': 4.05,
  'long-fung': 3.436,
  'yu-fung': 4.05,
  'hemma-sky': 5.049,
  'hemma-sapphire': 4.012,
};

const CENTRES = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/sceneCentres.json'), 'utf8'));
const TRANSFORMS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/estateTransforms.json'), 'utf8'));

// Exact centre used by mapProjection.ts for each estate
const MAP_CENTRES = {
  ...CENTRES,
  'hemma-sky': [22.327863, 114.19536],
  'hemma-sapphire': [22.327291, 114.232656],
};

function makeProjector(slug) {
  const centre = MAP_CENTRES[slug];
  const scale = MAP_SCALES[slug];
  const rotation = -TRANSFORMS[slug].north;
  const r = rotation * RAD;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const [sLat, sLng] = CENTRES[slug];
  return (x, y) => {
    const u = x / 4 - 595.275;
    const v = y / 4 - 420.945;
    const su = u / scale;
    const sv = v / scale;
    const lat = centre[0] - (su * sin + sv * cos) / 110750;
    const lng = centre[1] + (su * cos - sv * sin) / 102930;
    return [(lng - sLng) * 102930, (lat - sLat) * 110750];
  };
}

function readBinU16(filePath, expectedLen) {
  const buf = fs.readFileSync(filePath);
  const arr = new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2);
  if (arr.length !== expectedLen) {
    throw new Error(`Invalid terrain grid ${filePath}: got ${arr.length}, expected ${expectedLen}`);
  }
  return arr;
}

function terrainHeight(near, far, x, y) {
  const close = Math.max(Math.abs(x), Math.abs(y)) <= 1000;
  const grid = close ? near : far;
  const n = close ? 200 : 360;
  const s = close ? 5 : 25;
  const row = n - Math.round(y / s);
  const col = n + Math.round(x / s);
  if (row < 0 || row > 2 * n || col < 0 || col > 2 * n) return 0;
  return grid[row * (2 * n + 1) + col] ?? 0;
}

function prepareBuilding(b) {
  const pts = b.points;
  const [x0, y0] = pts[0];
  let radius = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - x0, pts[i][1] - y0);
    if (d > radius) radius = d;
  }
  const edges = [];
  for (let i = 0; i < pts.length; i++) {
    const [a, c] = pts[i];
    const [u, w] = pts[(i + 1) % pts.length];
    edges.push([a, c, u - a, w - c]);
  }
  return { base: b.base, top: b.top, x0, y0, radius, edges, wingKey: b.wingKey ?? null };
}

function isSunlit(near, far, candidates, vx, vy, eye, normal, dx, dy, slope) {
  if (dx * Math.sin(normal * RAD) + dy * Math.cos(normal * RAD) <= 0) return false;

  let limit = 8900;
  for (let ci = 0; ci < candidates.length; ci++) {
    const b = candidates[ci];
    if (b.top <= eye) continue;
    const rx = b.x0 - vx;
    const ry = b.y0 - vy;
    const perp = Math.abs(rx * dy - ry * dx);
    if (perp > b.radius) continue;
    const proj = rx * dx + ry * dy;
    if (proj < -b.radius) continue;
    const edges = b.edges;
    for (let ei = 0; ei < edges.length; ei++) {
      const [a, c, ex, ey] = edges[ei];
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-8) continue;
      const avx = a - vx;
      const cvy = c - vy;
      const f = (avx * dy - cvy * dx) / det;
      if (f < 0 || f > 1) continue;
      const d = (avx * ey - cvy * ex) / det;
      if (d > 0.5 && d < limit) {
        const hitZ = eye + d * slope;
        if (hitZ <= b.top && hitZ >= b.base) {
          return false;
        }
      }
    }
  }

  for (let d = 5; d < limit && eye + d * slope < 1000; d += d < 1100 ? 5 : 20) {
    if (terrainHeight(near, far, vx + d * dx, vy + d * dy) > eye + d * slope) {
      return false;
    }
  }
  return true;
}

const server = await createServer({
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false },
  appType: 'custom',
  ssr: { noExternal: ['leaflet'] },
  plugins: [
    {
      name: 'stub-leaflet-ssr',
      enforce: 'pre',
      resolveId(id) {
        if (id === 'leaflet') return '\0stub-leaflet';
      },
      load(id) {
        if (id === '\0stub-leaflet') {
          return 'export default { latLng: (lat, lng) => ({ lat, lng }), latLngBounds: () => ({ pad() { return this; } }) };';
        }
      },
    },
  ],
});

try {
  globalThis.document = { documentElement: {} };
  globalThis.location = new URL('https://example.org/?lang=zh-HK');
  const { applyWindowNormals } = await server.ssrLoadModule('/src/windowNormals.ts');
  const { sections, level, sun, daylight } = await server.ssrLoadModule('/src/windowScene.ts');

  const t0 = Date.now();
  for (const slug of Object.keys(CENTRES)) {
    const eStart = Date.now();
    const estateDir = path.join(ROOT, 'public/data/estates', slug);
    const unitsData = JSON.parse(fs.readFileSync(path.join(estateDir, 'units.json'), 'utf8'));
    const fpCoords = JSON.parse(fs.readFileSync(path.join(estateDir, 'floorplan_coords.json'), 'utf8'));
    const rawBuildings = JSON.parse(fs.readFileSync(path.join(estateDir, 'buildings.json'), 'utf8'));
    const near = readBinU16(path.join(estateDir, 'terrain-5.bin'), 401 * 401);
    const far = readBinU16(path.join(estateDir, 'terrain-25.bin'), 721 * 721);

    applyWindowNormals(slug, fpCoords);

    if (slug === 'yu-fung') {
      rawBuildings.push({
        name: '逸泰居（國泰城）',
        base: 5.1,
        top: 5.1 + 23 * 3.4,
        points: [[-1876, -126], [-1833, -117], [-1828, -140], [-1871, -149]],
      });
    }

    const project = makeProjector(slug);
    const estateTransform = TRANSFORMS[slug];
    const estateSections = sections[slug];

    // Build self-estate wing blockers (matching windowScene.ts court())
    const selfBlocks = [];
    for (const [blockId, tb] of Object.entries(estateTransform.blocks)) {
      const s = estateSections[blockId];
      if (!s) continue;
      const [a, b, c, d] = tb.matrix;
      tb.labels.forEach((_lbl, idx) => {
        const unitNum = tb.unitIds?.[idx] ?? idx + 1;
        const src = fpCoords.blocks[blockId]?.units?.[String(unitNum)];
        if (!src?.points?.length) return;
        const last = s.short?.[unitNum] ?? s.last;
        const worldPts = src.points.map(([u, v]) =>
          project(4 * (a * u - b * v + c), 4 * (b * u + a * v + d)),
        );
        selfBlocks.push(
          prepareBuilding({
            base: s.base,
            top: level(s, last) + s.roof,
            points: worldPts,
            wingKey: `${blockId}:${unitNum}`,
          }),
        );
      });
    }

    const worldBuildings = rawBuildings
      .filter((b) => b.points && b.points.length >= 3 && b.top > 0)
      .map(prepareBuilding);
    const allBuildings = [...selfBlocks, ...worldBuildings];

    // Precompute sun vectors for all 3 dates
    const sunSets = {};
    for (const [key, day] of Object.entries(DATES)) {
      const [rise, set] = daylight(slug, day);
      const start = Math.ceil(rise / STEP_MIN) * STEP_MIN;
      const vecs = [];
      for (let m = start; m < set; m += STEP_MIN) {
        const s = sun(slug, day, m);
        if (s.alt <= 0) continue;
        vecs.push({
          isPm: m >= 780, // 13:00 HKT onward = afternoon / west sun
          dx: Math.sin(s.az * RAD),
          dy: Math.cos(s.az * RAD),
          slope: Math.tan(s.alt * RAD),
        });
      }
      sunSets[key] = vecs;
    }

    // Cache windowPoint & bearing in world coords per (block, unit)
    const stackGeom = new Map();
    for (const [blockId, tb] of Object.entries(estateTransform.blocks)) {
      const [a, b, c, d] = tb.matrix;
      tb.labels.forEach((_lbl, idx) => {
        const unitNum = tb.unitIds?.[idx] ?? idx + 1;
        const src = fpCoords.blocks[blockId]?.units?.[String(unitNum)];
        if (!src?.windowPoint || src.windowBearing === undefined) return;
        const [wx, wy] = project(
          4 * (a * src.windowPoint[0] - b * src.windowPoint[1] + c),
          4 * (b * src.windowPoint[0] + a * src.windowPoint[1] + d),
        );
        stackGeom.set(`${blockId}:${unitNum}`, {
          wx,
          wy,
          normal: src.windowBearing,
        });
      });
    }

    // Group units by (block, unit) stack to prune buildings once per stack
    const outUnits = {};
    let covered = 0;
    let nanCount = 0;
    const unitsByStack = new Map();
    for (const u of unitsData.units) {
      const k = `${u.block}:${u.unit}`;
      const list = unitsByStack.get(k);
      if (list) list.push(u);
      else unitsByStack.set(k, [u]);
    }

    for (const [stackKey, stackUnits] of unitsByStack) {
      const geom = stackGeom.get(stackKey);
      if (!geom) continue;
      const s = estateSections[stackUnits[0].block];
      if (!s) continue;
      const minEye = Math.min(...stackUnits.map((u) => level(s, u.floor) + 1.55));
      const { wx, wy, normal } = geom;

      // Filter buildings once per stack (exclude own wing + below minEye)
      const stackCandidates = allBuildings.filter(
        (b) => b.wingKey !== stackKey && b.top > minEye,
      );

      for (const u of stackUnits) {
        const eye = level(s, u.floor) + 1.55;
        let summerAm = 0;
        let summerPm = 0;
        let equinoxPm = 0;
        let winterAm = 0;
        let winterPm = 0;

        for (const v of sunSets.summer) {
          if (isSunlit(near, far, stackCandidates, wx, wy, eye, normal, v.dx, v.dy, v.slope)) {
            if (v.isPm) summerPm += STEP_MIN;
            else summerAm += STEP_MIN;
          }
        }
        for (const v of sunSets.equinox) {
          if (!v.isPm) continue;
          if (isSunlit(near, far, stackCandidates, wx, wy, eye, normal, v.dx, v.dy, v.slope)) {
            equinoxPm += STEP_MIN;
          }
        }
        for (const v of sunSets.winter) {
          if (isSunlit(near, far, stackCandidates, wx, wy, eye, normal, v.dx, v.dy, v.slope)) {
            if (v.isPm) winterPm += STEP_MIN;
            else winterAm += STEP_MIN;
          }
        }

        const grade =
          summerPm === 0 && equinoxPm === 0 ? 0 : summerPm <= 90 ? 1 : summerPm <= 180 ? 2 : 3;
        const arr = [summerAm, summerPm, equinoxPm, winterAm, winterPm, grade];
        if (arr.some((n) => !Number.isFinite(n))) nanCount++;
        outUnits[u.id] = arr;
        covered++;
      }
    }

    const total = unitsData.units.length;
    const pct = ((covered / total) * 100).toFixed(1);
    const outPath = path.join(estateDir, 'sunlight.json');
    fs.writeFileSync(
      outPath,
      JSON.stringify({ version: 1, stepMin: STEP_MIN, dates: DATES, units: outUnits }),
      'utf8',
    );
    const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
    const gCounts = [0, 1, 2, 3].map((g) => Object.values(outUnits).filter((a) => a[5] === g).length);
    console.log(
      `${slug}: ${covered}/${total} (${pct}%) NaN=${nanCount} size=${sizeKb}KB grades=[${gCounts.join(',')}] (${Date.now() - eStart}ms)`,
    );
  }
  console.log(`All estates completed in ${((Date.now() - t0) / 1000).toFixed(2)}s`);
} finally {
  await server.close();
}
