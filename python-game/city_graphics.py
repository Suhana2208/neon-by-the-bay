"""
city_graphics.py - makes the city look real: sunlight and shadows, a sky with
clouds, textures drawn with code, palm trees, leafy street trees, crossings,
traffic lights, benches and rounded cars.

Nothing is downloaded: every picture is drawn with PIL and every shape is
built from numbers (see shapes.py). Use it like this:

    import city_graphics as gfx
    gfx.setup()                                     # light, shadows, sky
    ...build your city using gfx.TEXTURES ...
    gfx.plant_palm(x, y, z)                         # as many as you like
    gfx.finish()                                    # glue all trees together

Python ideas: functions that return pictures, lists of positions, caching
things in a dictionary so they are only made once.
"""
import math
import random

from PIL import Image, ImageDraw, ImageFilter

from ursina import DirectionalLight, Entity, Sky, Texture, Vec3, camera, color
from ursina.shaders import unlit_shader

from city_shader import city_shader, follow_camera
from shapes import Shape, box, cylinder, extrude, grid, quad, sphere

SUN_DIRECTION = Vec3(-0.55, -0.72, -0.42).normalized()      # the way sunlight travels: from high in the east, over the sea
SUN_COLOUR = color.Color(2.05, 1.88, 1.62, 1)                 # brighter than white: the shader squeezes it back
rnd = random.uniform


# =========================================================== light, sky, shader
def _make_ui_flat():
    """Menus and text (anything under camera.ui) should not be lit by the sun."""
    prop = Entity.shader

    def setter(self, value):
        if value is city_shader and hasattr(camera, 'ui') and self.has_ancestor(camera.ui):
            value = unlit_shader
        prop.fset(self, value)
    Entity.shader = property(prop.fget, setter)


def sky_texture(sun_u=0.25):
    """The inside of the sky dome: deep blue on top, pale near the horizon, soft clouds, a glow round the sun.
    The bottom of the picture is the horizon, the top is straight up."""
    W, H = 1024, 512
    img = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(img)
    top, mid, low = (44, 104, 196), (108, 160, 222), (206, 224, 238)
    for y in range(H):
        t = y / (H - 1)                                    # 0 = top, 1 = horizon
        a, b, k = (top, mid, t / 0.6) if t < 0.6 else (mid, low, (t - 0.6) / 0.4)
        k = k * k * (3 - 2 * k)
        d.line([(0, y), (W, y)], fill=tuple(int(a[i] + (b[i] - a[i]) * k) for i in range(3)))
    # glow round the sun
    glow = Image.new('L', (W, H), 0)
    gd = ImageDraw.Draw(glow)
    sx = int(sun_u * W)
    for r in range(260, 0, -6):
        v = int(150 * (1 - r / 260) ** 2)
        for x in (sx, sx - W, sx + W):
            gd.ellipse([x - r, H * 0.42 - r * 0.6, x + r, H * 0.42 + r * 0.6], fill=v)
    img = Image.composite(Image.new('RGB', (W, H), (255, 244, 214)), img, glow)
    # clouds: lots of soft white puffs, flatter and smaller near the horizon
    clouds = Image.new('L', (W, H), 0)
    cd = ImageDraw.Draw(clouds)
    for n in range(46):
        cy = rnd(0.25, 0.88) * H
        cx = rnd(0, W)
        squash = 0.25 + 0.5 * (1 - cy / H)
        size = rnd(30, 80) * (1.2 - cy / H * 0.6)
        for k in range(14):
            px, py = cx + rnd(-2, 2) * size, cy + rnd(-0.5, 0.5) * size * squash
            r = size * rnd(0.35, 0.8)
            for x in (px, px - W, px + W):
                cd.ellipse([x - r, py - r * squash, x + r, py + r * squash], fill=int(rnd(150, 235)))
    clouds = clouds.filter(ImageFilter.GaussianBlur(9))
    shade = Image.new('RGB', (W, H), (250, 251, 255))
    img = Image.composite(shade, img, clouds.point(lambda v: int(v * 0.85)))
    # the very bottom rows are the hazy horizon colour, so the sky meets the haze on the ground
    hz = Image.new('L', (W, H), 0)
    hd = ImageDraw.Draw(hz)
    for y in range(int(H * 0.85) + 1, H):
        hd.line([(0, y), (W, y)], fill=int(255 * ((y - H * 0.85) / (H * 0.15)) ** 1.5))
    img = Image.composite(Image.new('RGB', (W, H), (201, 220, 234)), img, hz)
    return Texture(img)


