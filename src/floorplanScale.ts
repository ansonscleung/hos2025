import type { BlockFloorplanConfig, UnitPriceRecord } from './types';

export function polygonPixelArea(points: [number, number][]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

export function estimateBlockPxPerMetre(
  config: BlockFloorplanConfig,
  units: UnitPriceRecord[],
  floor?: number,
): { pxPerMetre: number; sampleCount: number } {
  const variant =
    floor !== undefined
      ? config.floorVariants?.find((v) => floor >= v.minFloor && floor <= v.maxFloor)
      : undefined;
  const activeUnits = variant?.units ?? config.units;

  const sqmByUnit = new Map<number, number>();
  for (const u of units) {
    if (u.areaSqm > 0 && !sqmByUnit.has(u.unit)) {
      sqmByUnit.set(u.unit, u.areaSqm);
    }
  }
  if (floor !== undefined) {
    for (const u of units) {
      if (u.floor === floor && u.areaSqm > 0) {
        sqmByUnit.set(u.unit, u.areaSqm);
      }
    }
  }

  const ratios: number[] = [];
  for (const [key, coord] of Object.entries(activeUnits)) {
    const sqm = sqmByUnit.get(Number(key));
    if (!sqm || !coord.points || coord.points.length < 3) continue;
    const areaPx = polygonPixelArea(coord.points);
    if (areaPx > 10) {
      ratios.push(Math.sqrt(areaPx / sqm));
    }
  }

  if (ratios.length === 0) {
    return { pxPerMetre: 25, sampleCount: 0 };
  }

  ratios.sort((a, b) => a - b);
  const rawMedian = ratios[Math.floor(ratios.length / 2)];
  const filtered = ratios.filter((r) => r >= rawMedian * 0.7 && r <= rawMedian * 1.3);
  const usable = filtered.length > 0 ? filtered : ratios;
  const median = usable[Math.floor(usable.length / 2)];
  return { pxPerMetre: Number(median.toFixed(2)), sampleCount: usable.length };
}

export function formatMetresAndFeet(metres: number): string {
  const safeM = Math.max(0, metres);
  const totalInches = safeM * 39.3700787;
  let feet = Math.floor(totalInches / 12);
  let inches = Math.round(totalInches - feet * 12);
  if (inches === 12) {
    feet += 1;
    inches = 0;
  }
  return `${safeM.toFixed(2)}m (${feet}'${inches}")`;
}

export function unitBoundingBox(
  points: [number, number][],
  imgW: number,
  imgH: number,
  padRatio = 0.35,
): [number, number, number, number] {
  if (!points.length) return [0, 0, imgW, imgH];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const w = Math.max(40, maxX - minX);
  const h = Math.max(40, maxY - minY);
  const pad = Math.max(w, h) * padRatio;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const boxW = Math.min(imgW, w + pad * 2);
  const boxH = Math.min(imgH, h + pad * 2);
  const bx = Math.max(0, Math.min(imgW - boxW, cx - boxW / 2));
  const by = Math.max(0, Math.min(imgH - boxH, cy - boxH / 2));
  return [bx, by, boxW, boxH];
}
