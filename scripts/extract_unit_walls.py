"""Run from repo root with requirements-floorplans.txt after updating plan coordinates."""
import json
from pathlib import Path

import cv2
import numpy as np


def extract(image, unit):
    polygon = np.rint(unit['points']).astype(np.int32)
    x, y, w, h = cv2.boundingRect(polygon)
    x, y, w, h = x-8, y-8, w+16, h+16
    region = np.zeros((h, w), np.uint8)
    cv2.fillPoly(region, [polygon - (x, y)], 255)
    region = cv2.dilate(region, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    patch = cv2.getRectSubPix(image, (w, h), (x+(w-1)/2, y+(h-1)/2))
    # All three channels must be dark. Reject red dimensions and pastel fills.
    ink = cv2.inRange(patch, (0, 0, 0), (115, 115, 115)) & region
    # Require both thickness and length. Test oblique strokes too.
    thick = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8),
                             anchor=(0, 0), iterations=1)
    thick = np.pad(thick[:-1, :-1], ((1, 0), (1, 0))) & ink
    walls = np.zeros_like(ink)
    for angle in range(0, 180, 10):
        a = np.deg2rad(angle)
        delta = np.rint(6 * np.array([np.cos(a), np.sin(a)])).astype(int)
        kernel = np.zeros((13, 13), np.uint8)
        cv2.line(kernel, 6-delta, 6+delta, 1)
        walls |= cv2.morphologyEx(thick, cv2.MORPH_OPEN, kernel, borderType=cv2.BORDER_CONSTANT, borderValue=0)
    contours, tree = cv2.findContours(walls & ink, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)

    def ring(i):
        return (cv2.approxPolyDP(contours[i], 0.7, True).reshape(-1, 2) + (x, y)).tolist()

    result = []
    for i, c in enumerate(contours):
        if tree[0, i, 3] >= 0 or cv2.contourArea(c) < 10:
            continue
        if unit.get('labelPoint'):
            centre = np.array(unit['labelPoint']) - (x, y)
            if cv2.pointPolygonTest(c, tuple(map(float, centre)), True) > -10 and max(cv2.boundingRect(c)[2:]) < 30:
                continue
        rings = [ring(i)]
        child = tree[0, i, 2]
        while child >= 0:
            rings.append(ring(child))
            child = tree[0, child, 0]
        result.append(rings)
    return result


def main():
    for path in sorted(Path('public/data/estates').glob('*/floorplan_coords.json')):
        if path.parent.name in ("hemma-sapphire", "hemma-sky"):
            continue  # Regenerated directly from the brochure by the respective vector scripts.
        output = {}
        for block, base in json.loads(path.read_text())['blocks'].items():
            for plan in [base, *base.get('floorVariants', [])]:
                image = cv2.imread('public/' + plan['image'])
                assert image.shape[:2] == (plan.get('height', base['height']), plan.get('width', base['width']))
                units = {}
                for key, unit in plan.get('units', base['units']).items():
                    if int(key) not in plan.get('removedUnits', []):
                        units[key] = extract(image, unit)
                output[block + '/' + plan['image']] = units
        dest = path.with_name('walls.json')
        dest.write_text(json.dumps(output, separators=(',', ':')) + '\n')
        print(dest, sum(map(len, output.values())))


if __name__ == '__main__':
    main()