SHADOW_AREA = 150          # metres: shadows are drawn in a square this big around the camera


def setup():
    """Sunlight with shadows, a sky, and city_shader on everything from now on."""
    Entity.default_shader = city_shader
    _make_ui_flat()
    follow_camera()
    # where on the sky picture the sun is (the dome's u goes round from +z towards +x)
    sun_u = (math.degrees(math.atan2(-SUN_DIRECTION.x, -SUN_DIRECTION.z)) / 360 + 0.25) % 1
    sky = Sky(texture=sky_texture(sun_u))
    sun = DirectionalLight(shadow_map_resolution=(2048, 2048), shadows=True)
    sun.color = SUN_COLOUR
    sun.look_at(SUN_DIRECTION)
    # The sun's "shadow camera" looks along the sunlight and sees a SHADOW_AREA square.
    # Instead of the whole town (blurry, slow), it follows the camera: sharp shadows near you.
    lens = sun._light.get_lens()
    lens.set_film_size(SHADOW_AREA, SHADOW_AREA)
    lens.set_film_offset(0, 0)
    lens.set_near_far(-250, 250)
    city_shader_settings(shadow_size=2048.0)

    def update():
        p = camera.world_position + Vec3(camera.forward.x, 0, camera.forward.z).normalized() * (SHADOW_AREA * 0.3)
        sun.position = Vec3(round(p.x), 0, round(p.z))          # whole metres, so shadows don't shimmer as much
    Entity(name='sun_follower', update=update, eternal=True)
    return sun, sky


def city_shader_settings(**settings):
    """Change shared shader settings, e.g. city_shader_settings(exposure=1.2)."""
    from ursina import scene
    for key, value in settings.items():
        scene.set_shader_input(key, value)


# ================================================================== textures
def _noise(size, sigma=40, blur=0):
    n = Image.effect_noise(size, sigma)
    return n.filter(ImageFilter.GaussianBlur(blur)) if blur else n


def _tint(grey, dark, light):
    """Turn a grey picture into colours between `dark` and `light`."""
    return Image.merge('RGB', [grey.point(lambda v, a=dark[i], b=light[i]: int(a + (b - a) * v / 255)) for i in range(3)])


def asphalt():
    S = 512
    g = Image.blend(_noise((S, S), 60), _noise((S, S), 70, 3), 0.5)
    img = _tint(g, (52, 52, 56), (98, 98, 104))
    d = ImageDraw.Draw(img)
    for k in range(1800):                                  # little light stones
        x, y = rnd(0, S), rnd(0, S)
        v = int(rnd(105, 140))
        d.point((x, y), fill=(v, v, v + 3))
    for k in range(6):                                     # faint cracks and patches
        x, y = rnd(0, S), rnd(0, S)
        pts = [(x, y)]
        for s in range(8):
            x, y = x + rnd(-14, 14), y + rnd(-14, 14)
            pts.append((x, y))
        d.line(pts, fill=(44, 44, 47), width=1)
    return Texture(img.filter(ImageFilter.SMOOTH))


def pavers():
    """Square paving stones, 1 m each, with dark grout in between (4 x 4 per picture)."""
    S = 256
    img = Image.new('RGB', (S, S))
    d = ImageDraw.Draw(img)
    noise = _noise((S, S), 30)
    for i in range(4):
        for j in range(4):
            v = rnd(-12, 12)
            d.rectangle([i * 64, j * 64, i * 64 + 63, j * 64 + 63], fill=(int(206 + v), int(198 + v), int(186 + v)))
    img = Image.blend(img, _tint(noise, (170, 164, 154), (226, 220, 210)), 0.35)
    d = ImageDraw.Draw(img)
    for k in range(5):
        d.rectangle([k * 64 - 1, 0, k * 64 + 1, S], fill=(132, 124, 112))
        d.rectangle([0, k * 64 - 1, S, k * 64 + 1], fill=(132, 124, 112))
    return Texture(img)


def grass():
    S = 256
    img = _tint(Image.blend(_noise((S, S), 80), _noise((S, S), 60, 4), 0.5), (62, 104, 46), (124, 170, 82))
    d = ImageDraw.Draw(img)
    for k in range(2500):
        x, y = rnd(0, S), rnd(0, S)
        d.line([(x, y), (x + rnd(-1.5, 1.5), y - rnd(2, 5))], fill=random.choice([(78, 128, 54), (140, 182, 92), (96, 146, 62)]))
    return Texture(img)


