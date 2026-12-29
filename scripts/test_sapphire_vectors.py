"""Regression checks on exported sheets, without distributing the source PDF."""
import json
import unittest
from pathlib import Path

import shapely as sh

ROOT = Path(__file__).resolve().parents[1] / 'public/data/estates/hemma-sapphire'


class SapphireGeometryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sheets = json.loads((ROOT / 'vectors.json').read_text())

    def test_registration_and_geometry(self):
        blocks = json.loads((ROOT / 'floorplan_coords.json').read_text())['blocks']
        for block, base in blocks.items():
            for plan in [base, *base['floorVariants']]:
                sheet = self.sheets[block + '/' + plan['image']]
                self.assertEqual(set(sheet), set(plan['units']))
                for k, layout in sheet.items():
                    with self.subTest(image=plan['image'], unit=k):
                        floor = sh.Polygon(layout['floor'])
                        self.assertTrue(floor.is_valid)
                        self.assertTrue(floor.contains(sh.Point(plan['units'][k]['labelPoint'])))
                        self.assertGreater(layout['faces'], 0)
                        self.assertTrue(layout['walls'])
                        for outer, *holes in layout['walls']:
                            wall = sh.Polygon(outer, holes)
                            self.assertTrue(wall.is_valid)
                            self.assertLess(wall.distance(floor), 1)
                        for gap in layout['openings']:
                            self.assertTrue(sh.Polygon(gap['points']).is_valid)

    def test_1a_flat_a_page_35(self):
        unit = self.sheets['1A/floorplans/hemma-sapphire/35.webp']['1']
        walls = sh.union_all([sh.Polygon(w[0], w[1:]) for w in unit['walls']])
        # Horizontal dimension chain through MBR, BR1 and LIV/DIN.
        cut = sh.LineString([(1080, 1062), (1380, 1062)])
        segments = sorted((s.bounds[0], s.bounds[2]) for s in sh.get_parts(cut.intersection(walls)))
        self.assertEqual(len(segments), 4)
        edges = [x for pair in segments for x in pair]
        for a, b, mm in zip(edges, edges[1:], [250, 2100, 75, 2050, 75, 2600, 200]):
            self.assertAlmostEqual((b-a)*1000/unit['scale'], mm, delta=1)
        for x in (1182, 1262):
            self.assertTrue(walls.covers(sh.LineString([(x, 1019), (x, 1079)])))
        self.assertEqual(sum(g['door'] for g in unit['openings']), 5)
        self.assertEqual(sum(not g['door'] for g in unit['openings']), 2)
        for gap in unit['openings']:
            self.assertFalse(walls.contains(sh.Polygon(gap['points']).centroid))


if __name__ == '__main__':
    unittest.main()
