"""Rebuild Hemma Sapphire floors and walls from the 20261211 brochure PDF.

Run python scripts/sapphire_vectors.py /path/to/HemmaSapphire.pdf from repo root.
The WebP is only used to register the cropped sheet. All geometry and
measurement constraints come from the PDF, in points until export.
"""
import json
import sys
from collections import defaultdict
from pathlib import Path
from statistics import median

import cv2
import fitz
import numpy as np
import shapely as sh

from room_doors import room_doors, swings
from shapely.affinity import rotate

ROOT = Path('public/data/estates/hemma-sapphire')


def register(page, image):
    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), colorspace=fitz.csGRAY)
    sheet = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width)
    crop = cv2.imread('public/' + image, cv2.IMREAD_GRAYSCALE)
    _, score, _, offset = cv2.minMaxLoc(cv2.matchTemplate(sheet, crop, cv2.TM_CCOEFF_NORMED))
    if score < .98:
        raise ValueError(f'{image}: brochure does not match crop ({score:.3f})')
    return np.array(offset)


def fills(drawings, *, sky=False):
    # CAD hatches are strips of closed triangles, sometimes split across paths.
    layers = defaultdict(list)
    for v in drawings:
        if not v['fill']:
            continue
        layer = round(v['fill'][0], 2)
        if layer not in (.01, .82, .93):
            continue
        if sky and layer == .01 and len(v['items']) > 36:
            continue  # outlined annotations
        path = []
        for item in v['items']:
            if sky and item[0] == 're':
                layers[layer].append(sh.box(*item[1]))
            if item[0] != 'l':
                continue
            _, start, end = item
            if not path or path[-1] != start:
                path = [start]
            path.append(end)
            if end == path[0]:
                if len(path) >= 4 and (not sky or sh.Polygon(path).is_valid):
                    layers[layer].append(sh.Polygon(path))
                path = []
    # Heal seams left by PDF rounding between adjacent triangles (under
    # 16 mm on the printed scale). Never bridge a door or a window.
    seam = .17 if sky else .15
    return {k: sh.union_all(parts, grid_size=.01).buffer(seam, join_style='mitre')
            .buffer(-seam, join_style='mitre').simplify(.09) for k, parts in layers.items()}


def row_key(rows, value, tolerance):
    return next((k for k in rows if abs(k - value) < tolerance), value)


def dimensions(drawings, words, angle=0):
    transform = fitz.Matrix(angle)
    # The small red circles mark witness-line intersections. Consecutive
    # centres in each row/column form the dimension chains.
    ticks = [defaultdict(set), defaultdict(set)]
    for v in drawings:
        c, r = v['color'], v['rect']
        if not (c and c[0] > .9 and c[1] < .2 and v['items'][0][0] == 'c'
                and 2 < r.width < 3 and abs(r.width-r.height) < .1):
            continue
        x, y = round((r.x0+r.x1)/2, 2), round((r.y0+r.y1)/2, 2)
        if angle:
            x, y = fitz.Point(x, y) * transform
            ticks[0][row_key(ticks[0], y, .17)].add(x)
            ticks[1][row_key(ticks[1], x, .17)].add(y)
        else:
            ticks[0][y].add(x)
            ticks[1][x].add(y)
    labels = [(int(w[4]), ((w[0]+w[2])/2, (w[1]+w[3])/2)) for w in words
              if w[4].isascii() and w[4].isdigit() and 50 <= int(w[4]) <= 10000]
    if angle:
        labels = [(mm, fitz.Point(*pt) * transform) for mm, pt in labels]
    candidates = []
    for axis, rows in enumerate(ticks):
        for cross, row in rows.items():
            values = sorted(row)
            for lo, hi in zip(values, values[1:]):
                for mm, centre in labels:
                    dx = abs(centre[axis] - (lo+hi)/2)
                    dy = abs(centre[1-axis] - cross)
                    if dx < 7 and dy < 9:
                        candidates.append((dx+dy*.35, axis, lo, hi, mm))
    # Infer printed scale only from long spans with centred labels.
    ppm = median((hi-lo)*1000/mm for score, _, lo, hi, mm in candidates
                 if score < 4 and mm >= 1200 and 12 < (hi-lo)*1000/mm < 28)
    spans = [c for c in sorted(candidates) if abs(c[3]-c[2]-c[4]*ppm/1000) < .17]
    return ppm, spans