def sand():
    S = 256
    img = _tint(Image.blend(_noise((S, S), 70), _noise((S, S), 50, 3), 0.5), (206, 182, 140), (242, 226, 192))
    d = ImageDraw.Draw(img)
    for k in range(1200):
        v = rnd(-30, 20)
        d.point((rnd(0, S), rnd(0, S)), fill=(int(222 + v), int(204 + v), int(166 + v)))
    return Texture(img)


def water():
    S = 256
    img = _tint(_noise((S, S), 50, 4), (18, 82, 116), (34, 116, 146))
    d = ImageDraw.Draw(img)
    for k in range(260):
        x, y = rnd(0, S), rnd(0, S)
        w = rnd(6, 22)
        d.arc([x - w, y - 2, x + w, y + 3], 200, 340, fill=(150, 200, 214), width=1)
    return Texture(img)


def _window(d, x, y, w, h, frame, lit_inside):
    """One window: a frame, glass that reflects the sky (light at the top, darker lower down),
    sometimes curtains or blinds, a sill with a shadow under it."""
    d.rectangle([x - 2, y - 3, x + w + 2, y], fill=(232, 228, 220))                    # lintel
    d.rectangle([x, y, x + w, y + h], fill=frame)
    for k in range(h - 6):
        t = k / (h - 6)
        c = (int(176 - 120 * t), int(204 - 130 * t), int(226 - 136 * t)) if t < 0.55 else (int(58 - 14 * t), int(66 - 16 * t), int(76 - 18 * t))
        d.line([x + 3, y + 3 + k, x + w - 3, y + 3 + k], fill=c)
    if lit_inside:                                                                     # a warm room behind the glass
        d.rectangle([x + 3, y + h * 0.55, x + w - 3, y + h - 3], fill=(120, 96, 70))
    r = random.random()
    if r < 0.3:
        d.rectangle([x + 3, y + 3, x + w - 3, y + 3 + random.randint(5, h // 2)], fill=(236, 226, 204))   # blinds
    elif r < 0.5:
        cc = random.choice([(214, 120, 110), (230, 220, 190), (120, 160, 190)])
        d.rectangle([x + 3, y + 3, x + 3 + w * 0.22, y + h - 3], fill=cc)                                # curtains
        d.rectangle([x + w - 3 - w * 0.22, y + 3, x + w - 3, y + h - 3], fill=cc)
    d.rectangle([x + w // 2 - 1, y + 3, x + w // 2 + 1, y + h - 3], fill=frame)        # middle bar
    d.line([x + 6, y + 6, x + w * 0.4, y + 6], fill=(230, 240, 248), width=2)          # a glint
    d.rectangle([x - 4, y + h, x + w + 4, y + h + 4], fill=(244, 242, 236))            # sill
    d.rectangle([x - 4, y + h + 5, x + w + 4, y + h + 8], fill=(0, 0, 0, 40))


def facade(kind):
    """One tile of building wall: 2 windows wide, 2 floors high (8 m x 8 m).
    'stucco' is near-white (the building colour tints it), 'brick' is red brick, 'glass' is a modern tower."""
    S = 256
    if kind == 'glass':
        img = Image.new('RGB', (S, S))
        d = ImageDraw.Draw(img)
        for y in range(S):
            t = (y % 128) / 128
            d.line([(0, y), (S, y)], fill=(int(150 - 70 * t), int(180 - 70 * t), int(204 - 66 * t)))
        for k in range(18):                                         # different panes catch the sky differently
            x, y = random.randrange(0, 8) * 32, random.randrange(0, 4) * 64
            d.rectangle([x, y + 10, x + 31, y + 63], fill=random.choice([(70, 92, 112), (176, 204, 226), (96, 120, 142)]))
        for k in range(9):
            d.rectangle([k * 32 - 1, 0, k * 32 + 1, S], fill=(206, 212, 218))          # mullions
        for k in range(5):
            d.rectangle([0, k * 64 - 5, S, k * 64 + 5], fill=(84, 94, 104))            # floor bands
        return Texture(img)
    if kind == 'brick':
        img = Image.new('RGB', (S, S), (168, 156, 146))
        d = ImageDraw.Draw(img)
        for row in range(S // 5):                                    # small bricks: about 22 cm x 7 cm
            off = 0 if row % 2 else 5
            for col in range(-1, S // 10 + 1):
                v = rnd(-16, 16)
                base = random.choice([(158, 72, 52), (172, 84, 60), (142, 64, 48), (180, 96, 70)])
                d.rectangle([col * 10 + off + 1, row * 5 + 1, col * 10 + off + 9, row * 5 + 4],
                            fill=tuple(int(c + v) for c in base))
        frame = (236, 232, 224)
    else:
        img = _tint(_noise((S, S), 30, 1), (226, 224, 220), (255, 255, 255))
        d = ImageDraw.Draw(img)
        frame = random.choice([(74, 84, 98), (236, 236, 232), (52, 74, 70)])
    for fl in range(2):
        for col in range(2):
            _window(d, col * 128 + 34, fl * 128 + 26, 60, 74, frame, random.random() < 0.25)
        d.rectangle([0, fl * 128 + 124, S, fl * 128 + 127], fill=(0, 0, 0) if kind == 'brick' else (214, 210, 204))
    if kind == 'stucco':
        img = Image.blend(img, img.filter(ImageFilter.GaussianBlur(0.6)), 0.5)
    return Texture(img)


def shopfront():
    """Ground floor shop windows (8 m wide, 3.8 m high): shelves of goods, a warm light inside, a dark frame."""
    W, H = 512, 256
    img = Image.new('RGB', (W, H), (48, 52, 58))
    d = ImageDraw.Draw(img)
    for x0 in (14, 266):
        w = 232
        for k in range(196):                                       # inside: a warm room, lighter at the back
            t = k / 195
            d.line([x0, 28 + k, x0 + w, 28 + k], fill=(int(236 - 90 * t), int(214 - 96 * t), int(178 - 100 * t)))
        for level in (92, 140, 188):                                # shelves with goods
            d.rectangle([x0 + 8, level, x0 + w - 8, level + 4], fill=(150, 128, 104))
            px = x0 + 12
            while px < x0 + w - 24:
                bw, bh = random.randint(8, 18), random.randint(14, 34)
                d.rectangle([px, level - bh, px + bw, level], fill=random.choice(
                    [(255, 107, 91), (255, 210, 63), (31, 181, 168), (244, 239, 230), (155, 93, 229), (58, 134, 255)]))
                px += bw + random.randint(2, 6)
        d.polygon([(x0 + 10, 30), (x0 + 90, 30), (x0 + 10, 160)], fill=(242, 238, 226))       # sky reflection streak
        d.rectangle([x0 - 4, 24, x0 + w + 4, 28], fill=(30, 32, 36))
        d.rectangle([x0 - 4, 224, x0 + w + 4, 236], fill=(30, 32, 36))                        # base
        d.rectangle([x0 + w // 2 - 2, 28, x0 + w // 2 + 2, 224], fill=(30, 32, 36))           # middle bar
    d.rectangle([0, 0, W, 18], fill=(36, 38, 44))                                             # fascia
    return Texture(img)


def awning_texture(a, b):
    img = Image.new('RGB', (128, 64), b)
    d = ImageDraw.Draw(img)
    for k in range(0, 8, 2):
        d.rectangle([k * 16, 0, k * 16 + 15, 64], fill=a)
    d.rectangle([0, 58, 128, 64], fill=(40, 36, 32))                  # the hem's shadow
    return Texture(img)


def bark():
    img = _tint(_noise((64, 256), 40, 1), (120, 100, 76), (160, 138, 108))
    d = ImageDraw.Draw(img)
    for y in range(0, 256, 9):                                     # palm trunk rings: soft dark lines with a light edge
        d.line([(0, y), (64, y + random.randint(-1, 1))], fill=(98, 80, 58), width=2)
        d.line([(0, y + 3), (64, y + 3)], fill=(176, 156, 126), width=1)
    return Texture(img.filter(ImageFilter.SMOOTH))


def frond():
    """One palm leaf on a see-through background: a stem up the middle, leaflets either side."""
    img = Image.new('RGBA', (64, 256), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.line([32, 255, 32, 2], fill=(122, 106, 58, 255), width=3)
    y = 250
    while y > 6:
        t = 1 - y / 256
        L = 29 * math.sin(math.pi * (t * 0.92 + 0.06))
        for s in (-1, 1):
            c = random.choice([(65, 128, 58), (75, 143, 61), (56, 111, 46), (90, 156, 71), (79, 138, 53)])
            d.line([(32, y), (32 + s * L * 0.55, y - 5), (32 + s * L, y - 15)], fill=c + (255,), width=3)
        y -= 4.5
    return Texture(img)


def leaves():
    img = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for k in range(110):
        x, y = rnd(12, 116), rnd(12, 116)
        if (x - 64) ** 2 + (y - 64) ** 2 > 56 ** 2:
            continue
        c = random.choice([(61, 122, 53), (79, 143, 63), (47, 106, 44), (95, 160, 74), (70, 127, 56), (106, 168, 79)])
        a = rnd(0, math.pi)
        dx, dy = math.cos(a) * 9, math.sin(a) * 9
        d.polygon([(x - dx, y - dy), (x - dy * 0.5, y + dx * 0.5), (x + dx, y + dy), (x + dy * 0.5, y - dx * 0.5)], fill=c + (255,))
    return Texture(img)


TEXTURES = {}


def load_textures():
    """Draw every texture once (a second or two) and keep them in TEXTURES."""
    TEXTURES.update(asphalt=asphalt(), pavers=pavers(), grass=grass(), sand=sand(), water=water(),
                    stucco=[facade('stucco') for k in range(3)], brick=facade('brick'), glass=facade('glass'),
                    shopfront=[shopfront() for k in range(3)], bark=bark(), frond=frond(), leaves=leaves(),
                    awnings=[awning_texture(a, b) for a, b in [('#d7263d', '#f4efe6'), ('#1fb5a8', '#f4efe6'), ('#2b6f77', '#e9d8a6'),
                                                              ('#ffd23f', '#f4efe6'), ('#3a3f8f', '#f4efe6'), ('#2f7d32', '#f4efe6')]])
    return TEXTURES


# ================================================================== trees
def palm_shape(h, bend):
    """A palm: a curved trunk, thicker at the bottom, with rings; coconuts; 13 green fronds and 4 dead ones."""
    trunk, crown = Shape(), Shape()
    rings, around = 16, 9

    def centre(t):
        return bend * t ** 1.7, h * t, 0

    def point(i, j):
        t = i / rings
        cx, cy, cz = centre(t)
        r = 0.36 - 0.15 * t + 0.22 * (1 - t) ** 8
        a = 2 * math.pi * j / around
        return (cx + math.sin(a) * r, cy, cz + math.cos(a) * r), (math.sin(a), 0, math.cos(a)), (j / around, t * h / 1.6)
    trunk.add(grid(rings, around, point))
    tx, ty, tz = centre(1)
    for k in range(4):
        trunk.add(sphere(0.16, seg=8, rings=6), color='#6b5a2a', pos=(tx + math.cos(k * 1.6) * 0.25, ty - 0.25, tz + math.sin(k * 1.6) * 0.25))
    for k in range(13):
        crown.add(frond_shape(rnd(3.8, 5), rnd(0.05, 0.75), k * 27.7 + rnd(-8, 8), rnd(0.45, 0.9)),
                  color=random.choice(['#ffffff', '#f0ffe0', '#e0f0c8']), pos=(tx, ty, tz))
    for k in range(4):
        crown.add(frond_shape(rnd(2.4, 3), -1.25, rnd(0, 360), 0.05), color='#b08850', pos=(tx, ty, tz))
    return trunk, crown


def frond_shape(length, pitch, yaw, droop):
    """One frond: a strip that goes up and out, then droops, folded into a shallow V."""
    yaw = math.radians(yaw)
    n = 10
    side = (math.cos(yaw), 0, -math.sin(yaw))

    def point(i, j):
        t = i / n
        s = j - 1                                                   # -1, 0, 1 across the leaf
        w = 0.8 * math.sin(math.pi * min(1, t * 0.95 + 0.05)) ** 0.6
        dd = t * length
        y = math.sin(pitch) * dd - droop * dd * dd / length
        r = math.cos(pitch) * dd
        x, z = math.sin(yaw) * r + side[0] * w * s, math.cos(yaw) * r + side[2] * w * s
        nx, ny, nz = -side[0] * s * 0.35, 1, -side[2] * s * 0.35
        L = math.sqrt(nx * nx + ny * ny + nz * nz)
        return (x, y + (w * 0.3 if s else 0), z), (nx / L, ny / L, nz / L), (0.5 + s * 0.5, t)
    return grid(n, 2, point)


def tree_shape(h):
    """A leafy street tree: a trunk, four branches and a crown made of ~80 leaf cards."""
    trunk, crown = Shape(), Shape()
    trunk.add(cylinder(0.13, 0.2, h, seg=8, caps=False))
    for k in range(4):
        trunk.add(cylinder(0.05, 0.09, 1.6, seg=6, caps=False), pos=(0, h - 0.6, 0), roll=-40, yaw=k * 90 + rnd(-20, 20))
    cy = h + 0.6
    for bx, by, bz, br in [(0, 0, 0, 1.5), (0.9, 0.3, 0.3, 1.1), (-0.8, 0.2, -0.4, 1.1), (0.2, 0.8, -0.7, 1.0), (-0.3, -0.3, 0.9, 1.0)]:
        for k in range(16):
            nx, ny, nz = rnd(-1, 1), rnd(-0.6, 1), rnd(-1, 1)
            L = math.sqrt(nx * nx + ny * ny + nz * nz) or 1
            nx, ny, nz = nx / L, ny / L, nz / L
            p = (bx + nx * br * 0.75, cy + by + ny * br * 0.75, bz + nz * br * 0.75)
            o = len(crown.v)
            crown.add(quad(1.5, 1.5), color=random.choice(['#ffffff', '#e8f5d8', '#d8ecc0']), pos=p,
                      yaw=math.degrees(math.atan2(nx, nz)), pitch=-math.degrees(math.asin(ny)), roll=rnd(0, 360))
            for q in range(o, o + 4):                               # light the crown like one soft ball
                vx, vy, vz = crown.v[q][0], crown.v[q][1] - cy, crown.v[q][2]
                L = math.sqrt(vx * vx + vy * vy + vz * vz) or 1
                crown.n[q] = (vx / L, vy / L, vz / L)
    return trunk, crown


class Forest:
    """Collects every tree you plant, then builds them as a few big meshes (fast to draw)."""

    def __init__(self):
        self.palms = [palm_shape(h, b) for h, b in [(8.5, 0.6), (10, 1.4), (7.5, 1.0), (11, 2.0)]]
        self.trees = [tree_shape(3.4), tree_shape(4.0)]
        self.trunks, self.crowns, self.leafy = Shape(), Shape(), Shape()

    def palm(self, x, y, z):
        trunk, crown = random.choice(self.palms)
        yaw, s = rnd(0, 360), rnd(0.85, 1.12)
        self.trunks.add(trunk, pos=(x, y, z), yaw=yaw, scale=s, color='#ffffff')
        self.crowns.add(crown, pos=(x, y, z), yaw=yaw, scale=s)

    def tree(self, x, y, z):
        trunk, crown = random.choice(self.trees)
        yaw, s = rnd(0, 360), rnd(0.85, 1.15)
        self.trunks.add(trunk, pos=(x, y, z), yaw=yaw, scale=s, color='#9a8070')
        self.leafy.add(crown, pos=(x, y, z), yaw=yaw, scale=s)

    def build(self):
        T = TEXTURES
        Entity(model=self.trunks.mesh(), texture=T['bark'])
        for shape, tex in ((self.crowns, T['frond']), (self.leafy, T['leaves'])):
            if shape.v:
                e = Entity(model=shape.mesh(), texture=tex, double_sided=True)
                e.set_shader_input('alpha_cut', 0.5)


# ============================================================ street details
def street_details(blocks, cell, road, block, doors, forest, sidewalk_y=0.3):
    """Road markings, zebra crossings, traffic lights on every corner, benches, bins, hydrants,
    manhole covers and trees in iron grates along the kerb. All glued into a handful of meshes."""
    size = blocks * cell
    paint, metal, glow = Shape(), Shape(), Shape()
    white, yellow = '#eeeeea', '#f2c230'

    def near_door(x, z, r):
        return any((d['face'].x - x) ** 2 + (d['face'].z - z) ** 2 < r * r for d in doors)

    # road markings: a double yellow line down the middle, a white line at the edge, zebra crossings
    stripe, dash = box(0.12, 0.02, 1), box(0.14, 0.02, 2.2)
    for i in range(blocks + 1):
        for j in range(blocks):
            a, b = j * cell + road / 2 + 3.6, (j + 1) * cell - road / 2 - 3.6
            mid, length = (a + b) / 2, b - a
            line = i * cell
            for off in (-0.13, 0.13):
                paint.add(stripe, color=yellow, pos=(line + off, 0.03, mid), scale=(1, 1, length))
                paint.add(stripe, color=yellow, pos=(mid, 0.03, line + off), scale=(1, 1, length), yaw=90)
            for lane in (-3, 3):
                z = a + 1.5
                while z < b - 1.5:
                    paint.add(dash, color=white, pos=(line + lane, 0.03, z))
                    paint.add(dash, color=white, pos=(z, 0.03, line + lane), yaw=90)
                    z += 5
    zebra = box(0.55, 0.02, 3.2)
    for i in range(blocks + 1):
        for j in range(blocks + 1):
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                if not (0 <= i + dx <= blocks and 0 <= j + dz <= blocks):
                    continue
                cx, cz = i * cell + dx * (road / 2 + 2), j * cell + dz * (road / 2 + 2)
                for k in range(-4, 5):
                    o = k * 1.15
                    if dx:
                        paint.add(zebra, color=white, pos=(cx, 0.03, cz + o), yaw=90)
                    else:
                        paint.add(zebra, color=white, pos=(cx + o, 0.03, cz))
    # traffic lights: a pole on every corner, two signal boxes (one for each road), red/amber/green
    pole = cylinder(0.06, 0.08, 4.2, seg=8)
    sig, bulb = box(0.3, 1.05, 0.3), sphere(0.1, seg=8, rings=6)
    for i in range(blocks + 1):
        for j in range(blocks + 1):
            for sx, sz in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
                x, z = i * cell + sx * (road / 2 + 0.5), j * cell + sz * (road / 2 + 0.5)
                if x < 0 or x > size or z < 0 or z > size:
                    continue
                metal.add(pole, color='#2e3236', pos=(x, sidewalk_y, z))
                metal.add(sig, color='#1d2024', pos=(x, sidewalk_y + 3.4, z))
                lit = random.choice([0, 2])
                for k, c in enumerate(('#ff2a2a', '#ffb020', '#2aff6a')):
                    y = sidewalk_y + 3.75 - k * 0.33
                    for px, pz in ((0, 0.17), (0, -0.17), (0.17, 0), (-0.17, 0)):
                        target = glow if k == lit else metal
                        target.add(bulb, color=c if k == lit else '#2a2a2a', pos=(x + px, y, z + pz))
    # benches, bins, hydrants and trees along every block's sidewalk
    seat, slat = box(1.7, 0.04, 0.11), box(1.7, 0.11, 0.04)
    leg = box(0.06, 0.46, 0.06)
    bin_ = cylinder(0.27, 0.24, 0.85, seg=12)
    hyd, hyd_top = cylinder(0.14, 0.16, 0.6, seg=10), sphere(0.15, seg=10, rings=6)
    grate, manhole = box(1.3, 0.02, 1.3), cylinder(0.42, 0.42, 0.02, seg=14)
    for i in range(blocks):
        for j in range(blocks):
            x0, z0 = i * cell + road / 2, j * cell + road / 2

            def side(u, off):
                return [(x0 + u, z0 + off, 180), (x0 + u, z0 + block - off, 0),
                        (x0 + off, z0 + u, 270), (x0 + block - off, z0 + u, 90)]
            for u in (block * 0.3, block * 0.7):
                for x, z, r in side(u, 0.75):
                    if not near_door(x, z, 3.2):
                        forest.tree(x, sidewalk_y, z)
                        metal.add(grate, color='#2a2622', pos=(x, sidewalk_y + 0.01, z))
            for x, z, r in side(rnd(3, 6), 2.0):
                if near_door(x, z, 3) or random.random() > 0.6:
                    continue
                c, s_ = math.cos(math.radians(r)), math.sin(math.radians(r))

                def put(part, lx, ly, lz, col, tilt=0):          # place a part using the bench's own left/right and front/back
                    metal.add(part, color=col, pos=(x + lx * c + lz * s_, sidewalk_y + ly, z - lx * s_ + lz * c), yaw=r, pitch=tilt)
                for k in range(3):
                    put(seat, 0, 0.46, (k - 1) * 0.13, '#9a6a43')
                for k in range(2):
                    put(slat, 0, 0.62 + k * 0.15, -0.24 - k * 0.03, '#9a6a43', tilt=-12)
                for lx in (-0.75, 0.75):
                    put(leg, lx, 0.23, 0, '#2e3236')
                    put(leg, lx, 0.62, -0.26, '#2e3236')
            for x, z, r in side(rnd(block - 6, block - 3), 0.55):
                if not near_door(x, z, 2.5) and random.random() < 0.5:
                    metal.add(bin_, color='#2f4f3a', pos=(x, sidewalk_y, z))
            if random.random() < 0.7:
                x, z, r = random.choice(side(rnd(block * 0.45, block * 0.55), 0.45))
                if not near_door(x, z, 2.5):
                    metal.add(hyd, color='#c0261f', pos=(x, sidewalk_y, z))
                    metal.add(hyd_top, color='#c0261f', pos=(x, sidewalk_y + 0.62, z))
    for k in range(60):
        a = random.randint(0, blocks) * cell + rnd(-2.5, 2.5)
        b = random.randint(0, blocks - 1) * cell + road / 2 + rnd(3, block - 3)
        metal.add(manhole, color='#3a3a3c', pos=(a, 0.012, b) if random.random() < 0.5 else (b, 0.012, a))
    Entity(model=paint.mesh())
    Entity(model=metal.mesh())
    g = Entity(model=glow.mesh(), unlit=True)
    return g


# ===================================================================== cars
_CAR = {}


def _car_parts():
    """The shapes of a car, made once: a body and a glass cabin pushed out from side views, wheels, lights."""
    if _CAR:
        return _CAR
    body = extrude([(-2.05, 0.36), (2.05, 0.36), (2.12, 0.62), (2.0, 0.84), (1.2, 0.96), (-1.55, 0.98), (-2.02, 0.9), (-2.12, 0.62)], 1.96, 0.09)
    cabin = extrude([(1.12, 0.95), (0.32, 1.48), (-1.12, 1.5), (-1.72, 0.97)], 1.66, 0.06)
    roof = box(1.5, 0.05, 1.36)
    tire = cylinder(0.42, 0.42, 0.28, seg=18)
    rim = cylinder(0.26, 0.26, 0.3, seg=12)
    dark, chrome, lamps = Shape(), Shape(), Shape()
    for x in (-0.93, 0.93):
        for z in (1.32, -1.32):
            dark.add(tire, pos=(x + 0.14, 0.42, z), roll=90, color='#161616')
            chrome.add(rim, pos=(x + 0.15, 0.42, z), roll=90, color='#8d939b')
    for x in (-0.62, 0.62):
        lamps.add(box(0.42, 0.14, 0.06), pos=(x, 0.74, 2.12), color='#fff6d8')
        lamps.add(box(0.4, 0.14, 0.06), pos=(x, 0.76, -2.12), color='#ff2a2a')
    dark.add(box(0.9, 0.18, 0.05), pos=(0, 0.58, 2.13), color='#1a1c1f')                  # grille
    dark.add(box(1.9, 0.12, 0.08), pos=(0, 0.42, 2.12), color='#1a1c1f')                  # bumpers
    dark.add(box(1.9, 0.12, 0.08), pos=(0, 0.42, -2.12), color='#1a1c1f')
    chrome.add(box(0.5, 0.13, 0.02), pos=(0, 0.5, 2.17), color='#f4f4f0')                 # number plates
    chrome.add(box(0.5, 0.13, 0.02), pos=(0, 0.55, -2.17), color='#f4f4f0')
    paint = Shape()
    paint.add(body)
    paint.add(roof, pos=(0, 1.52, -0.4))
    for x in (-1.05, 1.05):
        paint.add(box(0.1, 0.1, 0.18), pos=(x, 1.02, 0.95))                              # mirrors
    glass = Shape()
    glass.add(cabin, color='#2a3846')
    _CAR.update(paint=paint, glass=glass, dark=dark, chrome=chrome, lamps=lamps)
    return _CAR


def car_model(parent, paint, police=False):
    """Build a car's parts under `parent`. Returns the painted body entity (recolour it to repaint)."""
    P = _car_parts()
    body = Entity(parent=parent, model=P['paint'].mesh(), color=paint)
    body.set_shader_input('gloss', 0.4)
    glass = Entity(parent=parent, model=P['glass'].mesh())
    glass.set_shader_input('gloss', 1.0)
    Entity(parent=parent, model=P['dark'].mesh())
    chrome = Entity(parent=parent, model=P['chrome'].mesh())
    chrome.set_shader_input('gloss', 0.8)
    Entity(parent=parent, model=P['lamps'].mesh(), unlit=True)
    if police:
        stripe = Shape()
        for x in (-0.99, 0.99):
            stripe.add(box(0.03, 0.3, 2.6), pos=(x, 0.66, -0.1), color='#151b33')
        Entity(parent=parent, model=stripe.mesh())
        for x, side in ((-1.02, -1), (1.02, 1)):
            Entity(parent=parent, model='quad', texture=police_text(), position=(x, 0.66, -0.1), rotation_y=90 * side,
                   scale=(1.8, 0.28), unlit=True)
    return body


_POLICE = []


def police_text():
    if not _POLICE:
        img = Image.new('RGBA', (256, 40), (0, 0, 0, 0))
        from PIL import ImageFont
        ImageDraw.Draw(img).text((128, 21), 'POLICE', fill=(255, 255, 255, 255), font=ImageFont.load_default(size=32), anchor='mm')
        _POLICE.append(Texture(img))
    return _POLICE[0]
