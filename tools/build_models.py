#!/usr/bin/env python3
"""Build every ARgeometry 3D model with Sculta.

    python3 tools/build_models.py            # uses `sculta` from PATH or ~/.local/bin/sculta
    SCULTA=/path/to/sculta python3 tools/build_models.py

Writes app/models/<body>/*.glb, app/models.js (manifest: frames, hotspots, section areas,
catalogue drawings) and keeps every generated Sculta-Pipe script in build/scripts/.
Each GLB also gets study overlays for AR (tools/overlay.py): an info plate with formulas
and, for bodies, dimension labels. They are drawn with Pillow because Sculta's text3d
has no Cyrillic.
"""
import json
import math
import os
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geom import (Poly, add, classify, cone_poly, cross, cube, cylinder_poly, dodecahedron, dot,  # noqa: E402
                  find_net, chain_tree, fold_angles, icosahedron, length, mean, mul, net_frame, ngon,
                  octahedron, polygon_area, quad_pyramid, section_polygon, sphere_poly, sub, tetrahedron,
                  to_gltf, tri_prism, unit)
import overlay  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'app')
MODELS = os.path.join(APP, 'models')
SCRIPTS = os.path.join(ROOT, 'build', 'scripts')
SCULTA = os.environ.get('SCULTA') or shutil.which('sculta') or os.path.expanduser('~/.local/bin/sculta')

INK = (0.06, 0.07, 0.16)
BODY = (0.16, 0.33, 0.93)
CORAL = (1.0, 0.33, 0.27)
CORAL_DARK = (0.72, 0.10, 0.08)
NET = [(0.27, 0.47, 0.98), (1.0, 0.78, 0.18), (1.0, 0.42, 0.36), (0.18, 0.70, 0.78), (0.62, 0.45, 0.95), (0.98, 0.58, 0.22)]
NET_STEPS = 7

JOBS = []       # (script path, glb path, source, overlay or None)
MANIFEST = {}

# ---------- Sculta-Pipe snippets ----------

def f3(p): return f'({p[0]:.6f}, {p[1]:.6f}, {p[2]:.6f})'


def mat(name, rgb, alpha=1.0):
    a = f', alpha={alpha}' if alpha < 1 else ''
    return f'mat("{name}", color=({rgb[0]:.3f}, {rgb[1]:.3f}, {rgb[2]:.3f}){a}, roughness=0.55)'


def solid(planes, big=1.0):
    s = f'box({big}, {big}, {big})'
    for n, d in planes:
        s += f'\n  | bisect(normal={f3(n)}, offset={d:.6f})'
    return s


def slab(poly, n, t, lift=(0, 0, 0)):
    """Thin plate of thickness t on a planar convex polygon (CCW about n).

    Sculta's rot(a, b, 0) is Ry(b)·Rx(a), so the plate is drawn in the XY plane with extrude2d
    and turned until its z axis becomes n."""
    c = add(mean(poly), lift)
    a = math.asin(max(-1.0, min(1.0, -n[1])))
    b = math.atan2(n[0], n[2]) if abs(math.cos(a)) > 1e-9 else 0.0
    e1 = (math.cos(b), 0.0, -math.sin(b))
    e2 = (math.sin(a) * math.sin(b), math.cos(a), math.sin(a) * math.cos(b))
    uv = [(dot(sub(add(p, lift), c), e1), dot(sub(add(p, lift), c), e2)) for p in poly]
    pts = ', '.join(f'({u:.6f}, {v:.6f})' for u, v in uv)
    return (f'extrude2d([{pts}], {-t / 2:.6f}, {t / 2:.6f})\n  | rot({math.degrees(a):.5f}, {math.degrees(b):.5f}, 0)'
            f' | move({c[0]:.6f}, {c[1]:.6f}, {c[2]:.6f})')


def tube_list(segs, r, joints=()):
    items = [f'tube([{f3(a)}, {f3(b)}], r={r})' for a, b in segs]
    items += [f'sphere({r * 1.35:.5f}, segs=12, rings=6, at={f3(p)})' for p in joints]
    return '[\n  ' + ',\n  '.join(items) + '\n]'


def loop_tube(pts, r):
    return f'tube([{", ".join(f3(p) for p in pts + [pts[0]])}], r={r})'


def plain(name):
    return name.replace('₁', '1')


def label_list(items, h=0.018):
    out = []
    for text, p in items:
        out.append(f'text3d("{plain(text)}", height={h}, depth=0.002) | rot(90, 0, 0) | move({p[0]:.5f}, {p[1]:.5f}, {p[2]:.5f})')
    return '[\n  ' + ',\n  '.join(out) + '\n]'


def job(rel, lines, ov=None):
    """Queue one scene: rel is 'cube/body' -> app/models/cube/body.glb. ov: study overlay (see apply_overlay)."""
    src = '\n'.join(lines) + '\n'
    script = os.path.join(SCRIPTS, rel + '.sculta')
    glb = os.path.join(MODELS, rel + '.glb')
    JOBS.append((script, glb, src, ov))
    return 'models/' + rel + '.glb'

# ---------- study overlays: plate with formulas, dimension lines and labels ----------


def num(x, d=1):
    """Russian number: 2400, 1546,4."""
    if abs(x - round(x)) < 1e-6:
        return str(int(round(x)))
    return f'{x:.{d}f}'.replace('.', ',')


def eq(x, d=1):
    return ('= ' if abs(x - round(x)) < 1e-6 else '≈ ') + num(x, d)


def dim(text, segs, dots, center, elev):
    return {'text': text, 'segs': segs, 'dots': dots, 'center': center, 'elev': elev}


