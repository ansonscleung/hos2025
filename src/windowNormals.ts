import { english } from './i18n';
import type { EstateSlug, FloorplanCoordsData } from './types';

// [window-bank midpoint x,y, undirected tangent clockwise from horizontal].
// Coordinates are in half-size standard-floor PNGs, in numerical flat order.
// Tangents follow the brochure vector line families, including stitched sheets.
// Mark the main living/dining window bank, excluding kitchen and bathroom vents.
type WindowLine = [number,number,number];
type Sheet = { north: number; windows: WindowLine[] };
const sheets: Partial<Record<EstateSlug,Record<string,Sheet>>> = {
  'long-fung': {
    // PDF pp.24, 30/32, 36, 42/44
    A: {north:-47, windows:[
      [588,450,19],[654,471,19],[782,516,19],[109,425,0],[226,425,0],
      [306,343,90],[306,267,90],[306,157,90],[306,100,90],[528,157,90],[528,267,90],[528,343,90],
    ]},
    B: {north:15, windows:[
      [586,261,0],[694,261,0],[694,473,0],[586,473,0],
      [445,525,125],[382,625,125],[314,719,125],[239,821,125],
      [68,703,125],[150,598,125],[209,508,125],[277,406,125],
      [290,218,90],[290,113,90],[501,113,90],[501,218,90],
    ]},
    C: {north:-13, windows:[
      [531,340,25],[650,394,25],[557,593,25],[439,540,25],
      [182,583,155],[69,392,155],[171,342,155],[252,228,90],[252,115,90],[476,115,90],[476,228,90],
    ]},
    D: {north:-37, windows:[
      [237,232,90],[237,115,90],[460,115,90],[460,232,90],
      [494,475,75],[515,547,75],[542,661,75],[339,782,75],[331,711,75],[299,605,75],
      [194,544,0],[76,544,0],[76,321,0],[194,321,0],
    ]},
  },
  'kai-yeung': {
    // pp.28/30, 36/38
    A: {north:-47.55, windows:[
      [193,360,90],[193,258,90],[270,39,0],[395,39,0],[452,39,0],
      [402,213,90],[402,259,90],[402,365,90],[402,408,90],[346,629,0],
      [256,731,90],[254,837,90],[46,837,90],[44,730,90],[44,663,90],[44,562,90],[44,491,90],
    ]},
    B: {north:-47.55, windows:[
      [427,318,0],[503,318,0],[607,318,0],[686,318,0],[766,318,0],[847,318,0],
      [847,478,0],[766,478,0],[684,478,0],[607,478,0],[503,478,0],[427,478,0],
      [394,546,90],[392,630,90],[232,630,90],[230,546,90],
      [187,501,0],[104,501,0],[69,501,0],[69,340,0],[104,340,0],[187,340,0],
      [232,254,90],[232,174,90],[231,94,90],[394,46,90],[394,131,90],[394,174,90],[394,254,90],
    ]},
  },
  'wui-hei': {
    // pp.24/26, 32/34. B is expressed in the stitched p.32 coordinate frame.
    A: {north:-16, windows:[
      [341,336,0],[427,336,0],[514,336,0],[599,336,0],[697,336,0],[787,336,0],[825,336,0],
      [825,512,0],[787,512,0],[697,512,0],[599,512,0],[514,512,0],[427,512,0],[341,512,0],
      [261,566,105],[236,648,105],[226,695,105],[200,775,105],
      [36,736,105],[68,618,105],[96,532,105],[111,459,105],
      [103,349,75],[80,268,75],[62,201,75],[50,114,75],
      [212,73,75],[233,158,75],[257,225,75],[277,316,75],
    ]},
    B: {north:4, windows:[
      [513,479,138],[469,522,138],[403,560,158],[336,585,158],[271,614,158],[209,637,158],[153,655,158],[86,692,158],
      [38,563,158],[103,536,158],[157,513,158],[223,486,158],[264,472,158],[326,445,158],
      [353,354,138],[386,325,138],[437,267,109],[445,242,109],[462,178,109],[483,108,109],[504,44,109],
      [637,88,109],[615,153,109],[593,217,109],
      [624,284,19],[694,306,19],[756,327,19],[815,347,19],[852,359,19],
      [810,486,19],[776,474,19],[711,452,19],[650,432,19],[585,411,19],
    ]},
  },
  'ying-fai': {
    // pp.26, 30
    A: {north:-11, windows:[
      [714,269,0],[866,309,90],[866,442,90],[714,482,0],[605,516,135],[580,540,135],
      [544,629,90],[544,730,90],[332,730,90],[332,629,90],
      [251,541,0],[143,541,0],[89,541,0],[89,329,0],[143,329,0],[251,329,0],
      [335,290,135],[357,268,135],[428,176,90],[428,75,90],[640,75,90],[640,176,90],
    ]},
    B: {north:94, windows:[
      [690,148,0],[779,148,0],[826,148,0],[826,325,0],[779,325,0],[690,325,0],
      [619,346,135],[601,376,135],[501,492,0],[414,492,0],[322,368,0],[233,368,0],[143,368,0],[59,368,0],
      [86,199,0],[170,199,0],[219,199,0],[310,199,0],[392,165,135],[412,146,135],[443,74,90],[620,74,90],
    ]},
  },
  'yu-fung': {
    // pp.30, 42/44, 54/56, 66/68
    A: {north:39.12, windows:[
      [290,313,90],[290,420,90],[290,536,90],[290,639,90],[72,639,90],[72,536,90],[72,420,90],[72,313,90],
      [96,46,0],[214,46,0],[329,46,0],[369,260,0],
    ]},
    B: {north:28.96, windows:[
      [400,360,90],[400,467,90],[405,529,90],[405,636,90],[398,788,90],[180,788,90],[180,636,90],[180,529,90],[180,467,90],[180,360,90],
      [99,260,5],[120,57,5],[237,66,5],[425,58,175],[538,49,175],[551,253,175],[443,263,175],
    ]},
    C: {north:39.12, windows:[
      [433,348,90],[426,451,90],[433,509,90],[433,611,90],[433,720,90],[429,828,90],
      [221,819,90],[221,720,90],[221,611,90],[221,509,90],[227,451,90],[221,348,90],
      [187,253,5],[80,244,5],[92,49,5],[199,59,5],[393,60,175],[494,54,175],[508,246,175],
    ]},
    D: {north:39.12, windows:[
      [216,573,90],[216,466,90],[213,406,90],[216,314,90],[216,207,90],[216,93,90],
      [406,93,90],[406,207,90],[406,314,90],[406,406,90],[406,466,90],[406,573,90],
      [454,662,5],[442,855,5],[339,846,5],[207,846,175],[107,857,175],[78,663,175],[197,656,175],
    ]},
  },
};

