import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const CENTRES = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/sceneCentres.json'), 'utf8'));

const SCHOOL_NETS = {
  'kai-yeung': { primaryCode: '34', districtZh: '九龍城區', districtEn: 'Kowloon City' },
  'hemma-sky': { primaryCode: '34', districtZh: '九龍城區', districtEn: 'Kowloon City' },
  'hemma-sapphire': { primaryCode: '46', districtZh: '觀塘區', districtEn: 'Kwun Tong' },
  'ying-fai': { primaryCode: '95', districtZh: '西貢區（將軍澳）', districtEn: 'Sai Kung (Tseung Kwan O)' },
  'wui-hei': { primaryCode: '74', districtZh: '元朗東', districtEn: 'Yuen Long East' },
  'long-fung': { primaryCode: '72', districtZh: '元朗西（天水圍／屏山）', districtEn: 'Yuen Long West (Tin Shui Wai / Ping Shan)' },
  'yu-fung': { primaryCode: '98', districtZh: '離島區（東涌）', districtEn: 'Islands (Tung Chung)' },
};

// High-precision curated transit anchors (from windowLandmarks.ts / LandsD coordinates)
const CURATED_TRANSIT = {
  'kai-yeung': [
    ['港鐵宋皇臺站', 22.325622, 114.190609],
    ['港鐵啟德站', 22.330416, 114.199345],
    ['啟德巴士總站', 22.330851, 114.197597],
  ],
  'hemma-sky': [
    ['港鐵宋皇臺站', 22.325622, 114.190609],
    ['港鐵啟德站', 22.330416, 114.199345],
    ['啟德巴士總站', 22.330851, 114.197597],
  ],
  'wui-hei': [
    ['港鐵錦上路站', 22.43469, 114.06338],
    ['錦上路站巴士總站', 22.433865, 114.06377],
  ],
  'ying-fai': [
    ['港鐵坑口站', 22.31568, 114.26444],
    ['港鐵寶琳站', 22.32257, 114.2581],
    ['坑口站巴士上落客區', 22.315349, 114.26481],
  ],
  'long-fung': [
    ['港鐵朗屏站', 22.44781, 114.02521],
    ['港鐵天水圍站', 22.447885, 114.004474],
    ['朗屏站巴士總站', 22.449321, 114.027066],
    ['朗屏邨巴士總站', 22.450544, 114.022894],
  ],
  'yu-fung': [
    ['港鐵東涌站', 22.28917, 113.94149],
    ['迎東邨巴士總站', 22.297116, 113.953214],
  ],
  'hemma-sapphire': [
    ['安達邨巴士總站', 22.321944, 114.233961],
    ['安泰邨巴士總站', 22.328208, 114.231438],
    ['港鐵觀塘站', 22.312233, 114.226383],
    ['港鐵彩虹站', 22.33489, 114.20885],
  ],
};

const CURATED_NUISANCE = {
  'kai-yeung': [['啟德主場館', 22.322229, 114.19733]],
  'hemma-sky': [['啟德主場館', 22.322229, 114.19733]],
};

const EXCLUDE_GENERIC = /公廁|洗手間|廁所|會所|管理處|泵房|冷氣|垃圾房|機房|天橋|行人|護土牆|平台|花園|休憩處|停車場|升降機|大堂|禮堂|宿舍|辦事處|學習中心|港鐵總部|港鐵維修中心|公園服務/;
const TRANSIT_RE = /港鐵|車站|鐵路站|巴士總站|公共運輸交匯處|渡輪碼頭|碼頭/;
const TRANSIT_EXCLUDE_RE = /收集站|變電站|抽風站|氣象站|貨站|油站|配電站|電力|消防|警署|救護站|泵站|收費|公廁|總部|維修中心/;
const DAILY_RE = /商場|廣場|街市|零售館|購物中心|市政大廈/;
const DAILY_EXCLUDE_RE = /變電|配電|會所|大樓/;
const SCHOOL_RE = /小學|中學|書院|學校|幼稚園/;
const SCHOOL_EXCLUDE_RE = /禮堂|宿舍|體育館|游泳池|辦事處|分校|前.{2,8}小學/;
const LEISURE_RE = /公園|體育館|游泳池|圖書館|醫院|健康院|診所|運動場|遊樂場/;
const LEISURE_EXCLUDE_RE = /護養院|安老院|紀念中學|醫院.{0,6}中學|醫院.{0,6}小學|會所|辦事處|學習中心|公園服務/;
const NUISANCE_RE = /垃圾收集站|車廠|污水處理|火葬場|骨灰|主場館|貨運站|貨站|空運中心|抽風站/;

function normalizePoiName(name) {
  return name
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/(第?[一二三四五六七八九十０-９\d]+[座翼期]|[Ａ-ＺA-Z東西南北]座|北翼|南翼|東翼|西翼|日間醫療大樓|新翼|舊翼|主樓|副樓|大樓)$/, '')
    .replace(/\s+/g, '')
    .trim();
}

function classify(name) {
  if (!name || name.length < 2) return null;
  if (EXCLUDE_GENERIC.test(name)) return null;
  if (NUISANCE_RE.test(name)) return 'nuisance';
  if (TRANSIT_RE.test(name) && !TRANSIT_EXCLUDE_RE.test(name)) return 'transit';
  if (SCHOOL_RE.test(name) && !SCHOOL_EXCLUDE_RE.test(name)) return 'school';
  if (LEISURE_RE.test(name) && !LEISURE_EXCLUDE_RE.test(name)) return 'leisure';
  if (DAILY_RE.test(name) && !DAILY_EXCLUDE_RE.test(name)) return 'daily';
  return null;
}

