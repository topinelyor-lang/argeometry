"""Pure-Python geometry for ARgeometry: bodies, hulls, nets (unfolding) and plane sections.

Coordinates are Z-up metres, the same as Sculta. Bodies stand on z = 0, centred on the z axis.
The front of every body faces -y, which is the default camera side after glTF export (+z).
"""
import itertools
import math
import random

# ---------- vectors ----------

def add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def mul(a, k): return (a[0] * k, a[1] * k, a[2] * k)
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def length(a): return math.sqrt(dot(a, a))
def unit(a): return mul(a, 1.0 / length(a))
def mean(pts): return mul(add_all(pts), 1.0 / len(pts))

def add_all(pts):
    s = (0.0, 0.0, 0.0)
    for p in pts:
        s = add(s, p)
    return s

def to_gltf(p):
    """Sculta Z-up -> glTF Y-up, as Sculta writes it: (x, y, z) -> (x, z, -y)."""
    return (p[0], p[2], -p[1])

# ---------- rigid transforms (R, t): p -> R p + t ----------

ID = (((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.0, 0.0, 0.0))

def rot_axis(u, ang):
    x, y, z = unit(u)
    c, s = math.cos(ang), math.sin(ang)
    C = 1 - c
    return ((c + x * x * C, x * y * C - z * s, x * z * C + y * s),
            (y * x * C + z * s, c + y * y * C, y * z * C - x * s),
            (z * x * C - y * s, z * y * C + x * s, c + z * z * C))

def mv(R, p): return tuple(R[i][0] * p[0] + R[i][1] * p[1] + R[i][2] * p[2] for i in range(3))
def mm(A, B): return tuple(tuple(sum(A[i][k] * B[k][j] for k in range(3)) for j in range(3)) for i in range(3))
def apply(T, p): return add(mv(T[0], p), T[1])
def compose(A, B): return (mm(A[0], B[0]), add(mv(A[0], B[1]), A[1]))  # A after B
def rot_about(point, u, ang):
    R = rot_axis(u, ang)
    return (R, sub(point, mv(R, point)))

# ---------- polyhedra ----------

class Poly:
    """Convex polyhedron: vertices V, faces F (CCW seen from outside), vertex names."""

    def __init__(self, V, F=None, names=None):
        self.V = [tuple(float(c) for c in v) for v in V]
        self.F = F if F is not None else hull_faces(self.V)
        self.names = names or [''] * len(self.V)

    @property
    def E(self):
        s = set()
        for f in self.F:
            for a, b in zip(f, f[1:] + f[:1]):
                s.add((min(a, b), max(a, b)))
        return sorted(s)

    def normal(self, fi):
        P = [self.V[i] for i in self.F[fi]]
        n = (0.0, 0.0, 0.0)
        for a, b in zip(P, P[1:] + P[:1]):
            n = add(n, cross(a, b))
        return unit(n)

    def planes(self):
        out = []
        for fi, f in enumerate(self.F):
            n = self.normal(fi)
            out.append((n, dot(n, self.V[f[0]])))
        return out

    def centroid(self):
        return mean(self.V)


def hull_faces(V, tol=1e-7):
    planes = []
    for i, j, k in itertools.combinations(range(len(V)), 3):
        n = cross(sub(V[j], V[i]), sub(V[k], V[i]))
        L = length(n)
        if L < 1e-12:
            continue
        n = mul(n, 1 / L)
        d = dot(n, V[i])
        side = [dot(n, p) - d for p in V]
        if all(s <= tol for s in side):
            pass
        elif all(s >= -tol for s in side):
            n, d = mul(n, -1), -d
        else:
            continue
        if any(dot(n, q[0]) > 1 - 1e-6 and abs(d - q[1]) < 1e-6 for q in planes):
            continue
        planes.append((n, d))
    faces = []
    for n, d in planes:
        idx = [i for i, p in enumerate(V) if abs(dot(n, p) - d) < 1e-6]
        faces.append(order_ccw([V[i] for i in idx], n, idx))
    return faces


def order_ccw(pts, n, items=None):
    items = items if items is not None else pts
    c = mean(pts)
    e1 = unit(sub(pts[0], c))
    e2 = cross(n, e1)
    keyed = sorted(zip(items, pts), key=lambda ip: math.atan2(dot(sub(ip[1], c), e2), dot(sub(ip[1], c), e1)))
    return [i for i, _ in keyed]


def place(V, rest_normal=None, spin=0.0):
    """Rotate so rest_normal points down, spin about z, then stand on z=0 centred on the z axis."""
    if rest_normal is not None:
        n = unit(rest_normal)
        down = (0.0, 0.0, -1.0)
        axis = cross(n, down)
        if length(axis) > 1e-9:
            ang = math.acos(max(-1.0, min(1.0, dot(n, down))))
            R = rot_axis(axis, ang)
            V = [mv(R, v) for v in V]
    if spin:
        R = rot_axis((0, 0, 1), spin)
        V = [mv(R, v) for v in V]
    c = mean(V)
    zmin = min(v[2] for v in V)
    return [(v[0] - c[0], v[1] - c[1], v[2] - zmin) for v in V]


PHI = (1 + 5 ** 0.5) / 2


def ngon(r, n, z, start=-90.0):
    return [(r * math.cos(math.radians(start + 360.0 * k / n)), r * math.sin(math.radians(start + 360.0 * k / n)), z) for k in range(n)]


def cube(a):
    h = a / 2
    base = [(-h, -h, 0), (h, -h, 0), (h, h, 0), (-h, h, 0)]
    V = base + [(x, y, a) for x, y, _ in base]
    return Poly(V, names=['A', 'B', 'C', 'D', 'A₁', 'B₁', 'C₁', 'D₁'])


def tri_prism(a, h):
    R = a / math.sqrt(3)
    base = ngon(R, 3, 0, start=210)  # A front-left, B front-right, C back
    V = base + [(x, y, h) for x, y, _ in base]
    return Poly(V, names=['A', 'B', 'C', 'A₁', 'B₁', 'C₁'])


def quad_pyramid(a, h):
    s = a / 2
    V = [(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0), (0, 0, h)]
    return Poly(V, names=['A', 'B', 'C', 'D', 'S'])


def tetrahedron(a):
    R = a / math.sqrt(3)
    V = ngon(R, 3, 0, start=210) + [(0, 0, a * math.sqrt(2 / 3))]
    return Poly(V, names=['A', 'B', 'C', 'D'])


def octahedron(a):
    s = a / math.sqrt(2)
    eq = ngon(s, 4, s, start=225)
    V = eq + [(0, 0, 2 * s), (0, 0, 0)]
    return Poly(V, names=['A', 'B', 'C', 'D', 'E', 'F'])


def icosahedron(a):
    """Icosahedron resting on a face. Its raw vertices are exactly Sculta's icosphere(r, subdiv=0),
    so the result also carries `euler` (degrees for Sculta's rot = Rz·Ry·Rx), `shift` and `circumradius`."""
    k = a / 2
    V = []
    for s1 in (1, -1):
        for s2 in (1, -1):
            V += [(0, s1 * k, s2 * k * PHI), (s1 * k, s2 * k * PHI, 0), (s2 * k * PHI, 0, s1 * k)]
    P = Poly(V)
    n = P.normal(0)
    R = rot_axis(cross(n, (0, 0, -1)), math.acos(max(-1.0, min(1.0, -n[2]))))
    W = [mv(R, v) for v in V]
    c = mean(W)
    shift = (-c[0], -c[1], -min(w[2] for w in W))
    out = Poly([add(w, shift) for w in W])
    out.shift = shift
    out.circumradius = k * math.sqrt(1 + PHI * PHI)
    out.euler = (math.degrees(math.atan2(R[2][1], R[2][2])), math.degrees(math.asin(-R[2][0])),
                 math.degrees(math.atan2(R[1][0], R[0][0])))
    return out


def dodecahedron(a):
    k = a * PHI / 2
    V = [(x * k, y * k, z * k) for x in (1, -1) for y in (1, -1) for z in (1, -1)]
    for s1 in (1, -1):
        for s2 in (1, -1):
            V += [(0, s1 * k / PHI, s2 * k * PHI), (s1 * k / PHI, s2 * k * PHI, 0), (s2 * k * PHI, 0, s1 * k / PHI)]
    P = Poly(V)
    V = place(P.V, rest_normal=P.normal(0))
    return Poly(V)


def cylinder_poly(r, h, n):
    bot = ngon(r, n, 0)
    top = ngon(r, n, h)
    V = bot + top
    F = [list(range(n - 1, -1, -1)), list(range(n, 2 * n))]
    F += [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
    return Poly(V, F)


def cone_poly(r, h, n):
    V = ngon(r, n, 0) + [(0, 0, h)]
    F = [list(range(n - 1, -1, -1))] + [[i, (i + 1) % n, n] for i in range(n)]
    return Poly(V, F)


def sphere_poly(R, seg, rings):
    V = [(0, 0, 0)]
    for j in range(1, rings):
        th = math.pi * j / rings
        V += ngon(R * math.sin(th), seg, R - R * math.cos(th))
    V.append((0, 0, 2 * R))
    top = len(V) - 1

    def r(j, k): return 1 + seg * (j - 1) + k % seg

    F = [[0, r(1, k + 1), r(1, k)] for k in range(seg)]
    for j in range(1, rings - 1):
        F += [[r(j, k), r(j, k + 1), r(j + 1, k + 1), r(j + 1, k)] for k in range(seg)]
    F += [[r(rings - 1, k), r(rings - 1, k + 1), top] for k in range(seg)]
    return Poly(V, F)

# ---------- plane sections ----------

def section_polygon(P, n, d):
    pts = []
    for a, b in P.E:
        sa = dot(n, P.V[a]) - d
        sb = dot(n, P.V[b]) - d
        if abs(sa) < 1e-9:
            pts.append(P.V[a])
        if abs(sb) < 1e-9:
            pts.append(P.V[b])
        if sa * sb < 0:
            t = sa / (sa - sb)
            pts.append(add(P.V[a], mul(sub(P.V[b], P.V[a]), t)))
    uniq = []
    for p in pts:
        if all(length(sub(p, q)) > 1e-6 for q in uniq):
            uniq.append(p)
    if len(uniq) < 3:
        return None
    poly = order_ccw(uniq, n)
    # drop collinear points
    changed = True
    while changed and len(poly) > 3:
        changed = False
        for i in range(len(poly)):
            a, b, c = poly[i - 1], poly[i], poly[(i + 1) % len(poly)]
            if length(cross(sub(b, a), sub(c, b))) < 1e-9:
                poly.pop(i)
                changed = True
                break
    return poly


def polygon_area(poly, n):
    s = (0.0, 0.0, 0.0)
    for a, b in zip(poly, poly[1:] + poly[:1]):
        s = add(s, cross(a, b))
    return abs(dot(s, n)) / 2


def classify(poly):
    k = len(poly)
    sides = [length(sub(poly[(i + 1) % k], poly[i])) for i in range(k)]
    vec = [sub(poly[(i + 1) % k], poly[i]) for i in range(k)]

    def eq(x, y): return abs(x - y) <= 2e-3 * max(x, y)
    def par(u, v): return length(cross(unit(u), unit(v))) < 2e-3
    def right(u, v): return abs(dot(unit(u), unit(v))) < 2e-3

    if k == 3:
        if eq(sides[0], sides[1]) and eq(sides[1], sides[2]):
            return 'правильный треугольник'
        if eq(sides[0], sides[1]) or eq(sides[1], sides[2]) or eq(sides[0], sides[2]):
            return 'равнобедренный треугольник'
        return 'треугольник'
    if k == 4:
        rect = all(right(vec[i], vec[(i + 1) % 4]) for i in range(4))
        p1, p2 = par(vec[0], vec[2]), par(vec[1], vec[3])
        all_eq = all(eq(sides[0], s) for s in sides)
        if rect:
            return 'квадрат' if all_eq else 'прямоугольник'
        if p1 and p2:
            return 'ромб' if all_eq else 'параллелограмм'
        if p1 or p2:
            legs = (sides[1], sides[3]) if p1 else (sides[0], sides[2])
            return 'равнобедренная трапеция' if eq(*legs) else 'трапеция'
        return 'четырёхугольник'
    if k == 5:
        return 'пятиугольник'
    if k == 6:
        angles_eq = all(eq(length(cross(unit(vec[i]), unit(vec[(i + 1) % 6]))),
                           length(cross(unit(vec[0]), unit(vec[1])))) for i in range(6))
        if all(eq(sides[0], s) for s in sides) and angles_eq:
            return 'правильный шестиугольник'
        return 'шестиугольник'
    return f'{k}-угольник'

# ---------- nets (unfolding along a spanning tree of faces) ----------

def face_adjacency(P):
    edge_faces = {}
    for fi, f in enumerate(P.F):
        for a, b in zip(f, f[1:] + f[:1]):
            edge_faces.setdefault((min(a, b), max(a, b)), []).append(fi)
    adj = {fi: [] for fi in range(len(P.F))}
    for e, fs in edge_faces.items():
        if len(fs) == 2:
            adj[fs[0]].append((fs[1], e))
            adj[fs[1]].append((fs[0], e))
    return adj


def bottom_face(P):
    return min(range(len(P.F)), key=lambda fi: P.normal(fi)[2])


def bfs_tree(P, root, rng=None):
    adj = face_adjacency(P)
    parent = {root: None}
    order = [root]
    queue = [root]
    while queue:
        f = queue.pop(0)
        nbrs = adj[f][:]
        if rng:
            rng.shuffle(nbrs)
        for g, e in nbrs:
            if g not in parent:
                parent[g] = (f, e)
                order.append(g)
                queue.append(g)
    return parent, order


def chain_tree(P, root, start, lateral, caps):
    """Tree for cylinder/cone nets: root cap -> lateral[start] -> neighbours along a chain; other cap on lateral[start]."""
    adj = face_adjacency(P)
    n = len(lateral)

    def shared(f, g):
        return next(e for h, e in adj[f] if h == g)

    parent = {root: None, lateral[start]: (root, shared(lateral[start], root))}
    order = [root, lateral[start]]
    for step in range(1, n // 2 + 1):
        for sgn in (1, -1):
            i = (start + sgn * step) % n
            prev = (start + sgn * (step - 1)) % n
            if lateral[i] not in parent:
                parent[lateral[i]] = (lateral[prev], shared(lateral[i], lateral[prev]))
                order.append(lateral[i])
    for c in caps:
        if c not in parent:
            parent[c] = (lateral[start], shared(c, lateral[start]))
            order.append(c)
    return parent, order


def fold_angles(P, parent):
    ang = {}
    for f, pe in parent.items():
        if pe is None:
            continue
        p, (a, b) = pe
        u = unit(sub(P.V[b], P.V[a]))
        nc, np_ = P.normal(f), P.normal(p)
        ang[f] = math.atan2(dot(u, cross(nc, np_)), dot(nc, np_))
    return ang


def net_frame(P, parent, order, ang, s):
    """Face polygons when the net is folded by fraction s (0 = flat net, 1 = closed body)."""
    T = {}
    for f in order:
        pe = parent[f]
        if pe is None:
            T[f] = ID
            continue
        p, (a, b) = pe
        R = rot_about(P.V[a], sub(P.V[b], P.V[a]), (1 - s) * ang[f])
        T[f] = compose(T[p], R)
    out = {}
    for f in order:
        out[f] = [apply(T[f], P.V[i]) for i in P.F[f]]
    return out


def _sat_overlap(A, B, n):
    e1 = unit(sub(A[1], A[0]))
    e2 = cross(n, e1)
    a2 = [(dot(p, e1), dot(p, e2)) for p in A]
    b2 = [(dot(p, e1), dot(p, e2)) for p in B]
    for poly in (a2, b2):
        for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
            ax = (y1 - y2, x2 - x1)
            pa = [ax[0] * x + ax[1] * y for x, y in a2]
            pb = [ax[0] * x + ax[1] * y for x, y in b2]
            L = math.hypot(*ax)
            if min(max(pa), max(pb)) - max(min(pa), min(pb)) <= 1e-6 * L:
                return False
    return True


def net_overlaps(P, parent, order, ang):
    flat = net_frame(P, parent, order, ang, 0.0)
    n = P.normal(order[0])
    faces = list(flat.values())
    for i in range(len(faces)):
        for j in range(i + 1, len(faces)):
            if _sat_overlap(faces[i], faces[j], n):
                return True
    return False


def find_net(P, root=None, tries=4000, seed=7):
    root = bottom_face(P) if root is None else root
    parent, order = bfs_tree(P, root)
    ang = fold_angles(P, parent)
    if not net_overlaps(P, parent, order, ang):
        return parent, order, ang
    rng = random.Random(seed)
    for _ in range(tries):
        parent, order = bfs_tree(P, root, rng)
        ang = fold_angles(P, parent)
        if not net_overlaps(P, parent, order, ang):
            return parent, order, ang
    raise RuntimeError('no non-overlapping net found')
