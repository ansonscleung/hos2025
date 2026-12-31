"""Check the same hinge, leaf and slider geometry as unitFittings.ts."""
import json
from pathlib import Path
import unittest

import numpy as np
import shapely as sh

DATA = Path(__file__).resolve().parents[1] / 'public/data/estates'


class RoomDoorTest(unittest.TestCase):
    def test_swing_clearance(self):
        angles = np.radians(np.arange(0, 91, 5))
        for estate in ('hemma-sky', 'hemma-sapphire'):
            plans = json.loads((DATA / estate / 'vectors.json').read_text())
            for sheet, units in plans.items():
                for number, unit in units.items():
                    with self.subTest(sheet=sheet, flat=number):
                        scale = unit['scale']
                        walls = sh.union_all([sh.Polygon(w[0], w[1:]) for w in unit['walls']])
                        doors = [g for g in unit['openings'] if g['door'] and not g.get('kind')]
                        self.assertTrue(doors)
                        for door in doors:
                            self.assertIn(door['swing'], (-1, 1))
                            a, b, _, d = np.array(door['points'])
                            width = np.linalg.norm(b-a)
                            x = (b-a)/width
                            y = door['swing'] * np.array([x[1], -x[0]])
                            pivot = (a+d)/2 + x*.055*scale + y*np.linalg.norm(d-a)/2
                            leaf = width/scale - .11
                            self.assertTrue(.50 < leaf < 1.05)
                            for angle in angles:
                                c, s = np.cos(angle), np.sin(angle)
                                axes = np.array([x*c+y*s, y*c-x*s])
                                panel = sh.Polygon(pivot + scale * np.array([
                                    [0,-.019], [0,.019], [leaf,.019], [leaf,-.019]
                                ]) @ axes)
                                self.assertLess(panel.intersection(walls).area / scale**2, .0001)

    def test_1a_bedroom_hinge(self):
        plans = json.loads((DATA / 'hemma-sapphire' / 'vectors.json').read_text())
        unit = plans['1A/floorplans/hemma-sapphire/35.webp']['1']
        interior = [op for op in unit['openings'] if op.get('swing')]
        self.assertEqual(len(interior), 3)
        # BR1 on page 35 swings into the room about its right-hand jamb.
        br1 = max(interior, key=lambda g: sh.Polygon(g['points']).centroid.y)
        self.assertGreater(br1['points'][0][0], br1['points'][1][0])
        self.assertEqual(br1['swing'], 1)
