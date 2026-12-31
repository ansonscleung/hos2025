"""Rebuild Hemma Sky from the sales brochure PDF (plates 27–41)."""
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import fitz
import numpy as np
import shapely as sh

from room_doors import room_doors, swings
from shapely.affinity import rotate

from sapphire_vectors import register, reconstruct, row_key, fills

ROOT = Path('public/data/estates/hemma-sky')


def dimension_label(items):
    # Each red measurement is a path, not selectable text. This edition's
    # digit outlines have distinct segment counts, including inner loops.
    paths = []
    for item in items:
        if item[0] not in ('l', 'c'):
            return None
        if not paths or math.dist(paths[-1][-1][-1], item[1]) > .005:
            paths.append([])
        paths[-1].append(item)
    codes = {(8, 8): 0, (11,): 1, (26,): 2, (32,): 3, (3, 11): 4,
             (23,): 5, (9,): 7, (8, 8, 16): 8}
    digits = []
    while paths:
        group = tuple(len(p) for p in paths[:3])
        if group[:2] == (8, 17):
            # 6 and 9 have the same topology. The first point on the outer
            # contour is at the top for 6, at the bottom for 9.
            outer = paths[1]
            cross = np.array(outer[0][1]) - np.array(paths[0][0][1])
            first = np.array(outer[0][-1]) - np.array(outer[0][1])
            digits.append(9 if cross[0]*first[1]-cross[1]*first[0] < 0 else 6)
            paths = paths[2:]
        else:
            code = next((g for g in (group, group[:2], group[:1]) if g in codes), None)
            if not code:
                return None
            digits.append(codes[code])
            paths = paths[len(code):]
    if 2 <= len(digits) <= 4:
        return int(''.join(map(str, digits)))


def dimensions(drawings, angle, ppm):
    transform = fitz.Matrix(angle)
    rows = [defaultdict(set), defaultdict(set)]
    labels = []
    for v in drawings:
        colour = v['fill'] or v['color']
        if colour[0] < .89 or colour[1] > .2:
            continue
        r = v['rect']
        centre = (r.tl + r.br) * .5 * transform
        if v['fill']:
            mm = dimension_label(v['items'])
            if mm:
                labels.append((mm, centre))
        elif len(v['items']) == 1 and v['items'][0][0] == 'l':
            _, a, b = v['items'][0]
            delta = (a-b)*transform
            if 2.3 < abs(delta) < 2.6 and min(abs(delta.x),abs(delta.y)) < .15:
                i = int(abs(delta.x) > abs(delta.y))
                rows[i][row_key(rows[i], centre[1-i], .16)].add(centre[i])
    spans = []
    for i, chains in enumerate(rows):
        for cross, ticks in chains.items():
            ordered = sorted(ticks)
            for a, b in zip(ordered, ordered[1:]):
                for mm, p in labels:
                    dx, dy = abs(p[i]-(a+b)/2), abs(p[1-i]-cross)
                    if dx < 5 and dy < 5 and abs((b-a)-mm*ppm/1000) < .15:
                        spans.append((dx+dy*.35, i, a, b, mm))
    return sorted(spans)


def door_arcs(drawings, angle):
    # Swing arcs in Sky are polylines, unlike the Beziers in Sapphire.
    transform = fitz.Matrix(angle)
    for v in drawings:
        items = v['items']
        if not v['color'] or v['color'][0] > .25 or not 7 <= len(items) <= 12:
            continue
        if not all(i[0] == 'l' for i in items):
            continue
        line = sh.LineString([i[1]*transform for i in items] + [items[-1][-1]*transform])
        x, y = np.ptp(line.coords, axis=0)
        if abs(x-y) < .4 and 10.8 < x < 15.2 and abs(line.length/x - math.pi/2) < .07:
            yield line


def edges(floor):
    ring = list(floor.simplify(.5).exterior.coords)
    for a, b in zip(ring, ring[1:]):
        a, b = np.array(a), np.array(b)
        length = np.linalg.norm(b-a)
        if length < 12:
            continue
        along = np.rint((b-a)/length)
        if np.linalg.norm(along) != 1:
            continue
        inward = along[::-1]*[1, -1]
        if not floor.contains(sh.Point((a+b)/2+inward)):
            inward = -inward
        yield a, np.stack([along, inward]), length


def sections(walls, depth, lo, hi):
    probe = sh.LineString([(lo, depth), (hi, depth)])
    for part in sh.get_parts(probe.difference(walls)):
        if part.length > 7:
            yield part.bounds[0], part.bounds[2]