def solve(values, spans, ppm, tolerance=.105):
    # Collapse duplicate PDF coordinates and solve matched face-to-face
    # distances as a graph. Keep the centroid fixed to retain registration.
    ordered = []
    alias = {}
    for v in sorted(set(values)):
        if not ordered or v-ordered[-1] > .15:
            ordered.append(v)
        alias[v] = ordered[-1]
    edges = defaultdict(dict)
    for _, lo, hi, mm in spans:
        a, b = [min(ordered, key=lambda x: abs(x-t)) for t in (lo, hi)]
        if max(abs(lo-a), abs(hi-b)) > tolerance or abs(b-a-mm*ppm/1000) > .17:
            continue
        edges[a].setdefault(b, mm)
        edges[b].setdefault(a, -mm)
    result = {v: v for v in ordered}
    seen = set()
    for root in edges:
        if root in seen:
            continue
        positions = {root: 0}
        queue = [root]
        for v in queue:
            for other, mm in edges[v].items():
                if other not in positions:
                    positions[other] = positions[v] + mm * ppm/1000
                    queue.append(other)
        origin = np.mean([v-d for v, d in positions.items()])
        if max(abs(v-d-origin) for v, d in positions.items()) < .2:
            result.update({v: origin+d for v, d in positions.items()})
            seen.update(positions)
    return {v: result[w] for v, w in alias.items()}, len(seen)


def frames(drawings, angle=0):
    transform = fitz.Matrix(angle)
    jambs, arcs = [], []
    for v in drawings:
        if not v['color'] or max(v['color']) > .3:
            continue
        r = v['rect']
        item = v['items'][0]
        if angle and item[0] == 'qu':
            r = (item[1] * transform).rect
        elif angle and item[0] == 'c':
            r = fitz.Rect()
            for pt in item[1:]:
                r.include_point(pt * transform)
        elif angle:
            continue
        if item[0] in ('re', 'qu') and 1.1 < min(r.width, r.height) < 1.6 and max(r.width, r.height) < 4:
            jambs.append(r)
        if v['items'][0][0] == 'c' and 8 < r.width < 24 and abs(r.width-r.height) < .3:
            arcs.append(sh.box(*r))
    return jambs, arcs


def openings(frames, floor, dark, ppm):
    # Only span two matching jambs backed by solid walls. A mullion
    # between them is not a wall. Door swings distinguish windows.
    jambs, arcs = frames
    bounds = floor.buffer(.1*ppm)
    for axis in (0, 1):
        rows = defaultdict(list)
        for r in jambs:
            if not bounds.intersects(sh.box(*r)):
                continue
            if not 1.1 < r[axis+2]-r[axis] < 1.6:
                continue
            pair = (round(r[1-axis], 2), round(r[3-axis], 2))
            similar = next((k for k in rows if max(abs(a-b) for a,b in zip(k,pair)) < .17), pair)
            rows[similar].append((r[axis], r[axis+2]))
        for (low, high), row in rows.items():
            cross = (low+high)/2
            for start, _ in row:
                for _, end in row:
                    if not .52*ppm < end-start < 2.4*ppm:
                        continue
                    def point(t):
                        return sh.Point((cross, t) if axis else (t, cross))
                    if not (dark.contains(point(start-.22)) and dark.contains(point(end+.22))):
                        continue
                    rect = sh.box(low,start,high,end) if axis else sh.box(start,low,end,high)
                    if dark.intersection(rect).area > .03 * rect.area:
                        continue
                    door = any(arc.distance(rect) < .25 for arc in arcs)
                    if door or high-low > 2.5:
                        yield rect, door