function centroid(points) {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of points) {
    sx += x;
    sy += y;
  }
  const n = points.length || 1;
  return [sx / n, sy / n];
}

function toLatLng(centre, x, y) {
  return [
    Number((centre[0] + y / 110750).toFixed(6)),
    Number((centre[1] + x / 102930).toFixed(6)),
  ];
}

function fromLatLng(centre, lat, lng) {
  return [(lng - centre[1]) * 102930, (lat - centre[0]) * 110750];
}

function walkMinutes(distanceM) {
  return Math.max(1, Math.round((distanceM * 1.25) / 75));
}

function nearestRoute(routes) {
  let best = null;
  for (const [name, paths] of Object.entries(routes || {})) {
    let minD = Infinity;
    for (const pathPts of paths) {
      for (let i = 1; i < pathPts.length; i++) {
        const [ax, ay] = pathPts[i - 1];
        const [bx, by] = pathPts[i];
        const dx = bx - ax;
        const dy = by - ay;
        const lenSq = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / lenSq));
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < minD) minD = d;
      }
    }
    if (Number.isFinite(minD) && (!best || minD < best.distanceM)) {
      best = { name, distanceM: Math.round(minD) };
    }
  }
  return best;
}

function dedupeAndCap(items, cap = 10) {
  const sorted = [...items].sort((a, b) => a.distanceM - b.distanceM);
  const kept = [];
  for (const item of sorted) {
    const base = normalizePoiName(item.name);
    const dup = kept.some((existing) => {
      const eBase = normalizePoiName(existing.name);
      if (eBase === base) return true;
      const dist = Math.hypot(
        (existing.lat - item.lat) * 110750,
        (existing.lng - item.lng) * 102930,
      );
      return dist < 120 && (eBase.includes(base) || base.includes(eBase));
    });
    if (!dup) kept.push(item);
    if (kept.length >= cap) break;
  }
  return kept;
}

for (const slug of Object.keys(CENTRES)) {
  const centre = CENTRES[slug];
  const estateDir = path.join(ROOT, 'public/data/estates', slug);
  const buildings = JSON.parse(fs.readFileSync(path.join(estateDir, 'buildings.json'), 'utf8'));
  const routes = JSON.parse(fs.readFileSync(path.join(estateDir, 'routes.json'), 'utf8'));

  const buckets = {
    transit: [],
    daily: [],
    school: [],
    leisure: [],
    nuisance: [],
  };

  // Curated anchors first
  for (const [name, lat, lng] of CURATED_TRANSIT[slug] || []) {
    const [x, y] = fromLatLng(centre, lat, lng);
    const distanceM = Math.round(Math.hypot(x, y));
    buckets.transit.push({
      id: `cur-transit-${buckets.transit.length}`,
      name,
      category: 'transit',
      lat,
      lng,
      distanceM,
      walkMin: walkMinutes(distanceM),
    });
  }
  for (const [name, lat, lng] of CURATED_NUISANCE[slug] || []) {
    const [x, y] = fromLatLng(centre, lat, lng);
    const distanceM = Math.round(Math.hypot(x, y));
    buckets.nuisance.push({
      id: `cur-nuisance-${buckets.nuisance.length}`,
      name,
      category: 'nuisance',
      lat,
      lng,
      distanceM,
      walkMin: walkMinutes(distanceM),
    });
  }

  for (const b of buildings) {
    const cat = classify(b.name || '');
    if (!cat || !b.points?.length) continue;
    const [cx, cy] = centroid(b.points);
    const distanceM = Math.round(Math.hypot(cx, cy));
    const maxRadius = cat === 'transit' ? 2200 : /醫院/.test(b.name) ? 2000 : 1500;
    if (distanceM > maxRadius || distanceM < 10) continue;
    const [lat, lng] = toLatLng(centre, cx, cy);
    buckets[cat].push({
      id: `${cat}-${buckets[cat].length}`,
      name: normalizePoiName(b.name) || b.name,
      category: cat,
      lat,
      lng,
      distanceM,
      walkMin: walkMinutes(distanceM),
    });
  }

  const items = [
    ...dedupeAndCap(buckets.transit, 10),
    ...dedupeAndCap(buckets.daily, 10),
    ...dedupeAndCap(buckets.school, 10),
    ...dedupeAndCap(buckets.leisure, 10),
    ...dedupeAndCap(buckets.nuisance, 10),
  ].map((item, idx) => ({ ...item, id: `${item.category}-${idx}` }));

  const out = {
    slug,
    schoolNet: SCHOOL_NETS[slug],
    nearestNoiseRoute: nearestRoute(routes),
    items,
  };

  fs.writeFileSync(path.join(estateDir, 'pois.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
  const counts = Object.keys(buckets)
    .map((c) => `${c}:${items.filter((i) => i.category === c).length}`)
    .join(' ');
  console.log(`${slug}: total=${items.length} (${counts}) highway=${out.nearestNoiseRoute?.name ?? 'none'}(${out.nearestNoiseRoute?.distanceM ?? '-'}m)`);
}