def fit(unit, arcs, angle, offset):
    # Use the wing's local axes in PDF points, then return to WebP coordinates.
    def local(ring):
        return rotate(sh.Polygon((np.array(ring)+offset)/2), angle, origin=(0,0))

    def export(points):
        rotated = rotate(sh.Polygon(points), -angle, origin=(0,0))
        return np.round(np.array(rotated.exterior.coords)[:-1]*2-offset, 3).tolist()

    def rect(a, axes, left, right, start, end):
        return export(a + np.array([[left,start],[right,start],[right,end],[left,end]]) @ axes)

    floor = local(unit['floor'])
    walls = sh.union_all([local(g[0]) for g in unit['walls']])
    swings = [g for g in arcs if floor.contains(g.centroid)]
    decks, entries, windows = [], [], []
    for a, axes, length in edges(floor):
        section = sh.transform(walls, lambda pts: (pts-a) @ axes.T)
        # Balcony depth is 125 + 1275 mm to the outside of the door.
        depth = unit['scale']*.7
        if 30 < length < 63:
            for left, right in sections(section, depth+1, -10, length+10):
                # H in Tower 2B has an unfilled jamb outline at the deck edge.
                if 32 < length < 33 and 13 < left < 15 and right > length:
                    right = length - .15*unit['scale']/2
                if not (15 < right-left < 35 and left > 0 and right < length):
                    continue
                deck = sh.box(0, 0, length, depth)
                score = section.intersection(deck).area/deck.area
                decks.append((score, a, axes, length, left, right, section))
        for left, right in sections(section, 1, -6, length+6):
            # Corner windows can extend to the end of the facade.
            left, right = max(0, left), min(length, right)
            if 15.3 < right-left < 16.5:
                for swing in swings:
                    pts = (np.array(swing.coords)-a) @ axes.T
                    if np.ptp(pts[:,0]) > 14 and abs(pts[:,1].min()-1.45) < .4 and abs(
                            pts[:,0].mean()-(left+right)/2) < 4:
                        entries.append(rect(a, axes, left, right, 0, 1.6))
            if 8 < right-left < 42 and section.intersection(
                    sh.box(left, 0, right, 2.43)).area < .2*(right-left):
                windows.append(rect(a, axes, left, right, 0, 2.43))
    if not decks or len(entries) != 1:
        raise ValueError(f'Found {len(entries)} entrances and {len(decks)} decks')
    _, a, axes, length, left, right, section = min(decks, key=lambda item: item[0])
    unit['balcony'] = rect(a, axes, 0, length, 0, depth)
    unit['sideRails'] = [section.distance(sh.Point(x, depth/2)) > .6 for x in (0,length)]
    patio = rect(a, axes, left, right, depth, depth+2.43)
    unit['openings'] = [dict(points=entries[0], door=True, kind='entrance'),
                        dict(points=patio, door=True, kind='sliding' if right-left>24 else 'swing')]
    for points in windows:
        pane = sh.Polygon(points)
        if pane.intersection(sh.Polygon(unit['balcony'])).area > .1 * pane.area or any(
                pane.intersection(sh.Polygon(op['points'])).area > .25 * pane.area
                for op in unit['openings']):
            continue
        unit['openings'].append(dict(points=points, door=False))

    # A quarter-circle swing has two possible jamb lines. Accept only
    # the one with wall returns at both ends, just outside the swing.
    for arc in swings:
        if arc.length > 21:
            continue
        options = []
        for axis in (0, 1):
            axes = np.eye(2) if axis == 0 else np.eye(2)[::-1]
            coords = np.array(arc.coords) @ axes.T
            lo, hi = coords[:, 0].min(), coords[:, 0].max()
            profile = sh.transform(walls, lambda xy: xy @ axes.T)
            for y in [coords[:, 1].min()-.6, coords[:, 1].max()+.6]:
                for left, right in sections(profile, y, lo-4, hi+4):
                    error = abs(left-lo) + abs(right-hi)
                    if error > 3 or not 12 < right-left < 15.5:
                        continue
                    panel = rect(np.zeros(2), axes, left, right, y-.6, y+.6)
                    opening = local(panel)
                    if (floor.contains(opening) and opening.distance(floor.boundary)>1
                            and opening.intersection(walls).area < .12*opening.area):
                        options.append((error, panel))
        if options:
            unit['openings'].append(dict(points=min(options)[1], door=True))


def generate(page, plan):
    offset = register(page, plan['image'])
    drawings = page.get_drawings()
    # First half of the printed 0–8 metre scale bar.
    bar, = [v['rect'] for v in drawings if v['fill'] and .3 < v['fill'][0] < .5
            and v['items'][0][0] == 're' and 64 < v['rect'].width < 66]
    ppm = bar.width/4
    layers = fills(drawings, sky=True)
    floors = [g for c in (.82,.93) for g in sh.get_parts(layers[c]) if g.area > 300]
    dark = sh.set_precision(layers[.01], 0).buffer(0)
    cache, units = {}, {}
    for key, ref in plan['units'].items():
        p = sh.Point((ref['labelPoint']+offset)/2)
        floor, = [g for g in floors if g.contains(p)]
        angle = {31:25, 33:25, 39:-25, 41:-25}.get(page.number+1, 0) if int(key)<=7 else 0
        if angle not in cache:
            cache[angle] = (dimensions(drawings, angle, ppm), list(door_arcs(drawings, angle)),
                            list(swings(drawings, offset, 2*ppm, angle)))
        spans, arcs, interior_arcs = cache[angle]
        floor = sh.set_precision(floor, 0)
        local = rotate(floor, angle, origin=(0,0))
        walls = rotate(dark.intersection(floor.buffer(4, join_style='mitre')), angle, origin=(0,0))
        unit = reconstruct(local, walls, ppm, spans, offset, ([], []), angle, tolerance=.16)
        fit(unit, arcs, angle, offset)
        room_doors(unit, interior_arcs)
        units[key] = unit
    return units


if __name__ == '__main__':
    blocks = json.loads((ROOT/'floorplan_coords.json').read_text())['blocks']
    output = {}
    with fitz.open(sys.argv[1]) as doc:
        for block, base in blocks.items():
            for plan in [base, *base['floorVariants']]:
                page = doc[int(Path(plan['image']).stem)-101]
                output[block+'/'+plan['image']] = generate(page, plan)
                print(plan['image'], flush=True)
    (ROOT/'vectors.json').write_text(json.dumps(output, separators=(',', ':'))+'\n')