def edge_dim(P, text, c):
    """Dimension of the front-most horizontal edge, drawn 3 cm outside the body."""
    best = None
    for a, b in P.E:
        p, q = P.V[a], P.V[b]
        d = sub(q, p)
        if abs(d[2]) > 0.25 * length(d):
            continue
        m = mean([p, q])
        key = (round(m[1], 3), m[2])
        if best is None or key < best[0]:
            best = (key, p, q, m)
    _, p, q, m = best
    o = sub(m, c)
    out = unit((o[0], o[1], 0))
    A, B = add(p, mul(out, 0.03)), add(q, mul(out, 0.03))
    segs = [(A, B), (add(p, mul(out, 0.006)), add(A, mul(out, 0.008))), (add(q, mul(out, 0.006)), add(B, mul(out, 0.008)))]
    mid = mean([A, B])
    if m[2] < 0.01:                       # edge on the table: the label stands in front of the line
        center = (mid[0] + out[0] * 0.024, mid[1] + out[1] * 0.024, 0.012)
        return dim(text, segs, [A, B], center, 60)
    center = (mid[0], mid[1], mid[2] - 0.02)
    return dim(text, segs, [A, B], center, 80)


def height_dim(text, top, y0, x_base, x_line):
    """Vertical dimension on the left: from the table (z = 0) to the point top."""
    H = top[2]
    A, B = (x_line, y0, 0.0), (x_line, y0, H)
    segs = [(A, B), ((x_base - 0.006, y0, 0.0), (x_line - 0.008, y0, 0.0)), ((top[0] - 0.006, y0, H), (x_line - 0.008, y0, H))]
    return dim(text, segs, [A, B], (x_line - 0.05, y0, H / 2), 80)


def radius_dim(text, O, A, floor=True):
    """Radius OA pointing to the viewer, label just in front of A."""
    if floor:
        center = (A[0], A[1] - 0.036, 0.012)
        lead = (A[0], A[1] - 0.028, 0.002)
        return dim(text, [(O, A), (A, lead)], [O, A], center, 60)
    center = (A[0], A[1] - 0.04, A[2])
    return dim(text, [(O, A), (A, (A[0], A[1] - 0.038, A[2]))], [O, A], center, 80)


def slant_dim(text, S, A, toward):
    """A slanted segment (generatrix) with the label to the side, joined by a leader."""
    m = mean([S, A])
    center = add(m, toward)
    edge = (center[0] - overlay.LABEL_M[0] / 2, center[1], center[2])
    return dim(text, [(S, A), (m, edge)], [S, A], center, 80)


def dims_lines(dims):
    segs = [s for d in dims for s in d['segs']]
    dots = [p for d in dims for p in d['dots']]
    items = [f'tube([{f3(a)}, {f3(b)}], r=0.0011)' for a, b in segs]
    items += [f'sphere(0.0028, segs=12, rings=6, at={f3(p)})' for p in dots]
    return f'dims = [\n  ' + ',\n  '.join(items) + f'\n] | {mat("dims", CORAL_DARK)}'


def label_cards(dims):
    return [(d['text'], overlay.card(d['center'], overlay.LABEL_M, d['elev'])) for d in dims]


def info_overlay(points, title, lines, labels=()):
    """Overlay spec: plate to the right of points (and of the labels), plus the labels themselves."""
    pts = list(points) + [p for _, cs in labels for p in cs]
    return {'plate': (title, lines), 'plate_corners': overlay.plate_corners(pts, 0.04), 'labels': list(labels)}


def apply_overlay(glb, ov):
    texts = [t for t, _ in ov['labels']]
    png, uvs, _ = overlay.atlas(ov['plate'], texts)
    groups = [('info', [(ov['plate_corners'], uvs['plate'])])]
    if texts:
        groups.append(('dimtext', [(cs, uvs[i]) for i, (_, cs) in enumerate(ov['labels'])]))
    overlay.add_overlay(glb, png, groups)


def plate_points(ov):
    return list(ov['plate_corners']) + [p for _, cs in ov['labels'] for p in cs]

# ---------- bodies ----------

def label_pos(p, c, vertex=True, k=0.024):
    """Vertices: push the label outwards from the centre. Other points (O, H, M…): a fixed front-left offset."""
    if vertex:
        d = sub(p, c)
        q = add(p, mul(unit((d[0], d[1], d[2] * 0.6)), k))
    else:
        q = add(p, (-0.016, -0.012, 0.012))
    return (q[0], q[1], max(q[2], 0.012))


class Body:
    def __init__(self, key, poly, expr=None, smooth=False, extras=(), points=(), rims=(), labels=True, approx=None,
                 info=None, dims=()):
        self.key = key
        self.info = info                      # texts for the AR plate (see INFO in main)
        self.dims = list(dims)                # dimension lines with labels
        self.poly = poly                      # exact polyhedron, or a fine approximation of a round body
        self.expr = expr or solid(poly.planes())
        self.smooth = smooth
        self.extras = list(extras)            # coral segments: heights, diagonals, radii
        self.points = list(points)            # extra named points: (name, pos)
        self.rims = list(rims)                # closed loops drawn as edges (round bodies)
        self.labels = labels
        self.approx = approx or poly          # polyhedron used for nets / sections

    def shade(self):
        return 'smooth(40)' if self.smooth else 'flat()'

    def edge_lines(self, r):
        if self.rims:
            return '[\n  ' + ',\n  '.join(loop_tube(l, r) for l in self.rims) + '\n]'
        P = self.poly
        return tube_list([(P.V[a], P.V[b]) for a, b in P.E], r, joints=P.V)

    def named_points(self):
        P = self.poly
        pts = [] if self.rims else [(n, v, True) for n, v in zip(P.names, P.V) if n]
        return pts + [(n, v, False) for n, v in self.points]


