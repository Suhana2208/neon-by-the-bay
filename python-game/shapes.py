"""
shapes.py - build 3D shapes out of numbers, then glue lots of them into ONE mesh.

A mesh is just lists:
    vertices  - corner points (x, y, z)
    normals   - which way each corner faces (needed for light and shade)
    uvs       - where on the texture each corner is
    colors    - a colour for each corner
    triangles - three corner numbers per triangle

Ursina can draw thousands of meshes, but every separate mesh costs time. So we
build a person, a palm tree or all the benches in town as ONE Shape and turn it
into ONE Mesh at the end:

    s = Shape()
    s.add(box(1, 2, 1), color='#ff6b5b', pos=(0, 1, 0))
    s.add(sphere(0.5), color='#ffffff', pos=(0, 2.5, 0))
    Entity(model=s.mesh())

Python ideas: classes that hold lists, math.sin/cos to go round a circle,
functions that return new data instead of changing the old (moved, turned).
"""
import math

from ursina import Mesh, color as ucolor


def _rgba(c):
    if c is None:
        return (1, 1, 1, 1)
    if isinstance(c, str):
        c = ucolor.hex(c)
    return (c[0], c[1], c[2], c[3] if len(c) > 3 else 1)


class Shape:
    """A bag of triangles. Add parts to it, then call .mesh()."""

    def __init__(self):
        self.v, self.n, self.uv, self.c, self.t = [], [], [], [], []

    def add(self, part, color=None, pos=(0, 0, 0), yaw=0, pitch=0, roll=0, scale=1, uv_scale=(1, 1)):
        """Copy `part` (another Shape) in, turned by roll (z), pitch (x) then yaw (y) degrees, then moved to pos."""
        if not isinstance(scale, (tuple, list)):
            scale = (scale, scale, scale)
        sx, sy, sz = scale
        rgba = _rgba(color)
        cy, sy_ = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
        cp, sp = math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
        cr, sr = math.cos(math.radians(roll)), math.sin(math.radians(roll))
        px, py, pz = pos

        def turn(x, y, z):
            x, y = x * cr - y * sr, x * sr + y * cr          # roll  (around z)
            y, z = y * cp - z * sp, y * sp + z * cp          # pitch (around x)
            x, z = x * cy + z * sy_, -x * sy_ + z * cy       # yaw   (around y)
            return x, y, z

        o = len(self.v)
        for x, y, z in part.v:
            x, y, z = turn(x * sx, y * sy, z * sz)
            self.v.append((x + px, y + py, z + pz))
        for x, y, z in part.n:
            x, y, z = turn(x / sx, y / sy, z / sz)           # squashing a shape tilts its normals the other way
            L = math.sqrt(x * x + y * y + z * z) or 1
            self.n.append((x / L, y / L, z / L))
        us, vs = uv_scale
        self.uv += [(u * us, v * vs) for u, v in part.uv]
        if part.c:
            self.c += [(a * rgba[0], b * rgba[1], cc * rgba[2], d * rgba[3]) for a, b, cc, d in part.c]
        else:
            self.c += [rgba] * len(part.v)
        self.t += [i + o for i in part.t]
        return self

    def mesh(self):
        # Ursina wants each triangle's corners in the opposite order to how we listed them
        t = self.t
        flipped = [t[i + k] for i in range(0, len(t), 3) for k in (0, 2, 1)]
        return Mesh(vertices=self.v, triangles=flipped, normals=self.n, uvs=self.uv, colors=self.c, static=True)


# ---------------------------------------------------------------- primitives
def grid(rows, cols, point):
    """A curved sheet: point(i, j) gives (position, normal, uv) for each corner of a rows x cols grid."""
    s = Shape()
    for i in range(rows + 1):
        for j in range(cols + 1):
            p, nrm, uv = point(i, j)
            s.v.append(p)
            s.n.append(nrm)
            s.uv.append(uv)
    w = cols + 1
    for i in range(rows):
        for j in range(cols):
            a = i * w + j
            s.t += [a, a + 1, a + w, a + 1, a + w + 1, a + w]
    return s


