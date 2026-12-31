"""Check all 8 Hemma Sky plates and the dimension chain on PDF page 29."""
import json
import unittest
from pathlib import Path

import shapely as sh

ROOT = Path(__file__).resolve().parents[1] / 'public/data/estates/hemma-sky'


class SkyGeometryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sheets = json.loads((ROOT / 'vectors.json').read_text())

    def test_hkhs_price_list_coverage(self):
        for estate in ('hemma-sky', 'hemma-sapphire'):
            folder = ROOT.parent / estate
            sheets = json.loads((folder / 'vectors.json').read_text())
            blocks = json.loads((folder / 'floorplan_coords.json').read_text())['blocks']
            for flat in json.loads((folder / 'units.json').read_text())['units']:
                block = blocks[flat['block']]
                plan = next((p for p in block['floorVariants']
                             if p['minFloor'] <= flat['floor'] <= p['maxFloor']), block)
                key = flat['block'] + '/' + plan['image']
                self.assertIn(str(flat['unit']), sheets[key], flat['id'])

    def test_all_floors(self):
        blocks = json.loads((ROOT / 'floorplan_coords.json').read_text())['blocks']
        self.assertEqual(len(self.sheets), 8)
        self.assertEqual(sum(map(len, self.sheets.values())), 90)
        for block, base in blocks.items():
            for plan in [base, *base['floorVariants']]:
                sheet = self.sheets[block + '/' + plan['image']]
                self.assertEqual(set(sheet), set(plan['units']))
                for k, layout in sheet.items():
                    with self.subTest(image=plan['image'], flat=k):
                        floor = sh.Polygon(layout['floor'])
                        self.assertTrue(floor.is_valid)
                        self.assertTrue(floor.contains(sh.Point(plan['units'][k]['labelPoint'])))
                        self.assertGreater(layout['faces'], 0)
                        deck = sh.Polygon(layout['balcony'])
                        self.assertGreater(deck.intersection(floor).area/deck.area, .98)
                        walls = [sh.Polygon(g[0], g[1:]) for g in layout['walls']]
                        self.assertTrue(all(w.is_valid and w.distance(floor)<1 for w in walls))
                        solid = sh.union_all(walls)
                        outside = [g for g in layout['openings'] if 'kind' in g]
                        self.assertEqual(len(outside), 2)
                        self.assertEqual(outside[0]['kind'], 'entrance')
                        self.assertLess(sh.Polygon(outside[0]['points']).distance(floor.boundary), 1)
                        self.assertIn(outside[1]['kind'], ['sliding', 'swing'])
                        self.assertLess(sh.Polygon(outside[1]['points']).distance(deck), .1)
                        for op in layout['openings']:
                            shape = sh.Polygon(op['points'])
                            self.assertTrue(shape.is_valid)
                            self.assertLess(solid.intersection(shape).area/shape.area, .13)

    def test_1a_flat_a(self):
        unit = self.sheets['1A/floorplans/hemma-sky/129.webp']['1']
        walls = sh.union_all([sh.Polygon(g[0], g[1:]) for g in unit['walls']])
        cut = sh.LineString([(1330, 270), (1550, 270)])
        edges = sorted(x for g in sh.get_parts(cut.intersection(walls)) for x in g.bounds[::2])
        self.assertEqual(len(edges), 6)
        for a, b, mm in zip(edges, edges[1:], [300, 2493, 75, 2157, 250]):
            self.assertAlmostEqual((b-a)*1000/unit['scale'], mm, delta=1)
        # Two perpendicular panes meet at BR1's corner.
        corner = sh.Point(1580, 382)
        panes = [sh.Polygon(g['points']) for g in unit['openings'] if not g['door']]
        self.assertEqual(sum(p.distance(corner) < 1 for p in panes), 2)


if __name__ == '__main__':
    unittest.main()
