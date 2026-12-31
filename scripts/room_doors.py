"""Match interior swing arcs to wall openings in both HKHS brochures."""
import numpy as np
import shapely as sh


def swings(drawings, offset, scale, angle):
    """Return hinge and two leaf tips, in the same plate pixels as the model."""
    c, s = np.cos(np.radians(angle)), np.sin(np.radians(angle))
    basis = np.array([[c, -s], [s, c]])
    for v in drawings:
        if not v['color'] or max(v['color']) > .3:
            continue
        path = v['items']
        if len(path) == 1 and path[0][0] == 'c':
            a, b, d, e = map(np.array, path[0][1:])
            points = np.array([a, (a+3*b+3*d+e)/8, e])
        elif 7 <= len(path) <= 14 and all(i[0] == 'l' for i in path):
            points = np.array([i[1] for i in path] + [path[-1][2]])
            # Exclude short jamb strokes sometimes appended to Sky polylines.
            start, end = np.unravel_index(np.argmax(np.linalg.norm(
                points[:, None] - points, axis=2)), (len(points), len(points)))
            points = points[start:end+1]
            if len(points) < 7:
                continue
        else:
            continue
        xy = points @ basis.T
        p, q = xy[0], xy[-1]
        r, t = abs(q-p)
        if abs(r-t) > .45 or not .6*scale < r*2 < .82*scale:
            continue
        for pivot in ([p[0], q[1]], [q[0], p[1]]):
            radii = np.linalg.norm(xy-pivot, axis=1)
            if np.max(abs(radii-(r+t)/2)) < .38:
                yield (np.array([pivot, p, q]) @ basis)*2 - offset
                break


def recover_gap(arc, solid, floor, scale):
    """If the jamb symbols are missing, require wall returns at both ends."""
    pivot, p, q = arc
    options = []
    for closed, opened in [(p, q), (q, p)]:
        width = np.linalg.norm(closed-pivot)
        x = (closed-pivot)/width
        y = (opened-pivot)/np.linalg.norm(opened-pivot)
        for depth in (.075, .1):
            half = depth*scale/2
            origin = pivot - y*half
            probe = sh.LineString([origin-x*scale*.21, origin+x*(width+scale*.21)])
            for line in sh.get_parts(probe.difference(solid)):
                a, b = np.array(line.coords)[[0, -1]]
                left, right = (origin-a)@x, (b-origin)@x-width
                if not all(.005*scale < gap < .14*scale for gap in (left, right)):
                    continue
                panel = sh.Polygon([a-y*half, b-y*half, b+y*half, a+y*half])
                if not floor.covers(panel) or panel.intersection(solid).area > .1*panel.area:
                    continue
                options.append((abs(left-right), panel))
    if options:
        return min(options, key=lambda pair: pair[0])[1]


def room_doors(unit, arcs):
    scale = unit['scale']
    floor = sh.Polygon(unit['floor'])
    solid = sh.union_all([sh.Polygon(w[0], w[1:]) for w in unit['walls']])
    outside = sh.union_all([sh.Polygon(g['points']) for g in unit['openings'] if g.get('kind')])
    interiors = [g for g in unit['openings'] if g['door'] and not g.get('kind')]
    seen = []
    for arc in arcs:
        pivot, p, q = arc
        if not floor.contains(sh.Point(arc.mean(axis=0))) or outside.distance(sh.Point(pivot)) < .15*scale:
            continue
        if any(np.linalg.norm(pivot-h) < 1 for h in seen):
            continue
        seen.append(pivot)
        candidates = []
        for op in interiors:
            panel = sh.Polygon(op['points'])
            for tip in (p, q):
                error = panel.centroid.distance(sh.Point((tip+pivot)/2))
                error += max(panel.distance(sh.Point(t)) for t in (pivot, tip))
                if error < .24*scale:
                    candidates.append((error, op))
        if candidates:
            op = min(candidates, key=lambda pair: pair[0])[1]
            interiors.remove(op)
        else:
            panel = recover_gap(arc, solid, floor, scale)
            if panel is None:
                continue
            op = dict(points=np.round(panel.exterior.coords, 3).tolist()[:-1], door=True)
            unit['openings'].append(op)
        # Put the hinge end first. The renderer inverts the plan's Y axis.
        panel = np.array(op['points'])
        if np.linalg.norm(panel[0]-panel[1]) < np.linalg.norm(panel[1]-panel[2]):
            panel = panel[[0, 3, 2, 1]]
        if np.linalg.norm(panel[0]-pivot) > np.linalg.norm(panel[1]-pivot):
            panel = panel[[1, 0, 3, 2]]
        op['points'] = panel.tolist()
        x = panel[1]-panel[0]
        y = max((p-pivot, q-pivot), key=lambda t: abs(x[0]*t[1]-x[1]*t[0]))
        op['swing'] = 1 if x[1]*y[0] > x[0]*y[1] else -1

    # Some legacy "door" candidates were glazing next to a balcony arc.
    # Keep only one opening per position and never invent a hinge for a window.
    for op in interiors:
        panel = sh.Polygon(op['points'])
        if any(g.get('swing') and sh.Polygon(g['points']).centroid.distance(panel.centroid) < 1
               for g in unit['openings']):
            unit['openings'].remove(op)
        elif panel.distance(floor.boundary) < .12*scale:
            op['door'] = False