def build_body(b):
    c = mean(b.poly.V) if not b.rims else (0, 0, max(v[2] for v in b.poly.V) / 2)
    lines = [f'# ARgeometry: {b.key}, body', f'body = {b.expr}\n  | {b.shade()} | {mat("body", BODY, 0.55)}',
             f'edges = {b.edge_lines(0.0022)} | {mat("edges", INK)}']
    if b.extras:
        lines.append(f'extra = {tube_list(b.extras, 0.0019)} | {mat("extra", CORAL)}')
    hot = []
    pts = b.named_points() if b.labels else []
    if pts:
        placed = [(n, label_pos(p, c, vx)) for n, p, vx in pts]
        lines.append(f'labels = {label_list(placed)} | {mat("labels", INK)}')
        hot = [{'t': n, 'p': [round(x, 4) for x in to_gltf(add(q, (0, -0.002, 0)))]} for n, q in placed]
    if b.dims:
        lines.append(dims_lines(b.dims))
    inf = b.info
    cards = label_cards(b.dims)
    body_pts = list(b.poly.V) + [p for d in b.dims for s in d['segs'] for p in s] + [p for _, cs in cards for p in cs]
    ov = info_overlay(body_pts, inf['name'], [(inf['dims'], 'muted')] + inf['calc'] + [(inf['foot'], 'muted')], cards)
    src = job(f'{b.key}/body', lines, ov)
    return {'src': src, 'hotspots': hot, 'extra': bool(b.extras), 'dims': bool(b.dims),
            'view': view_of(body_pts), 'viewInfo': view_of(body_pts + plate_points(ov))}


def view_of(points):
    lo = [min(p[i] for p in points) for i in range(3)]
    hi = [max(p[i] for p in points) for i in range(3)]
    c = [(lo[i] + hi[i]) / 2 for i in range(3)]
    r = max(length(sub(p, c)) for p in points)
    return {'target': [round(x, 4) for x in to_gltf(c)], 'radius': round(r, 4)}

# ---------- nets ----------

def build_net(b, tree=None, colors=None, info=None):
    P = b.approx
    parent, order, ang = tree or find_net(P)
    frames, allpts, scenes = [], [], []
    t = 0.003
    for k in range(NET_STEPS):
        s = k / (NET_STEPS - 1)
        faces = net_frame(P, parent, order, ang, s)
        lines = [f'# ARgeometry: {b.key}, net folded {round(s * 100)}%']
        for i, f in enumerate(order):
            poly = faces[f]
            n = unit(cross(sub(poly[1], poly[0]), sub(poly[2], poly[0])))
            col = colors(f) if colors else i % len(NET)
            lines.append(f'f{i} = {slab(poly, n, t, lift=(0, 0, t / 2))}\n  | flat() | {mat(f"net{col}", NET[col])}')
            allpts += poly
        scenes.append((k, s, lines))
    inf = info.info if info else b.info
    for k, s, lines in scenes:           # the plate stays in one place while the net folds
        state = 'Развёртка лежит на плоскости' if k == 0 else 'Развёртка сложилась в тело' if k == NET_STEPS - 1 \
            else f'Сложено на {round(s * 100)}%'
        ov = info_overlay(allpts, 'Развёртка ' + inf['gen'], inf['net'] + [(state, 'muted')])
        frames.append(job(f'{b.key}/net_{k}', lines, ov))
    return {'frames': frames, 'view': view_of(allpts), 'viewInfo': view_of(allpts + plate_points(ov))}

# ---------- sections ----------

def build_sections(b, families):
    out = []
    P = b.approx
    for fam in families:
        frames = []
        for param in fam['params']:
            n, d = fam['plane'](param)
            n = unit(n)
            poly = fam['poly'](n, d) if 'poly' in fam else section_polygon(P, n, d)
            area = polygon_area(poly, n)
            shape = fam['name'](param, poly) if 'name' in fam else classify(poly)
            lines = [f'# ARgeometry: {b.key}, section "{fam["title"]}" at {fam["label"](param)}',
                     f'lower = {b.expr}\n  | bisect(normal={f3(n)}, offset={d:.6f})\n  | {b.shade()} | {mat("body", BODY, 0.9)}',
                     f'upper = {b.expr}\n  | bisect(normal={f3(mul(n, -1))}, offset={-d:.6f})\n  | {b.shade()} | {mat("ghost", BODY, 0.14)}',
                     f'section = {slab(poly, n, 0.0016)}\n  | flat() | {mat("section", CORAL)}',
                     f'outline = {loop_tube(poly, 0.0017)} | {mat("outline", CORAL_DARK)}',
                     f'edges = {b.edge_lines(0.0014)} | {mat("edges", INK)}']
            inf = b.info
            ov = info_overlay(b.poly.V, 'Сечение ' + inf['gen'], [
                (f'{fam["title"]} · {fam["label"](param)}', 'muted'), (shape[0].upper() + shape[1:], 'accent'),
                (f'S ≈ {num(area * 1e4)} см²', 'key'), (inf['dims'], 'muted')])
            src = job(f'{b.key}/sec_{fam["id"]}_{len(frames)}', lines, ov)
            frames.append({'src': src, 'shape': shape, 'area': round(area * 1e4, 1), 'label': fam['label'](param),
                           'n': len(poly)})
        out.append({'id': fam['id'], 'title': fam['title'], 'hint': fam['hint'], 'frames': frames,
                    'view': view_of(b.poly.V), 'viewInfo': view_of(list(b.poly.V) + plate_points(ov))})
    return out

# ---------- catalogue drawings (textbook style SVG, hidden edges dashed) ----------

VIEW = unit((0.42, -1.0, 0.5))