def sphere(rx=0.5, ry=None, rz=None, seg=12, rings=8):
    ry, rz = ry or rx, rz or rx

    def point(i, j):
        lat = math.pi * i / rings - math.pi / 2                     # -90 (bottom) ... 90 (top)
        lon = 2 * math.pi * j / seg
        x, y, z = math.cos(lat) * math.sin(lon), math.sin(lat), math.cos(lat) * math.cos(lon)
        nx, ny, nz = x / rx, y / ry, z / rz
        L = math.sqrt(nx * nx + ny * ny + nz * nz) or 1
        return (x * rx, y * ry, z * rz), (nx / L, ny / L, nz / L), (j / seg, i / rings)
    return grid(rings, seg, point)


def lathe(profile, seg=14, z_scale=1.0):
    """Spin a side outline [(radius, y), ...] (bottom to top) round the y axis, like a pot on a wheel."""
    def point(i, j):
        r, y = profile[i]
        a = 2 * math.pi * j / seg
        # the slope of the outline here tells which way the surface faces
        r0, y0 = profile[max(i - 1, 0)]
        r1, y1 = profile[min(i + 1, len(profile) - 1)]
        dr, dy = r1 - r0, y1 - y0
        ny = -dr
        nr = dy
        L = math.sqrt(nr * nr + ny * ny) or 1
        nr, ny = nr / L, ny / L
        nx, nz = nr * math.sin(a), nr * math.cos(a) / z_scale
        L = math.sqrt(nx * nx + ny * ny + nz * nz) or 1
        return (r * math.sin(a), y, r * math.cos(a) * z_scale), (nx / L, ny / L, nz / L), (j / seg, i / (len(profile) - 1))
    return grid(len(profile) - 1, seg, point)


def cylinder(r_top=0.5, r_bottom=None, height=1.0, seg=12, caps=True, hang=False):
    """A round post from y=0 up to y=height (or DOWN to -height with hang=True, for arms and legs)."""
    r_bottom = r_top if r_bottom is None else r_bottom
    if hang:
        s = lathe([(r_bottom, -height), (r_top, 0)], seg)
    else:
        s = lathe([(r_bottom, 0), (r_top, height)], seg)
    if caps:
        y_top, y_bot = (0, -height) if hang else (height, 0)
        for y, r, up in ((y_top, r_top, 1), (y_bot, r_bottom, -1)):
            if r <= 0:
                continue
            c = len(s.v)
            s.v.append((0, y, 0)); s.n.append((0, up, 0)); s.uv.append((0.5, 0.5))
            for j in range(seg + 1):
                a = 2 * math.pi * j / seg
                s.v.append((r * math.sin(a), y, r * math.cos(a))); s.n.append((0, up, 0))
                s.uv.append((0.5 + 0.5 * math.sin(a), 0.5 + 0.5 * math.cos(a)))
            for j in range(seg):
                s.t += [c, c + 1 + j, c + 2 + j] if up > 0 else [c, c + 2 + j, c + 1 + j]
    return s


def box(sx=1, sy=1, sz=1):
    """A box centred on (0, 0, 0). Every face has its own corners, so the edges stay sharp."""
    s = Shape()
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    faces = [((1, 0, 0), (0, 0, -1), (0, 1, 0), hz * 2, hy * 2, hx), ((-1, 0, 0), (0, 0, 1), (0, 1, 0), hz * 2, hy * 2, hx),
             ((0, 1, 0), (1, 0, 0), (0, 0, -1), hx * 2, hz * 2, hy), ((0, -1, 0), (1, 0, 0), (0, 0, 1), hx * 2, hz * 2, hy),
             ((0, 0, 1), (1, 0, 0), (0, 1, 0), hx * 2, hy * 2, hz), ((0, 0, -1), (-1, 0, 0), (0, 1, 0), hx * 2, hy * 2, hz)]
    for n, u, v, w, h, d in faces:
        o = len(s.v)
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            s.v.append(tuple(n[k] * d + u[k] * a * w / 2 + v[k] * b * h / 2 for k in range(3)))
            s.n.append(n)
            s.uv.append(((a + 1) / 2 * w, (b + 1) / 2 * h))       # 1 texture repeat per metre
        s.t += [o, o + 1, o + 2, o, o + 2, o + 3]
    return s