def reconstruct(floor, dark, ppm, spans, offset, frames, angle=0, tolerance=.105):
    gaps = list(openings(frames, floor, dark, ppm))
    # Include exterior faces and shared walls, but exclude detached neighbours.
    zone = floor.buffer(.31*ppm, join_style='mitre')
    parts = [g for g in sh.get_parts(dark.intersection(zone)) if g.area > .4 and g.distance(floor)<.03]
    shapes = [floor, *parts, *(rect for rect, _ in gaps)]
    coords = sh.get_coordinates(shapes)
    axes = [solve(coords[:,i], [(score, lo, hi, mm) for score, axis, lo, hi, mm in spans if axis == i], ppm, tolerance)
            for i in (0, 1)]

    def export(ring):
        values = np.array([[axes[i][0][v] for i, v in enumerate(pt)] for pt in list(ring.coords)[:-1]])
        if angle:
            c, s = np.cos(np.radians(angle)), np.sin(np.radians(angle))
            values = values @ np.array([[c, -s], [s, c]])
        return np.round(values * 2 - offset, 3).tolist()

    def rebuild(g):
        rebuilt = sh.Polygon(export(g.exterior), [export(r) for r in g.interiors])
        return sh.set_precision(sh.make_valid(rebuilt), .001).simplify(.04)

    def ring(r):
        return list(r.coords)[:-1]

    base = max(sh.get_parts(rebuild(floor)), key=lambda g: g.area)
    walls = sh.union_all([rebuild(g) for g in parts])
    return dict(floor=ring(base.exterior), scale=round(ppm*2, 5),
                openings=[dict(points=export(rect.exterior), door=door) for rect, door in gaps],
                faces=sum(n for _, n in axes),
                walls=[[ring(g.exterior), *map(ring, g.interiors)]
                       for g in sh.get_parts(walls) if g.area > 2 and g.distance(base) < 1])


def exterior(unit, labels, angle):
    """Find the outer deck edge near BAL/BAL&UP and its opening in the facade."""
    scale = unit['scale']

    def local(g):
        return rotate(g, angle, origin=(0, 0)) if angle else g

    floor = local(sh.Polygon(unit['floor']))
    walls = local(sh.union_all([sh.Polygon(g[0], g[1:]) for g in unit['walls']]))
    label, = [local(p) for p in labels if floor.contains(local(p))]
    ring = list(floor.simplify(.55).exterior.coords)
    edges = [sh.LineString([a, b]) for a, b in zip(ring, ring[1:])]
    front = min((e for e in edges if e.length > 1.5*scale), key=label.distance)
    a, b = np.array(front.coords)
    tangent = np.rint((b-a)/front.length)
    normal = tangent[::-1]*[1, -1]
    if (np.array(label.coords[0])-a) @ normal < 0:
        normal = -normal
    axes = np.stack([tangent, normal])
    width = front.length
    depth = min(y for x, y in (np.array(ring)-a) @ axes.T
                if -4 < x < width+4 and .8*scale < y < 1.7*scale)
    deck = sh.box(0, 0, width, depth)
    structure = sh.transform(walls, lambda xy: (xy-a) @ axes.T)
    # Probe just inside the wall to find both jambs, even on sliding doors
    # that have no swing arc. Keep the sidelight if it shares the opening.
    probe = sh.LineString([(-.6*scale, depth+2), (width+.6*scale, depth+2)])
    gaps = sh.get_parts(probe.difference(structure))
    gap = max((g for g in gaps if 0 < g.centroid.x < width), key=lambda g: g.length)
    if not (1.5*scale < gap.length < 2.8*scale and deck.contains(
            sh.Point((np.array(label.coords[0])-a) @ axes.T))):
        raise ValueError('Check balcony registration')

    def project(xy):
        return np.round(rotate(sh.Point(xy), -angle, origin=(0, 0)).coords[0], 3).tolist()

    def world(x, y):
        return project(a + x*tangent + y*normal)

    unit['balcony'] = [world(0, 0), world(width, 0), world(width, depth), world(0, depth)]
    unit['sideRails'] = [structure.distance(sh.Point(x, depth/2)) > 1 for x in (0, width)]
    x0, _, x1, _ = gap.bounds
    patio = [world(x, y) for x, y in [(x0, depth), (x1, depth),
             (x1, depth+.15*scale), (x0, depth+.15*scale)]]
    # All swing-door layouts in the brochure (PDF p.168) have a narrower
    # double-leaf opening. Wider assemblies are sliding doors.
    kind = 'swing' if gap.length < 2*scale else 'sliding'
    external = [dict(points=patio, door=True, kind=kind)]
    for op in unit['openings']:
        rect = sh.Polygon(op['points'])
        if any(sh.Polygon(other['points']).intersection(rect).area > .5*rect.area for other in external):
            continue
        if (op['door'] and abs(rect.length/2/scale - 1.2) < .04
                and local(rect).distance(floor.boundary) < 2):
            op['kind'] = 'entrance'
        external.append(op)
    if not any(op.get('kind') == 'entrance' for op in external):
        # The rotated wing can lack rectangular jamb symbols. Find the
        # 1100 mm gap opposite the balcony, supported by walls at both ends.
        candidates = [e for e in edges if abs(e.length/scale - 1.1) < .02
                      and all(walls.distance(sh.Point(p)) < 1 for p in e.coords)]
        edge = max(candidates, key=label.distance)
        p, q = np.array(edge.coords)
        step = (q-p)[::-1]*[1,-1]/edge.length*.1*scale
        if not floor.contains(sh.Point((p+q)/2+step)):
            step = -step
        external.append(dict(points=[project(v) for v in (p,q,q+step,p+step)], door=True, kind='entrance'))
    unit['openings'] = external