def thumb(P, feature_deg=25, loops=(), extra=()):
    fwd = mul(VIEW, -1)
    right = unit(cross(fwd, (0, 0, 1)))
    up = cross(right, fwd)
    pr = lambda p: (dot(p, right), -dot(p, up))
    edge_faces = {}
    for fi, f in enumerate(P.F):
        for a, b in zip(f, f[1:] + f[:1]):
            edge_faces.setdefault((min(a, b), max(a, b)), []).append(fi)
    front = [dot(P.normal(fi), VIEW) > 1e-9 for fi in range(len(P.F))]
    cosf = math.cos(math.radians(feature_deg))
    loop_edges = set()
    for l in loops:
        for a, b in zip(l, l[1:] + l[:1]):
            loop_edges.add((min(a, b), max(a, b)))
    vis, hid = [], []
    for e, fs in edge_faces.items():
        f1, f2 = fs
        feature = dot(P.normal(f1), P.normal(f2)) < cosf or e in loop_edges
        sil = front[f1] != front[f2]
        if sil or (feature and (front[f1] or front[f2])):
            vis.append(e)
        elif feature:
            hid.append(e)
    pts = [pr(v) for v in P.V]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    pad = 0.02
    x0, y0 = min(xs) - pad, min(ys) - pad
    w, h = max(xs) - x0 + pad, max(ys) - y0 + pad
    S = 100 / max(w, h)
    ox, oy = (100 - w * S) / 2, (100 - h * S) / 2
    q = lambda p: (round((p[0] - x0) * S + ox, 1), round((p[1] - y0) * S + oy, 1))

    def path(edges):
        segs = []
        for a, b in edges:
            (x1, y1), (x2, y2) = q(pts[a]), q(pts[b])
            segs.append(f'M{x1} {y1}L{x2} {y2}')
        return ''.join(segs)

    ex = ''.join(f'M{q(pr(a))[0]} {q(pr(a))[1]}L{q(pr(b))[0]} {q(pr(b))[1]}' for a, b in extra)
    svg = (f'<svg viewBox="0 0 100 100" aria-hidden="true"><path class="h" d="{path(hid)}"/>'
           f'<path class="v" d="{path(vis)}"/>' + (f'<path class="x" d="{ex}"/>' if ex else '') + '</svg>')
    return svg

# ---------- the catalogue ----------

