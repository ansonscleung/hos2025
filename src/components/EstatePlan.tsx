import { useMemo } from 'react';
import transforms from '../estateTransforms.json';
import { maps } from '../mapProjection';
import type { EstateIndexEntry, FloorplanCoordsData, FloorplanUnitCoord } from '../types';
import type { useEstateData } from '../hooks/useEstateData';
import { InteractiveFloorplan } from './InteractiveFloorplan';

const pages: Partial<Record<EstateIndexEntry['slug'], number>> = {
  'kai-yeung': 23,
  'wui-hei': 19,
  'ying-fai': 23,
  'long-fung': 20,
  'yu-fung': 26,
  'hemma-sky': 25,
  'hemma-sapphire': 28,
};

export interface EstateProps {
  measure: string;
  filtered: boolean;
  estate: EstateIndexEntry;
  coords: FloorplanCoordsData;
  stacks: ReturnType<typeof useEstateData>['stackSummaryByBlock'];
  northUp: boolean;
  toggleNorth: () => void;
  expanded: boolean;
  toggleExpanded: () => void;
  block: string;
  selected: number | null;
  select: (block: string, unit: number) => void;
}

type TransformBlock = {
  matrix: number[];
  unitIds?: number[];
  labels: number[][];
};

// Each PDF label is a unique target across all blocks. Project the single-floor
// polygons into brochure coordinates at 4x scale for the shared SVG renderer.
export function useEstatePlan({estate,coords,stacks}: Pick<EstateProps,'estate'|'coords'|'stacks'>) {
  return useMemo(() => {
    const { north, blocks } = transforms[estate.slug] as { north: number; blocks: Record<string, TransformBlock> };
    const units: Record<string, FloorplanUnitCoord> = {};
    const targets: { block: string; unit: number }[] = [];
    const summary: EstateProps['stacks'][string] = new Map();
    for (const [id, { matrix, labels, unitIds }] of Object.entries(blocks)) {
      const [a, b, c, d] = matrix;
      labels.forEach(([x, y], index) => {
        const unit = unitIds?.[index] ?? index + 1;
        const source = coords.blocks[id]?.units[unit];
        if (!source) return;
        const key = targets.length;
        targets.push({ block: id, unit });
        const stack = stacks[id]?.get(unit);
        if (stack) summary.set(key, stack);
        units[key] = {
          ...source,
          labelPoint: [4*x, 4*y],
          windowPoint: source.windowPoint && [
            4*(a*source.windowPoint[0]-b*source.windowPoint[1]+c),
            4*(b*source.windowPoint[0]+a*source.windowPoint[1]+d),
          ],
          points: source.points.map(([u,v]) => [4*(a*u-b*v+c), 4*(b*u+a*v+d)]),
        };
      });
    }
    const page = pages[estate.slug];
    const hasPlates = maps[estate.slug].hasBrochurePlates;
    return {
      targets, summary,
      config: { units, image: hasPlates ? 'floorplans/' + estate.slug + '/layout.png' : '',
        width: 4762.2, height: 3367.56, compassAngle: north },
      brochure: page ? estate.salesBrochureUrl + '#page=' + page : estate.salesBrochureUrl,
    };
  }, [estate, coords, stacks]);

}

export function EstatePlan({ measure, filtered, estate, coords, stacks, northUp, toggleNorth, expanded, toggleExpanded, block, selected, select }: EstateProps) {
  const plan = useEstatePlan({estate,coords,stacks});
  return (
    <InteractiveFloorplan
      estateSlug={estate.slug} estateName={estate.name} block={block}
      blockStyle={estate.blockStyle} flatStyle={estate.flatStyle}
      config={plan.config} mode="estate" measure={measure} filtered={filtered} overview={plan}
      northUp={northUp} onToggleNorthUp={toggleNorth}
      expanded={expanded} onToggleExpanded={toggleExpanded}
      stackSummary={plan.summary}
      selectedUnitStack={plan.targets.findIndex(t => t.block === block && t.unit === selected)}
      onToggleUnitStack={key => {
        const target = plan.targets[key];
        select(target.block, target.unit);
      }}
    />
  );
}