def generate(doc, plan):
    page = doc[int(Path(plan['image']).stem)-1]
    offset = register(page, plan['image'])
    drawings = page.get_drawings()
    layers = fills(drawings)
    ppm, spans = dimensions(drawings, page.get_text('words'))
    balcony_labels = [sh.Point(w[0]+w[2]-offset[0], w[1]+w[3]-offset[1])
                      for w in page.get_text('words') if w[4] in ('BAL', 'BAL&UP')]
    floors = [g for c in (.82, .93) for g in sh.get_parts(layers[c]) if g.area>100]
    frame_data = frames(drawings)
    # Wing 1A has two grids. Solve the oblique wing in local axes,
    # then rotate it back to the original plate for overlay and rendering.
    angle = 31
    oblique = None
    interior_arcs = {}
    units = {}
    for key, unit in plan['units'].items():
        centre = sh.Point((unit['labelPoint'] + offset)/2)
        floor = next((g for g in floors if g.contains(centre)), None)
        if floor is None:
            raise ValueError(f"{plan['image']}: no floor polygon for {key}")
        tilted = page.number + 1 in (30, 32, 35) and int(key) >= 6
        if tilted:
            if oblique is None:
                _, tilted_spans = dimensions(drawings, page.get_text('words'), angle)
                oblique = (rotate(layers[.01], angle, origin=(0,0)), tilted_spans, frames(drawings, angle))
            dark, tilted_spans, jambs = oblique
            local = rotate(floor, angle, origin=(0,0))
            units[key] = reconstruct(local, dark, ppm, tilted_spans, offset, jambs, angle)
        else:
            units[key] = reconstruct(floor, layers[.01], ppm, spans, offset, frame_data)
        rotation = angle if tilted else 0
        exterior(units[key], balcony_labels, rotation)
        if rotation not in interior_arcs:
            interior_arcs[rotation] = list(swings(drawings, offset, 2*ppm, rotation))
        room_doors(units[key], interior_arcs[rotation])
    print(page.number+1, round(ppm,3), len(spans), len(units), len(floors), flush=True)
    return units


if __name__ == '__main__':
    doc = fitz.open(sys.argv[1])
    blocks = json.loads((ROOT/'floorplan_coords.json').read_text())['blocks']
    output = {}
    for block, base in blocks.items():
        for plan in [base, *base['floorVariants']]:
            output[block + '/' + plan['image']] = generate(doc, plan)
    (ROOT/'vectors.json').write_text(json.dumps(output, separators=(',', ':'))+'\n')
