import unittest

import cv2
import numpy as np

from extract_unit_walls import extract


class WallTest(unittest.TestCase):
    def test_door_gap_annotations_and_oblique_wall(self):
        image = np.full((180, 180, 3), 255, np.uint8)
        cv2.rectangle(image, (20, 18), (75, 23), 0, -1)
        cv2.rectangle(image, (100, 18), (145, 23), 0, -1)
        cv2.line(image, (35, 50), (65, 140), 0, 4)
        cv2.line(image, (120, 45), (120, 140), (0, 0, 255), 3)
        cv2.line(image, (90, 80), (90, 97), 0, 2)
        cv2.line(image, (165, 50), (165, 140), 0, 5)
        walls = extract(image, dict(points=[[20, 22], [145, 22], [145, 150], [20, 150]],
                                    labelPoint=[90, 88]))
        mask = np.zeros(image.shape[:2], np.uint8)
        for rings in walls:
            cv2.fillPoly(mask, [np.array(r) for r in rings], 1)
        self.assertTrue(mask[20, 25:70].all() and mask[20, 105:140].all())
        self.assertFalse(mask[:, 78:99].any())
        self.assertFalse(mask[40:, 110:].any())
        self.assertGreater(np.count_nonzero(mask[52:138, 30:70].any(axis=1)), 80)


if __name__ == '__main__':
    unittest.main()