def quad(w=1, h=1, double=False):
    """A flat card standing up, facing +z (and -z too with double=True)."""
    s = Shape()
    s.v = [(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)]
    s.n = [(0, 0, 1)] * 4
    s.uv = [(0, 0), (1, 0), (1, 1), (0, 1)]
    s.t = [0, 1, 2, 0, 2, 3]
    if double:
        s.v += s.v[:4]
        s.n += [(0, 0, -1)] * 4
        s.uv += s.uv[:4]
        s.t += [4, 6, 5, 4, 7, 6]
    return s


def extrude(outline, width, bevel=0.06):
    """Push a side-view outline [(z, y), ...] (going round anticlockwise) out sideways to `width`.
    The edges are rounded a little (bevel), so light glints off them like on a car."""
    s = Shape()
    n = len(outline)
    # middle points of the outline, and the outward direction at each corner
    out = []
    for k in range(n):
        z0, y0 = outline[k - 1]
        z1, y1 = outline[k]
        z2, y2 = outline[(k + 1) % n]
        e1 = (z1 - z0, y1 - y0)
        e2 = (z2 - z1, y2 - y1)
        n1 = (e1[1], -e1[0])
        n2 = (e2[1], -e2[0])
        L1 = math.hypot(*n1) or 1
        L2 = math.hypot(*n2) or 1
        nz, ny = n1[0] / L1 + n2[0] / L2, n1[1] / L1 + n2[1] / L2
        L = math.hypot(nz, ny) or 1
        out.append((nz / L, ny / L))
    # rings across the width: side face edge -> rounded -> full width -> rounded -> other side
    half = width / 2
    steps = [(-half, -1, 0.0), (-half + bevel * 0.3, -0.7, 0.7), (-half + bevel, 0, 1), (half - bevel, 0, 1),
             (half - bevel * 0.3, 0.7, 0.7), (half, 1, 0.0)]
    for x, side, grow in steps:
        for k in range(n + 1):
            z, y = outline[k % n]
            oz, oy = out[k % n]
            inset = bevel * (1 - grow)
            nx, nn = side * 0.7 if side else 0, grow if grow else 0.3
            L = math.sqrt(nx * nx + nn * nn) or 1
            s.v.append((x, y - oy * inset, z - oz * inset))
            s.n.append((nx / L, oy * nn / L, oz * nn / L))
            s.uv.append((k / n, (x + half) / width))
    w = n + 1
    for r in range(len(steps) - 1):
        for k in range(n):
            a = r * w + k
            s.t += [a, a + 1, a + w, a + 1, a + w + 1, a + w]
    # flat side faces (a fan from the middle)
    for x, side in ((-half, -1), (half, 1)):
        cz = sum(p[0] for p in outline) / n
        cyy = sum(p[1] for p in outline) / n
        c = len(s.v)
        s.v.append((x, cyy, cz)); s.n.append((side, 0, 0)); s.uv.append((0.5, 0.5))
        for k in range(n):
            z, y = outline[k]
            oz, oy = out[k]
            s.v.append((x, y - oy * bevel, z - oz * bevel)); s.n.append((side, 0, 0)); s.uv.append((0.5, 0.5))
        for k in range(n):
            a, b = c + 1 + k, c + 1 + (k + 1) % n
            s.t += [c, a, b] if side < 0 else [c, b, a]
    return s