def main():
    if not os.path.exists(SCULTA):
        sys.exit(f'sculta not found ({SCULTA}); install it or set SCULTA=/path/to/sculta')
    shutil.rmtree(MODELS, ignore_errors=True)
    shutil.rmtree(SCRIPTS, ignore_errors=True)

    rad = math.radians

    # cube
    C = cube(0.2)
    cb = Body('cube', C, extras=[(C.V[0], C.V[2]), (C.V[0], C.V[6])])
    A_, C1 = C.V[0], C.V[6]
    nd = unit(sub(C1, A_))
    lo, hi = dot(nd, A_), dot(nd, C1)
    n3 = unit((1, 2, 3))
    lo3, hi3 = min(dot(n3, v) for v in C.V), max(dot(n3, v) for v in C.V)
    cube_secs = [
        {'id': 'edge', 'title': 'Через ребро AB', 'hint': 'Плоскость проходит через нижнее ребро AB и поворачивается. Все сечения прямоугольники, самое большое при 45° (ABC₁D₁).',
         'params': [10, 20, 30, 45, 60, 70, 80], 'label': lambda p: f'{p}°',
         'plane': lambda p: ((0, -math.sin(rad(p)), math.cos(rad(p))), 0.1 * math.sin(rad(p)))},
        {'id': 'diag', 'title': 'Перпендикулярно диагонали AC₁', 'hint': 'Плоскость движется вдоль диагонали AC₁. Сначала правильный треугольник, в середине правильный шестиугольник. На 1/3 это треугольник A₁BD.',
         'params': [0.12, 0.25, 1 / 3, 0.42, 0.5, 0.58, 2 / 3, 0.75, 0.88], 'label': lambda p: f'{round(p * 100)}%',
         'plane': lambda p: (nd, lo + p * (hi - lo))},
        {'id': 'tilt', 'title': 'Наклонная плоскость', 'hint': 'Плоскость наклонена ко всем граням по-разному. Видно, как из треугольника получаются трапеция, пятиугольник и параллелограмм.',
         'params': [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9], 'label': lambda p: f'{round(p * 100)}%',
         'plane': lambda p: (n3, lo3 + p * (hi3 - lo3))},
    ]

    # prism
    Pr = tri_prism(0.2, 0.2)
    pb = Body('prism', Pr)
    yA = Pr.V[0][1]
    prism_secs = [
        {'id': 'edge', 'title': 'Через ребро основания AB', 'hint': 'Пока плоскость пологая, она пересекает ребро CC₁ и получается треугольник. Круче примерно 49° она выходит через верхнее основание, и получается трапеция.',
         'params': [10, 20, 30, 40, 50, 60, 70], 'label': lambda p: f'{p}°',
         'plane': lambda p: ((0, -math.sin(rad(p)), math.cos(rad(p))), -math.sin(rad(p)) * yA)},
    ]

    # pyramid
    Py = quad_pyramid(0.2, 0.2)
    O, M = (0, 0, 0), mean([Py.V[0], Py.V[1]])
    yb = Body('pyramid', Py, extras=[(Py.V[4], O), (Py.V[4], M)], points=[('O', O), ('M', M)])
    pyr_secs = [
        {'id': 'horiz', 'title': 'Параллельно основанию', 'hint': 'Сечение подобно основанию: квадрат со стороной a·(1 − x/h). Площадь убывает как квадрат этого множителя.',
         'params': [0.02, 0.05, 0.08, 0.1, 0.12, 0.15, 0.18], 'label': lambda p: f'{round(p * 100)} см',
         'plane': lambda p: ((0, 0, 1), p)},
        {'id': 'vert', 'title': 'Вертикальные плоскости', 'hint': 'Через вершину S проходит равнобедренный треугольник. Если сдвинуть плоскость, получится равнобедренная трапеция.',
         'params': [0, 0.015, 0.03, 0.045, 0.06, 0.075, 0.09], 'label': lambda p: f'{round(p * 100, 1)} см',
         'plane': lambda p: ((1, 0, 0), p)},
    ]

    # tetrahedron
    T = tetrahedron(0.22)
    H = mean(T.V[:3])
    tb = Body('tetra', T, extras=[(T.V[3], H)], points=[('H', H)])
    ht = T.V[3][2]
    nsk = unit(cross(sub(T.V[1], T.V[0]), sub(T.V[3], T.V[2])))
    l1, l2 = dot(nsk, T.V[0]), dot(nsk, T.V[2])
    tet_secs = [
        {'id': 'horiz', 'title': 'Параллельно основанию', 'hint': 'Все сечения правильные треугольники, подобные основанию ABC.',
         'params': [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9], 'label': lambda p: f'{round(p * 100)}% высоты',
         'plane': lambda p: ((0, 0, 1), p * ht)},
        {'id': 'skew', 'title': 'Параллельно рёбрам AB и CD', 'hint': 'Плоскость параллельна двум скрещивающимся рёбрам. Сечения прямоугольники, ровно посередине квадрат со стороной a/2.',
         'params': [0.15, 0.3, 0.4, 0.5, 0.6, 0.7, 0.85], 'label': lambda p: f'{round(p * 100)}%',
         'plane': lambda p: (nsk, l1 + p * (l2 - l1))},
    ]

    # octahedron
    Oc = octahedron(0.16)
    ob = Body('octa', Oc, extras=[(Oc.V[4], Oc.V[5]), (Oc.V[0], Oc.V[2])])
    top_face = max(range(len(Oc.F)), key=lambda fi: (Oc.normal(fi)[2], -Oc.normal(fi)[1]))
    nf = Oc.normal(top_face)
    lo8, hi8 = min(dot(nf, v) for v in Oc.V), max(dot(nf, v) for v in Oc.V)
    oct_secs = [
        {'id': 'face', 'title': 'Параллельно грани', 'hint': 'Все сечения, параллельные грани, — шестиугольники. У самых граней у них срезаны только маленькие уголки, а через центр проходит правильный шестиугольник.',
         'params': [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9], 'label': lambda p: f'{round(p * 100)}%',
         'plane': lambda p: (nf, lo8 + p * (hi8 - lo8))},
    ]

    # icosahedron, dodecahedron
    Ic = icosahedron(0.12)
    ex, sh = Ic.euler, Ic.shift
    ib = Body('icosa', Ic, labels=False,
              expr=f'icosphere({Ic.circumradius:.6f}, subdiv=0) | rot({ex[0]:.5f}, {ex[1]:.5f}, {ex[2]:.5f}) | move({sh[0]:.6f}, {sh[1]:.6f}, {sh[2]:.6f})')
    Do = dodecahedron(0.08)
    db = Body('dodeca', Do, labels=False)

    # cylinder
    r, h = 0.08, 0.2
    cyl_approx = cylinder_poly(r, h, 96)
    rim_b, rim_t = ngon(r, 64, 0), ngon(r, 64, h)
    yb_cyl = Body('cylinder', cyl_approx, expr=f'cyl({r}, {h}, segs=96, z0=0)', smooth=True,
                  extras=[((0, 0, 0), (0, 0, h)), ((0, 0, 0), (0, -r, 0))],
                  points=[('O', (0, 0, 0)), ('O₁', (0, 0, h)), ('A', (0, -r, 0))], rims=[rim_b, rim_t])
    crit = math.degrees(math.atan(h / 2 / r))

    def cyl_name(p, poly):
        if p == 0:
            return 'круг'
        if p == 90:
            return 'прямоугольник'
        return 'эллипс' if p < crit else 'эллипс, срезанный основаниями'

    cyl_secs = [
        {'id': 'tilt', 'title': 'Наклон через центр', 'hint': f'Горизонтальная плоскость даёт круг, наклонная эллипс. Круче {crit:.0f}° эллипс срезают основания, а вертикальная плоскость через ось даёт прямоугольник 2r × h.',
         'params': [0, 20, 35, 50, 65, 80, 90], 'label': lambda p: f'{p}°',
         'plane': lambda p: ((0, -math.sin(rad(p)), math.cos(rad(p))), math.cos(rad(p)) * h / 2), 'name': cyl_name},
        {'id': 'vert', 'title': 'Параллельно оси', 'hint': 'Сечения прямоугольники высотой h и шириной 2·√(r² − d²), где d — расстояние до оси.',
         'params': [0, 0.02, 0.04, 0.055, 0.065, 0.072, 0.077], 'label': lambda p: f'd = {round(p * 100, 1)} см',
         'plane': lambda p: ((1, 0, 0), p), 'name': lambda p, poly: 'прямоугольник'},
    ]

    # cone
    rc, hc = 0.09, 0.2
    cone_approx = cone_poly(rc, hc, 96)
    alpha = math.degrees(math.atan(hc / rc))
    S_ = (0, 0, hc)
    kb = Body('cone', cone_approx, expr=f'cone({rc}, 0, {hc}, segs=96, z0=0)', smooth=True,
              extras=[(S_, (0, 0, 0)), ((0, 0, 0), (0, -rc, 0)), (S_, (0, -rc, 0))],
              points=[('S', S_), ('O', (0, 0, 0)), ('A', (0, -rc, 0))], rims=[ngon(rc, 64, 0)])
    piv = (0.02, 0, 0.1)

    def conic(p, poly):
        if p == 0:
            return 'окружность'
        if abs(p - alpha) < 0.01:
            return 'парабола'
        return 'эллипс' if p < alpha else 'гипербола'

    cone_secs = [
        {'id': 'conic', 'title': 'Конические сечения', 'hint': f'Угол наклона сравнивают с углом образующей ({alpha:.1f}°). Если наклон меньше, получается эллипс, если равен — парабола, если больше — гипербола.',
         'params': [0, 20, 35, 50, alpha, 75, 90], 'label': lambda p: f'{p:.1f}°' if p % 1 else f'{p:.0f}°',
         'plane': lambda p: ((math.sin(rad(p)), 0, math.cos(rad(p))), dot((math.sin(rad(p)), 0, math.cos(rad(p))), piv)),
         'name': conic},
        {'id': 'horiz', 'title': 'Параллельно основанию', 'hint': 'Каждое сечение круг радиуса r·(1 − x/h), где x — высота сечения.',
         'params': [0.02, 0.05, 0.08, 0.11, 0.14, 0.17], 'label': lambda p: f'{round(p * 100)} см',
         'plane': lambda p: ((0, 0, 1), p), 'name': lambda p, poly: 'круг'},
    ]

    # sphere
    R = 0.1
    sph = sphere_poly(R, 48, 24)
    sb = Body('sphere', sph, expr=f'sphere({R}, segs=64, rings=32, at=(0, 0, {R}))', smooth=True,
              extras=[((0, 0, R), (0, -R, R))], points=[('O', (0, 0, R)), ('A', (0, -R, R))],
              rims=[ngon(R, 64, R), [(0, R * math.cos(2 * math.pi * k / 64), R + R * math.sin(2 * math.pi * k / 64)) for k in range(64)]])
    sph_secs = [
        {'id': 'horiz', 'title': 'Параллельно экватору', 'hint': 'Любое сечение шара — круг радиуса √(R² − d²), где d — расстояние от центра до плоскости. При d = 0 это большой круг.',
         'params': [-0.09, -0.06, -0.03, 0, 0.03, 0.06, 0.09], 'label': lambda p: f'd = {round(p * 100)} см',
         'plane': lambda p: ((0, 0, 1), R + p),
         'poly': lambda n, d: ngon(math.sqrt(R * R - (d - R) ** 2), 96, d),
         'name': lambda p, poly: 'большой круг' if p == 0 else 'круг'},
    ]

    # ---- texts for the AR plates (sizes in cm) and dimension lines ----
    r3, r2, r5, pi = math.sqrt(3), math.sqrt(2), math.sqrt(5), math.pi
    a = 20
    so, ap = r3 / 4 * a * a, math.sqrt(20 ** 2 + 10 ** 2)
    lc = math.sqrt(9 ** 2 + 20 ** 2)
    S = {
        'cube': f'S = 6a² {eq(6 * a * a)} см²',
        'prism': f'S = 2Sₒ + 3ah {eq(2 * so + 3 * a * a)} см²',
        'pyramid': f'S = a² + 2am {eq(a * a + 2 * a * ap)} см²',
        'tetra': f'S = a²·√3 {eq(22 ** 2 * r3)} см²',
        'octa': f'S = 2√3·a² {eq(2 * r3 * 16 ** 2)} см²',
        'dodeca': f'S = 3√(25 + 10√5)·a² {eq(3 * math.sqrt(25 + 10 * r5) * 8 ** 2)} см²',
        'icosa': f'S = 5√3·a² {eq(5 * r3 * 12 ** 2)} см²',
        'cylinder': f'S = 2πr(r + h) {eq(2 * pi * 8 * 28)} см²',
        'cone': f'S = πr(r + l) {eq(pi * 9 * (9 + lc))} см²',
        'sphere': f'S = 4πR² {eq(4 * pi * 100)} см²',
    }

    def info(name, gen, dims_, calc, foot, net=()):
        return {'name': name, 'gen': gen, 'dims': dims_, 'calc': calc, 'foot': foot, 'net': list(net)}

    INFO = {
        'cube': info('Куб', 'куба', 'Ребро a = 20 см',
                     [(S['cube'], 'key'), (f'V = a³ {eq(a ** 3)} см³', 'key'), (f'Диагональ d = a√3 {eq(a * r3)} см', 'text')],
                     'Вершин 8 · рёбер 12 · граней 6',
                     [('6 равных квадратов. Всего у куба 11 разных развёрток', 'text'), (S['cube'], 'key')]),
        'prism': info('Правильная треугольная призма', 'призмы', 'a = 20 см, h = 20 см',
                      [(f'Основание Sₒ = (√3/4)·a² {eq(so)} см²', 'text'), (S['prism'], 'key'), (f'V = Sₒ·h {eq(so * a)} см³', 'key')],
                      'Вершин 6 · рёбер 9 · граней 5',
                      [('2 правильных треугольника и 3 прямоугольника', 'text'), (S['prism'], 'key')]),
        'pyramid': info('Правильная четырёхугольная пирамида', 'пирамиды', 'a = 20 см, h = 20 см',
                        [(f'Апофема m = √(h² + (a/2)²) {eq(ap)} см', 'text'), (S['pyramid'], 'key'), (f'V = ⅓·a²·h {eq(a ** 3 / 3)} см³', 'key')],
                        'Вершин 5 · рёбер 8 · граней 5',
                        [('Квадрат и 4 равных равнобедренных треугольника', 'text'), (S['pyramid'], 'key')]),
        'tetra': info('Правильный тетраэдр', 'тетраэдра', 'Ребро a = 22 см',
                      [(f'Высота h = a·√(2/3) {eq(22 * math.sqrt(2 / 3))} см', 'text'), (S['tetra'], 'key'), (f'V = a³/(6√2) {eq(22 ** 3 / (6 * r2))} см³', 'key')],
                      'Вершин 4 · рёбер 6 · граней 4',
                      [('4 правильных треугольника', 'text'), (S['tetra'], 'key')]),
        'octa': info('Правильный октаэдр', 'октаэдра', 'Ребро a = 16 см',
                     [('Две пирамиды, сложенные основаниями', 'text'), (S['octa'], 'key'), (f'V = (√2/3)·a³ {eq(r2 / 3 * 16 ** 3)} см³', 'key')],
                     'Вершин 6 · рёбер 12 · граней 8',
                     [('8 правильных треугольников', 'text'), (S['octa'], 'key')]),
        'dodeca': info('Додекаэдр', 'додекаэдра', 'Ребро a = 8 см',
                       [('12 правильных пятиугольников', 'text'), (S['dodeca'], 'key'), (f'V = (15 + 7√5)/4·a³ {eq((15 + 7 * r5) / 4 * 8 ** 3)} см³', 'key')],
                       'Вершин 20 · рёбер 30 · граней 12',
                       [('12 правильных пятиугольников', 'text'), (S['dodeca'], 'key')]),
        'icosa': info('Икосаэдр', 'икосаэдра', 'Ребро a = 12 см',
                      [('20 правильных треугольников', 'text'), (S['icosa'], 'key'), (f'V = 5(3 + √5)/12·a³ {eq(5 * (3 + r5) / 12 * 12 ** 3)} см³', 'key')],
                      'Вершин 12 · рёбер 30 · граней 20',
                      [('20 правильных треугольников', 'text'), (S['icosa'], 'key')]),
        'cylinder': info('Цилиндр', 'цилиндра', 'r = 8 см, h = 20 см',
                         [(f'Боковая поверхность 2πrh {eq(2 * pi * 8 * 20)} см²', 'text'), (S['cylinder'], 'key'), (f'V = πr²h {eq(pi * 64 * 20)} см³', 'key')],
                         'Осевое сечение — прямоугольник 2r × h',
                         [(f'Прямоугольник 2πr × h ({num(2 * pi * 8)} × 20 см) и два круга', 'text'), (S['cylinder'], 'key')]),
        'cone': info('Конус', 'конуса', 'r = 9 см, h = 20 см',
                     [(f'Образующая l = √(r² + h²) {eq(lc)} см', 'text'), (S['cone'], 'key'), (f'V = ⅓·πr²h {eq(pi * 81 * 20 / 3)} см³', 'key')],
                     'Осевое сечение — равнобедренный треугольник',
                     [(f'Круговой сектор с углом {eq(360 * 9 / lc)}° и круг', 'text'), (S['cone'], 'key')]),
        'sphere': info('Шар', 'шара', 'Радиус R = 10 см',
                       [(S['sphere'], 'key'), (f'V = 4/3·πR³ {eq(4 / 3 * pi * 1000)} см³', 'key'), ('Любое сечение шара — круг', 'text')],
                       'Все точки поверхности на расстоянии R от центра'),
    }
    for b_ in (cb, pb, yb, tb, ob, db, ib, yb_cyl, kb, sb):
        b_.info = INFO[b_.key]
    cen = lambda P: mean(P.V)  # noqa: E731
    cb.dims = [edge_dim(C, 'a = 20 см', cen(C))]
    pb.dims = [edge_dim(Pr, 'a = 20 см', cen(Pr)), height_dim('h = 20 см', Pr.V[3], Pr.V[0][1], Pr.V[0][0], Pr.V[0][0] - 0.03)]
    yb.dims = [edge_dim(Py, 'a = 20 см', cen(Py)), height_dim('h = 20 см', Py.V[4], 0.0, -0.1, -0.13)]
    tA, tC = T.V[0], T.V[2]
    x_t = tA[0] + (0 - tA[1]) / (tC[1] - tA[1]) * (tC[0] - tA[0])       # left side of the base at y = 0
    tb.dims = [edge_dim(T, 'a = 22 см', cen(T)), height_dim(f'h {eq(T.V[3][2] * 100)} см', T.V[3], 0.0, x_t, tA[0] - 0.03)]
    ob.dims = [edge_dim(Oc, 'a = 16 см', cen(Oc))]
    db.dims = [edge_dim(Do, 'a = 8 см', cen(Do))]
    ib.dims = [edge_dim(Ic, 'a = 12 см', cen(Ic))]
    yb_cyl.dims = [radius_dim('r = 8 см', (0, 0, 0), (0, -r, 0)), height_dim('h = 20 см', (-r, 0, h), 0.0, -r, -r - 0.03)]
    kb.dims = [radius_dim('r = 9 см', (0, 0, 0), (0, -rc, 0)), height_dim('h = 20 см', S_, 0.0, -rc, -rc - 0.03),
               slant_dim(f'l {eq(lc)} см', S_, (0, -rc, 0), (0.088, -0.05, 0.012))]
    sb.dims = [radius_dim('R = 10 см', (0, 0, R), (0, -R, R), floor=False)]

    bodies = [
        (cb, cube_secs, True), (pb, prism_secs, True), (yb, pyr_secs, True), (tb, tet_secs, True), (ob, oct_secs, True),
        (db, [], True), (ib, [], True), (yb_cyl, cyl_secs, 'cyl'), (kb, cone_secs, 'cone'), (sb, sph_secs, False),
    ]
    for b, secs, net in bodies:
        entry = {'body': build_body(b)}
        if net == 'cyl':
            P = cylinder_poly(r, h, 32)
            tree = chain_tree(P, 0, 0, list(range(2, 34)), [1])
            entry['net'] = build_net(Body('cylinder', P), (tree[0], tree[1], fold_angles(P, tree[0])),
                                     colors=lambda f: 0 if f >= 2 else 1, info=b)
        elif net == 'cone':
            P = cone_poly(rc, hc, 32)
            tree = chain_tree(P, 0, 0, list(range(1, 33)), [])
            entry['net'] = build_net(Body('cone', P), (tree[0], tree[1], fold_angles(P, tree[0])),
                                     colors=lambda f: 0 if f >= 1 else 1, info=b)
        elif net:
            entry['net'] = build_net(b)
        if secs:
            entry['sections'] = build_sections(b, secs)
        MANIFEST[b.key] = entry

    # thumbnails
    th = {
        'cube': thumb(C), 'prism': thumb(Pr), 'pyramid': thumb(Py), 'tetra': thumb(T), 'octa': thumb(Oc),
        'icosa': thumb(Ic), 'dodeca': thumb(Do),
        'cylinder': thumb(cylinder_poly(r, h, 48)), 'cone': thumb(cone_poly(rc, hc, 48)),
        'sphere': thumb(sphere_poly(R, 48, 24), loops=[list(range(1 + 48 * 11, 1 + 48 * 12))]),
        'volumes': thumb(C, extra=[(C.V[4], C.V[2]), (C.V[4], C.V[1]), (C.V[4], C.V[3]), (C.V[4], C.V[6])]),
    }
    for k, svg in th.items():
        MANIFEST.setdefault(k, {})['thumb'] = svg

    # volumes: cube = 3 pyramids, cone = 1/3 cylinder, sphere = 2/3 cylinder
    a = 0.2
    A1 = C.V[4]
    groups = [
        [A1] + [v for v in C.V if abs(v[0] - a / 2) < 1e-9],   # right face
        [A1] + [v for v in C.V if abs(v[1] - a / 2) < 1e-9],   # back face
        [A1] + [v for v in C.V if abs(v[2]) < 1e-9],           # bottom face
    ]
    moves = [(1, 0, 0), (0, 1, 0), (0, 0, 0)]
    pyr_frames, allpts, pyr_lines = [], [], []
    for k in range(NET_STEPS):
        e = 0.13 * k / (NET_STEPS - 1)
        lines = [f'# ARgeometry: three pyramids, explode {e:.3f} m']
        for i, (g, mv_) in enumerate(zip(groups, moves)):
            Q = Poly([add(v, mul(mv_, e)) for v in g])
            allpts += Q.V
            lines.append(f'p{i} = {solid(Q.planes())}\n  | flat() | {mat(f"net{[0, 1, 2][i]}", NET[[0, 1, 2][i]], 0.92)}')
            lines.append(f'e{i} = {tube_list([(Q.V[x], Q.V[y]) for x, y in Q.E], 0.0016, joints=Q.V)} | {mat("edges", INK)}')
        pyr_lines.append(lines)
    ov_pyr = info_overlay(allpts, 'Куб = 3 пирамиды', [
        ('Ребро a = 20 см', 'muted'), (f'V куба = a³ {eq(20 ** 3)} см³', 'key'), (f'V пирамиды = ⅓·a³ {eq(20 ** 3 / 3)} см³', 'key'),
        ('Общая вершина A₁, основание — грань куба, высота — ребро', 'text')])
    for k, lines in enumerate(pyr_lines):
        pyr_frames.append(job(f'volumes/pyr3_{k}', lines, ov_pyr))
    rv, hv = 0.08, 0.2
    cyl_box = [(x, y, z) for x in (-rv, rv) for y in (-rv, rv) for z in (0, hv)]
    ov_cone = info_overlay(cyl_box, 'Конус = ⅓ цилиндра', [
        ('r = 8 см, h = 20 см', 'muted'), (f'V цилиндра = πr²h {eq(math.pi * 64 * 20)} см³', 'key'),
        (f'V конуса = ⅓·πr²h {eq(math.pi * 64 * 20 / 3)} см³', 'key'), ('Основание и высота у них общие', 'text')])
    cone_cyl = job('volumes/cone_cyl', [
        '# ARgeometry: cone inside cylinder (1/3)',
        f'shell = cyl({rv}, {hv}, segs=96, z0=0) | smooth(40) | {mat("ghost", BODY, 0.18)}',
        f'inner = cone({rv}, 0, {hv}, segs=96, z0=0) | smooth(40) | {mat("section", CORAL)}',
        f'edges = [{loop_tube(ngon(rv, 64, 0), 0.0018)}, {loop_tube(ngon(rv, 64, hv), 0.0018)}] | {mat("edges", INK)}'], ov_cone)
    Rs = 0.1
    sph_box = [(x, y, z) for x in (-Rs, Rs) for y in (-Rs, Rs) for z in (0, 2 * Rs)]
    ov_sph = info_overlay(sph_box, 'Шар = ⅔ цилиндра', [
        ('R = 10 см, высота цилиндра 2R = 20 см', 'muted'), (f'V цилиндра = πR²·2R {eq(math.pi * 2000)} см³', 'key'),
        (f'V шара = 4/3·πR³ {eq(4 / 3 * math.pi * 1000)} см³', 'key'), ('Теорема Архимеда: шар — ⅔ описанного цилиндра', 'text')])
    sph_cyl = job('volumes/sphere_cyl', [
        '# ARgeometry: sphere inside cylinder (2/3)',
        f'shell = cyl({Rs}, {2 * Rs}, segs=96, z0=0) | smooth(40) | {mat("ghost", BODY, 0.18)}',
        f'inner = sphere({Rs}, segs=64, rings=32, at=(0, 0, {Rs})) | smooth(60) | {mat("section", CORAL)}',
        f'edges = [{loop_tube(ngon(Rs, 64, 0), 0.0018)}, {loop_tube(ngon(Rs, 64, 2 * Rs), 0.0018)}] | {mat("edges", INK)}'], ov_sph)
    MANIFEST['volumes'].update({'scenes': [
        {'id': 'pyr3', 'title': 'Куб = 3 пирамиды', 'frames': pyr_frames, 'view': view_of(allpts),
         'viewInfo': view_of(allpts + plate_points(ov_pyr)), 'slider': 'Раздвинуть'},
        {'id': 'cone', 'title': 'Конус = ⅓ цилиндра', 'frames': [cone_cyl], 'view': view_of(cyl_box),
         'viewInfo': view_of(cyl_box + plate_points(ov_cone))},
        {'id': 'sphere', 'title': 'Шар = ⅔ цилиндра', 'frames': [sph_cyl], 'view': view_of(sph_box),
         'viewInfo': view_of(sph_box + plate_points(ov_sph))},
    ]})

    run_all()
    with open(os.path.join(APP, 'models.js'), 'w', encoding='utf-8') as fh:
        fh.write('// Generated by tools/build_models.py with Sculta. Do not edit by hand.\n')
        fh.write('window.MODELS = ' + json.dumps(MANIFEST, ensure_ascii=False, indent=1) + ';\n')
    total = sum(os.path.getsize(g) for _, g, _, _ in JOBS)
    print(f'{len(JOBS)} models, {total / 1e6:.1f} MB -> {MODELS}')


def run_one(item):
    script, glb, src, ov = item
    os.makedirs(os.path.dirname(script), exist_ok=True)
    os.makedirs(os.path.dirname(glb), exist_ok=True)
    with open(script, 'w', encoding='utf-8') as fh:
        fh.write(src)
    p = subprocess.run([SCULTA, 'eval', '--scene', '--json', '-o', glb, script], capture_output=True, text=True)
    try:
        res = json.loads(p.stdout)
    except ValueError:
        res = {'ok': False, 'error': (p.stdout + p.stderr)[:400]}
    if p.returncode != 0 or not res.get('ok'):
        return f'{os.path.relpath(script, ROOT)}: {res.get("error") or p.stderr[:400]}'
    if ov:
        apply_overlay(glb, ov)
    return None


def run_all():
    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as ex:
        errors = [e for e in ex.map(run_one, JOBS) if e]
    if errors:
        print('\n'.join(errors))
        sys.exit(f'{len(errors)} of {len(JOBS)} scenes failed')


if __name__ == '__main__':
    main()