const names = english ? ['N','NE','E','SE','S','SW','W','NW'] : ['北','東北','東','東南','南','西南','西','西北'];

function localizeUnit(unit: FloorplanCoordsData['blocks'][string]['units'][string]) {
  if (unit.windowBearing === undefined) return;
  const bearing = unit.windowBearing;
  unit.windowDir = names[Math.round(bearing/45)%8] + (english ? ' ≈' : ' 約') + Math.round(bearing)%360 + '°';
  if (english && unit.positionDir) unit.positionDir = unit.positionDir.replace(/北/g,'N').replace(/南/g,'S').replace(/東/g,'E').replace(/西/g,'W').replace(/([EW])([NS])/,'$2$1');
  unit.orientation = english ? unit.windowDir : '窗向' + unit.windowDir + ' · 大廈' + unit.positionDir + '面';
}

export function applyWindowNormals(slug: EstateSlug, data: FloorplanCoordsData) {
  if (data.isPlaceholder) return;
  const estateSheets = sheets[slug];
  for (const [block, config] of Object.entries(data.blocks)) {
    const sheet = estateSheets?.[block];
    if (!sheet) {
      for (const unit of Object.values(config.units)) localizeUnit(unit);
      for (const variant of config.floorVariants ?? []) {
        for (const other of Object.values(variant.units ?? {})) localizeUnit(other);
      }
      continue;
    }
    sheet.windows.forEach(([x,y,tangent], index) => {
      const unit = config.units[index+1];
      if (!unit?.labelPoint) return;
      // In screen coordinates, (sin t, -cos t) is perpendicular to the window.
      // Reverse it if it points toward the interior label.
      const t = tangent * Math.PI / 180;
      const [ix,iy] = unit.labelPoint;
      const inward = (ix-2*x)*Math.sin(t) - (iy-2*y)*Math.cos(t) > 0;
      const bearing = (tangent + (inward ? 180 : 0) - sheet.north + 360) % 360;
      unit.windowBearing = bearing;
      unit.windowPoint = [2*x,2*y];
      localizeUnit(unit);
      for (const variant of config.floorVariants ?? []) {
        const other = variant.units?.[index+1];
        if (other) Object.assign(other, {positionDir: unit.positionDir, windowDir: unit.windowDir, windowBearing: bearing, orientation: unit.orientation});
      }
    });
  }
}
