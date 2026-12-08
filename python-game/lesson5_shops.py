# =====================================================================
#  NEON BY THE BAY - LESSON 5: shops, police and choosing who you are
# =====================================================================
#  New ideas in this lesson:
#    - textures made with code : PIL draws windows, shop fronts and signs
#                                into pictures, and we wrap them on buildings
#    - combine()               : glue hundreds of small shapes into ONE mesh
#                                so the game stays fast
#    - menus with Buttons      : pick Maya or Leo, buy things in a shop
#    - more AI states          : people step aside, go into shops, get annoyed
#                                when you bump into them
#    - police that chase you   : wanted level, a siren, "Busted!"
#    - teleporting             : the inside of every shop is ONE room far away
#
#  Run it:   .venv\Scripts\python lesson5_shops.py
#  Controls: W/S/A/D move | hold Shift to run | E car in/out, doors, buy at the counter
#            T say "excuse me" | R radio station | N music on/off | H horn
#            G switch Maya/Leo | M mute everything
# =====================================================================

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

import sound_maker
from people import Person

sound_maker.make_all()        # makes the .wav files the first time (takes a few seconds)

from ursina import *

app = Ursina(title='Neon by the Bay - Lesson 5')
Sky()
camera.fov = 80
SOUNDS = Path(__file__).resolve().parent / 'sounds'

# ---------- Textures drawn with code (PIL) -------------------------------
# A texture is just a picture. We draw it pixel by pixel with PIL, then
# Ursina wraps it around a cube. The building's colour tints it.


def font(size):
    return ImageFont.load_default(size=size)


def window_texture():
    """4 x 4 windows: frame, glass that's lighter at the top, sometimes blinds, a sill."""
    img = Image.new('RGB', (256, 256), 'white')
    d = ImageDraw.Draw(img)
    for row in range(4):
        d.rectangle([0, row * 64 + 58, 256, row * 64 + 63], fill=(225, 225, 225))     # floor line
        for col in range(4):
            x, y = col * 64 + 12, row * 64 + 9
            d.rectangle([x, y, x + 40, y + 43], fill=(89, 98, 112))                    # frame
            for k in range(37):                                                        # glass gradient
                t = k / 36
                shade = (int(196 - 144 * t), int(221 - 149 * t), int(238 - 148 * t))
                d.line([x + 3, y + 3 + k, x + 37, y + 3 + k], fill=shade)
            if random.random() < 0.35:                                                 # blinds
                d.rectangle([x + 3, y + 3, x + 37, y + 3 + random.randint(6, 22)], fill=(239, 227, 200))
            d.rectangle([x + 19, y + 3, x + 20, y + 39], fill=(89, 98, 112))           # middle bar
            d.rectangle([x - 3, y + 43, x + 43, y + 45], fill=(241, 241, 241))         # sill
    return Texture(img)


def shopfront_texture():
    """Two big shop windows with goods on display."""
    img = Image.new('RGB', (256, 128), (58, 63, 71))
    d = ImageDraw.Draw(img)
    for x in (8, 132):
        for k in range(106):
            t = k / 105
            d.line([x, 16 + k, x + 116, 16 + k], fill=(int(169 - 125 * t), int(199 - 141 * t), int(218 - 148 * t)))
        for n in range(5):
            h = random.randint(14, 40)
            d.rectangle([x + 8 + n * 22, 122 - h, x + 24 + n * 22, 122],
                        fill=random.choice([(255, 107, 91), (255, 210, 63), (31, 181, 168), (244, 239, 230), (155, 93, 229)]))
    return Texture(img)


def sign_texture(words, background, ink):
    img = Image.new('RGB', (256, 64), background)
    ImageDraw.Draw(img).text((128, 33), words, fill=ink, font=font(34), anchor='mm')
    return Texture(img)


WINDOWS = window_texture()
SHOPFRONT = shopfront_texture()
SHOP_NAMES = ['Bay Mart', 'Sunset Cafe', 'Palm Pharmacy', 'Neon Arcade', 'Tide Records', 'Surf Shack', 'Taco Wave']
SIGNS = {name: sign_texture(name, (29, 31, 43), random.choice(['#ff4f7b', '#2fe6d3', '#ffd23f'])) for name in SHOP_NAMES}

# ---------- City ------------------------------------------------------------
BLOCKS, BLOCK, ROAD = 5, 30, 12
CELL = BLOCK + ROAD
SIZE = BLOCKS * CELL
LOOP = BLOCK - 2.4                 # people walk a square loop around each block, this long per side
PASTELS = ['#ffb4a2', '#a8e6cf', '#fff1b5', '#b5d8ff', '#ffd1e8', '#f7f4ee', '#c9f2ef', '#ffc68a']

Entity(model='cube', y=-0.5, scale=(1000, 1, 1000), color=color.hex('#86c47a'))
Entity(model='cube', position=(SIZE / 2, 0.01, SIZE / 2), scale=(SIZE + ROAD, 0.02, SIZE + ROAD), color=color.hex('#3d3c46'))

details = Entity()                 # every small untextured shape goes in here; we combine() them at the end
buildings, doors = [], []


def detail(**kwargs):
    return Entity(parent=details, **kwargs)


def nearest_on_loop(corner, x, z):
    """Closest point on a block's walking loop, as a distance travelled along the loop."""
    lx, lz = clamp(x - corner.x, 0, LOOP), clamp(z - corner.z, 0, LOOP)
    gaps = [lz, LOOP - lx, LOOP - lz, lx]
    side = gaps.index(min(gaps))
    return [lx, LOOP + lz, 3 * LOOP - lx, 4 * LOOP - lz][side]


for i in range(BLOCKS):
    for j in range(BLOCKS):
        x, z = i * CELL + ROAD / 2 + BLOCK / 2, j * CELL + ROAD / 2 + BLOCK / 2
        Entity(model='cube', position=(x, 0.15, z), scale=(BLOCK, 0.3, BLOCK), color=color.hex('#e3d6c6'))
        w, d, h = random.uniform(18, BLOCK - 7), random.uniform(18, BLOCK - 7), random.uniform(10, 45)
        # the building, wrapped in windows: about one window every 4 m, one floor every 4 m
        buildings.append(Entity(model='cube', position=(x, h / 2, z), scale=(w, h, d), texture=WINDOWS,
                                texture_scale=(round(w / 4) / 4, round(h / 4) / 4), color=color.hex(random.choice(PASTELS))))
        # ground floor shops, a ledge, a cornice round the roof, a roof, air conditioners
        Entity(model='cube', position=(x, 2.2, z), scale=(w + 0.12, 3.8, d + 0.12), texture=SHOPFRONT, texture_scale=(round(w / 8), 1))
        detail(model='cube', position=(x, 4.2, z), scale=(w + 0.5, 0.25, d + 0.5), color=color.hex('#ebe4d8'))
        detail(model='cube', position=(x, h - 0.1, z), scale=(w + 0.6, 0.45, d + 0.6), color=color.hex('#ebe4d8'))
        detail(model='cube', position=(x, h + 0.15, z), scale=(w - 0.4, 0.12, d - 0.4), color=color.hex('#8d8a86'))
        for n in range(random.randint(1, 3)):
            detail(model='cube', position=(x + random.uniform(2 - w / 2, w / 2 - 2), h + 0.7, z + random.uniform(2 - d / 2, d / 2 - 2)),
                   scale=(1.6, 1, 1.2), color=color.hex('#c9ccd1'))

        # The front door, on a random side. (nx, nz) points out of the building.
        nx, nz = random.choice([(1, 0), (-1, 0), (0, 1), (0, -1)])
        along = random.uniform(-1, 1) * ((d if nx else w) / 2 - 3)
        fx = x + nx * w / 2 if nx else x + along
        fz = z + nz * d / 2 if nz else z + along
        turn = math.degrees(math.atan2(nx, nz))          # which way the door faces
        name = random.choice(SHOP_NAMES)
        detail(model='cube', position=(fx + nx * 0.06, 1.75, fz + nz * 0.06), rotation_y=turn, scale=(2.1, 2.9, 0.2), color=color.hex('#2a2522'))
        detail(model='cube', position=(fx + nx * 0.1, 1.6, fz + nz * 0.1), rotation_y=turn, scale=(1.6, 2.6, 0.14), color=color.hex('#24323e'))
        detail(model='cube', position=(fx + nx * 0.8, 3.2, fz + nz * 0.8), rotation=(17, turn, 0), scale=(3.6, 0.1, 1.5),
               color=color.hex(random.choice(['#ff6b5b', '#1fb5a8', '#ffd23f', '#9b5de5'])))       # awning
        Entity(model='quad', position=(fx + nx * 0.25, 3.65, fz + nz * 0.25), rotation_y=turn + 180, scale=(3.4, 0.7),
               texture=SIGNS[name])                                                                 # shop sign
        corner = Vec3(i * CELL + ROAD / 2 + 1.2, 0.3, j * CELL + ROAD / 2 + 1.2)
        lx = (LOOP if nx > 0 else 0) if nx else clamp(fx - corner.x, 0, LOOP)
        lz = (LOOP if nz > 0 else 0) if nz else clamp(fz - corner.z, 0, LOOP)
        doors.append(dict(name=name, block=(i, j), normal=Vec3(nx, 0, nz), turn=turn,
                          face=Vec3(fx, 0.3, fz), outside=Vec3(fx + nx * 1.1, 0.3, fz + nz * 1.1),
                          loop_point=corner + Vec3(lx, 0, lz), loop_t=nearest_on_loop(corner, corner.x + lx, corner.z + lz)))

        # street lamps in the middle of each side of the block
        for lamp_x, lamp_z, lamp_turn in [(x, z - BLOCK / 2 + 0.7, 180), (x, z + BLOCK / 2 - 0.7, 0),
                                          (x - BLOCK / 2 + 0.7, z, 270), (x + BLOCK / 2 - 0.7, z, 90)]:
            lamp = Entity(position=(lamp_x, 0.3, lamp_z), rotation_y=lamp_turn)
            Entity(parent=lamp, model='cube', y=2.7, scale=(0.15, 5.4, 0.15), color=color.hex('#3b3f46'))
            Entity(parent=lamp, model='cube', position=(0, 5.4, 0.7), scale=(0.08, 0.08, 1.5), color=color.hex('#3b3f46'))
            Entity(parent=lamp, model='cube', position=(0, 5.33, 1.35), scale=(0.32, 0.14, 0.62), color=color.hex('#fff0b0'))
            lamp.parent = details

details.combine()                  # hundreds of shapes -> one mesh: much faster to draw


def hits_building(pos, radius):
    for b in buildings:
        if abs(pos.x - b.x) < b.scale_x / 2 + radius and abs(pos.z - b.z) < b.scale_z / 2 + radius:
            return True
    return False


def random_road_spot():
    line = random.randint(0, BLOCKS) * CELL + random.choice([-4.5, 4.5])
    along = random.randint(0, BLOCKS - 1) * CELL + ROAD / 2 + random.uniform(4, BLOCK - 4)
    return Vec3(line, 0, along) if random.random() < 0.5 else Vec3(along, 0, line)


# ---------- Inside a shop: ONE room far away; every door leads here ---------
SX, SZ = -300, -300
EXIT = Vec3(SX, 0, SZ - 6.2)
COUNTER = Vec3(SX + 6, 0, SZ + 2.5)          # stand here to buy things
room_solids = []                              # (x, z, width, depth) boxes you can't walk through


def room_part(x, y, z, sx, sy, sz, colour, solid=False, **kwargs):
    e = Entity(model='cube', position=(SX + x, y, SZ + z), scale=(sx, sy, sz), color=color.hex(colour), **kwargs)
    if solid:
        room_solids.append((SX + x, SZ + z, sx, sz))
    return e


room_part(0, -0.05, 0, 20, 0.1, 14, '#ece6da')                                   # floor
room_part(0, 4.45, 0, 20.4, 0.1, 14.4, '#f4f0e6')                                # ceiling
for x, z, sx, sz in [(0, 7.1, 20.4, 0.2), (0, -7.1, 20.4, 0.2), (-10.1, 0, 0.2, 14.4), (10.1, 0, 0.2, 14.4)]:
    room_part(x, 2.2, z, sx, 4.4, sz, '#f4ecdc')                                  # walls
    room_part(x, 0.55, z, max(sx, 0.3), 1.1, max(sz, 0.3), '#2b6f77')             # coloured lower band
for x in (-6, 0, 6):
    for z in (-3.5, 0, 3.5):
        room_part(x, 4.38, z, 2.4, 0.05, 0.5, '#fffbea', unlit=True)              # ceiling lights
room_part(6, 0.525, 4, 5, 1.05, 1.1, '#9a6a43', solid=True)                       # counter
room_part(6, 1.08, 4, 5.2, 0.06, 1.25, '#d9d4cc')
room_part(5, 1.26, 4, 0.5, 0.3, 0.4, '#2a2f36')                                   # till
room_part(7.8, 1.36, 4, 0.4, 0.5, 0.4, '#2a2f36')                                 # coffee machine
products = Entity()
PRODUCT_COLOURS = ['#ff6b5b', '#1fb5a8', '#ffd23f', '#3a86ff', '#9b5de5', '#f15bb5', '#8ac926']
for shelf_z in (-1, 2.5):                                                         # two aisles of shelves
    room_part(-3, 0.95, shelf_z, 9, 1.9, 0.12, '#d9d4cc', solid=True)
    room_solids.append((SX - 3, SZ + shelf_z, 9, 0.9))
    for level in (0.15, 0.75, 1.35):
        room_part(-3, level, shelf_z, 9, 0.05, 0.9, '#d9d4cc')
        for side in (-1, 1):
            px = -7.3
            while px < 1.2:
                w, h = random.uniform(0.22, 0.4), random.uniform(0.22, 0.45)
                Entity(parent=products, model='cube', position=(SX + px + w / 2, level + 0.025 + h / 2, SZ + shelf_z + side * 0.25),
                       scale=(w, h, 0.28), color=color.hex(random.choice(PRODUCT_COLOURS)))
                px += w + 0.06
room_part(-9.55, 1.2, 0.5, 0.9, 2.4, 9, '#2a2f36', solid=True)                    # drinks fridge
for level in (0.3, 0.82, 1.34, 1.86):
    for k in range(55):
        Entity(parent=products, model='cube', position=(SX - 9.35, level + 0.15, SZ - 3.85 + k * 0.16), scale=(0.09, 0.28, 0.09),
               color=color.hex(random.choice(['#d7263d', '#1fb5a8', '#ffd23f', '#8ac926', '#f4efe6'])))
room_part(-9.07, 1.2, 0.5, 0.03, 2.3, 9, '#dff2ff', alpha=0.25)                   # fridge glass
room_part(9, 0.425, -2, 1.2, 0.85, 3, '#f7f7f7', solid=True)                      # ice-cream freezer
for side in (-1, 1):
    room_part(side * 5.6, 1.7, -6.97, 6.4, 2.2, 0.06, '#d8ecf7', unlit=True)      # front windows
room_part(0, 1.3, -6.95, 1.8, 2.6, 0.12, '#2b3a48')                              # exit door
Entity(model='quad', position=(SX, 3.2, SZ - 6.85), scale=(1.1, 0.38), texture=sign_texture('EXIT', (15, 81, 50), '#7dffb0'))
inside_sign = Entity(model='quad', position=(SX + 6, 3.3, SZ + 6.95), scale=(4.2, 0.85), rotation_y=180, texture=SIGNS['Bay Mart'])
products.combine()

clerk = Person(position=(SX + 6, 0, SZ + 5.2), rotation_y=180)
shoppers = []
for path in ([(-8.3, 0.75), (2.5, 0.75), (2.5, -3), (-8.3, -3)], [(-8, -4.8), (1, -4.8), (1, -3.2), (-8, -3.2)]):
    s = Person(position=(SX + path[0][0], 0, SZ + path[0][1]))
    s.path, s.stop, s.wait, s.bump_cool = [Vec3(SX + a, 0, SZ + b) for a, b in path], 1, 0, 0
    shoppers.append(s)


def hits_room(pos, radius):
    if abs(pos.x - SX) > 9.7 - radius or abs(pos.z - SZ) > 6.8 - radius:
        return True
    return any(abs(pos.x - x) < w / 2 + radius and abs(pos.z - z) < d / 2 + radius for x, z, w, d in room_solids)


# ---------- Sound and music -------------------------------------------------
sound_on = 1
music_on = True


def play(name, volume=0.6):
    """Play a sound effect once."""
    if (SOUNDS / f'{name}.wav').exists():
        Audio(SOUNDS / f'{name}.wav', volume=volume * sound_on, auto_destroy=True)


engine_sound = Audio(SOUNDS / 'engine.wav', loop=True, volume=0)
siren_sound = Audio(SOUNDS / 'siren.wav', loop=True, volume=0)
STATIONS = [('Sunset FM 88.3', 'sunset_fm'), ('Bay Bounce 101.7', 'bay_bounce'), ('Low Tide 94.1', 'low_tide')]
radio = [Audio(SOUNDS / f'{file}.wav', loop=True, volume=0) for title, file in STATIONS]
station = 0

# ---------- Roads (for traffic and police AI, like lesson 4) ---------------
DIRECTIONS = [(0, 1), (1, 0), (0, -1), (-1, 0)]


def on_map(i, j):
    return 0 <= i <= BLOCKS and 0 <= j <= BLOCKS


def lane_point(i, j, d):
    angle = math.radians(d * 90)
    return Vec3(i * CELL + math.cos(angle) * 3, 0, j * CELL - math.sin(angle) * 3)


def turn_towards(current, target, amount):
    diff = (target - current + 180) % 360 - 180
    return current + diff * amount


# ---------- Cars: parked, traffic, police and yours -----------------------
class Car(Entity):
    def __init__(self, position, paint, kind='parked'):
        super().__init__(position=position)
        self.kind = kind              # 'parked', 'traffic', 'police' or 'player'
        self.speed, self.wait, self.ignore_traffic = 0, 0, 0
        Entity(parent=self, model='cube', y=0.75, scale=(2, 0.8, 4.2), color=paint)
        Entity(parent=self, model='cube', y=1.45, z=-0.2, scale=(1.7, 0.65, 2.1), color=color.hex('#2b3a48'))
        for x in (-1, 1):
            for z in (-1.3, 1.3):
                Entity(parent=self, model='cube', position=(x, 0.45, z), scale=(0.35, 0.9, 0.9), color=color.black)
            Entity(parent=self, model='cube', position=(x * 0.6, 0.85, 2.11), scale=(0.4, 0.2, 0.05), color=color.hex('#fff6d8'))
        if kind == 'police':
            Entity(parent=self, model='cube', position=(0, 0.8, 0.2), scale=(2.02, 0.3, 1.4), color=color.hex('#1b1b2a'))
            self.lights = [Entity(parent=self, model='cube', position=(x, 1.88, -0.2), scale=(0.6, 0.22, 0.35), color=c, unlit=True)
                           for x, c in ((-0.35, color.red), (0.35, color.azure))]

    def drive(self):
        """You drive."""
        if held_keys['w']:
            self.speed += 16 * time.dt
        elif held_keys['s']:
            self.speed -= 30 * time.dt if self.speed > 0 else 10 * time.dt
        else:
            self.speed -= self.speed * 0.8 * time.dt
        if held_keys['space']:
            self.speed -= self.speed * 2.5 * time.dt
        self.speed = clamp(self.speed, -12, 40)
        self.rotation_y += (held_keys['d'] - held_keys['a']) * 100 * time.dt * clamp(self.speed / 8, -1, 1)
        new_position = self.position + self.forward * self.speed * time.dt
        crashed = hits_building(new_position, 1.6)
        for other in cars:
            if other is not self and distance_xz(other.position, new_position) < 3.5:
                crashed = True
                if other.kind == 'police' and abs(self.speed) > 8:
                    raise_heat(1)
                other.speed = 0
        if crashed:
            if abs(self.speed) > 8:
                play('crash', min(1, abs(self.speed) / 30))
                camera.shake(duration=0.2, magnitude=abs(self.speed) / 40)
            self.speed *= -0.3
        else:
            self.position = new_position

    def start_route(self, i=None, j=None):
        i = random.randint(0, BLOCKS) if i is None else i
        j = random.randint(0, BLOCKS) if j is None else j
        self.dir = random.choice([d for d in range(4) if on_map(i + DIRECTIONS[d][0], j + DIRECTIONS[d][1])])
        self.position = lane_point(i, j, self.dir)
        self.rotation_y = self.dir * 90
        self.ni, self.nj = i + DIRECTIONS[self.dir][0], j + DIRECTIONS[self.dir][1]

    def follow_road(self, top_speed, towards=None):
        """Drive along the lanes. With `towards`, pick the turn that gets closest to it (police)."""
        target = lane_point(self.ni, self.nj, self.dir)
        if distance_xz(self.position, target) < 2:
            choices = [d for d in range(4) if (towards or d != (self.dir + 2) % 4)
                       and on_map(self.ni + DIRECTIONS[d][0], self.nj + DIRECTIONS[d][1])]
            if towards:
                choices.sort(key=lambda d: distance_xz(Vec3((self.ni + DIRECTIONS[d][0]) * CELL, 0, (self.nj + DIRECTIONS[d][1]) * CELL), towards))
                self.dir = choices[0]
            else:
                self.dir = random.choice(choices)
            self.ni += DIRECTIONS[self.dir][0]
            self.nj += DIRECTIONS[self.dir][1]
            return
        self.speed += (top_speed - self.speed) * min(1, 2 * time.dt)
        heading = math.degrees(math.atan2(target.x - self.x, target.z - self.z))
        self.rotation_y = turn_towards(self.rotation_y, heading, min(1, 5 * time.dt))
        self.position += self.forward * self.speed * time.dt

    def something_ahead(self):
        things = [c for c in cars if c is not self] + ([player] if current_car is None else [])
        for t in things:
            rel = t.position - self.position
            ahead = rel.x * self.forward.x + rel.z * self.forward.z
            side = abs(rel.x * self.forward.z - rel.z * self.forward.x)
            if 0 < ahead < 8 and side < 2:
                return True
        return False

    def think(self):
        """Traffic AI (from lesson 4): follow the road, brake for things ahead."""
        self.ignore_traffic -= time.dt
        if self.ignore_traffic <= 0 and self.something_ahead():
            self.speed = max(0, self.speed - 25 * time.dt)
            self.wait += time.dt
            if self.wait > 3:
                self.ignore_traffic, self.wait = 1.5, 0
        else:
            self.wait = 0
            self.follow_road(12)

    def chase(self, target):
        """Police AI: drive straight at you when close and nothing is in the way, else use the roads."""
        top = 18 + wanted * 3
        for n, light in enumerate(self.lights):                    # flashing lights
            light.enabled = int(time.time() * 6 + n) % 2 == 0
        gap = distance_xz(self, target)
        if gap < 4:                                                # right next to you: stop
            self.speed *= 0.8
            return
        if gap < 30:
            heading = math.degrees(math.atan2(target.x - self.x, target.z - self.z))
            self.rotation_y = turn_towards(self.rotation_y, heading, min(1, 4 * time.dt))
            self.speed += (top - self.speed) * min(1, 2 * time.dt)
            step = self.position + self.forward * self.speed * time.dt
            if not hits_building(step, 1.6):
                self.position = step
                self.on_road = False
                return
        if not getattr(self, 'on_road', True):                     # back onto the road grid
            self.ni, self.nj = int(clamp(round(self.x / CELL), 0, BLOCKS)), int(clamp(round(self.z / CELL), 0, BLOCKS))
            self.dir, self.on_road = int(round(self.rotation_y / 90)) % 4, True
        self.follow_road(top, towards=target)


PAINTS = ['#ff6b5b', '#1fb5a8', '#ffd23f', '#3a86ff', '#ff9f1c', '#f7f4ee', '#2b2d42']
cars = []
for n in range(6):
    c = Car(random_road_spot(), color.hex(random.choice(PAINTS)))
    c.rotation_y = random.choice([0, 90, 180, 270])
    cars.append(c)
for n in range(10):
    c = Car(Vec3(0, 0, 0), color.hex(random.choice(PAINTS)), kind='traffic')
    c.start_route()
    cars.append(c)


# ---------- Pedestrians: walk, step aside, go shopping, run, fall ----------
BUMP_LINES = ['Hey, watch it!', 'Excuse me!?', 'Whoa, careful!', 'Do you mind?']
SORRY_LINES = ['Oh, sorry!', 'Pardon me', 'After you', 'Oops, my bad']
REPLY_LINES = ['Sure!', 'No problem', 'Oh, go ahead', 'Sorry!']


class Pedestrian(Person):
    def __init__(self):
        super().__init__()
        i, j = random.randint(0, BLOCKS - 1), random.randint(0, BLOCKS - 1)
        self.block = (i, j)
        self.corner = Vec3(i * CELL + ROAD / 2 + 1.2, 0.3, j * CELL + ROAD / 2 + 1.2)
        self.t = random.uniform(0, 4 * LOOP)
        self.way = random.choice([1, -1])
        self.pace = random.uniform(4.2, 5.4) if random.random() < 0.15 else random.uniform(1.8, 2.6)   # some people jog
        self.state = 'walk'           # walk / go / inside / flee / knocked
        self.timer, self.door_cool, self.dodge_cool, self.bump_cool = 0, random.uniform(0, 5), 0, 0
        self.target, self.then, self.door = None, None, None
        self.position, _ = self.spot_on_path(self.t)

    def spot_on_path(self, t):
        t %= 4 * LOOP
        seg, u = int(t // LOOP), t % LOOP
        ox, oz, heading = [(u, 0, 90), (LOOP, u, 0), (LOOP - u, LOOP, 270), (0, LOOP - u, 180)][seg]
        return self.corner + Vec3(ox, 0, oz), heading

    def go_to(self, point, then):
        """Walk in a straight line to a point, then switch to the state `then`."""
        self.state, self.target, self.then = 'go', Vec3(point.x, 0.3, point.z), then

    def back_to_loop(self):
        self.t = nearest_on_loop(self.corner, self.x, self.z)
        self.go_to(self.spot_on_path(self.t)[0], 'walk')

    def step_aside(self, mover):
        """Step 1.6 m sideways, out of the way of someone walking along `mover.forward`."""
        self.dodge_cool = 3
        rel = self.position - mover.position
        f = mover.forward
        side = 1 if rel.x * f.z - rel.z * f.x > 0 else -1
        spot = self.position + Vec3(f.z, 0, -f.x) * side * 1.6
        if not hits_building(spot, 0.35):
            self.go_to(spot, 'back')

    def think(self):
        if self.state == 'knocked':
            self.timer -= time.dt
            if self.timer <= 0:
                self.rotation_z = 0
                self.back_to_loop()
            return
        if self.state == 'inside':
            self.timer -= time.dt
            if self.timer <= 0:                                   # come back out of the shop
                self.visible = True
                self.position = self.door['face'] + self.door['normal'] * 0.35
                self.t = self.door['loop_t']
                self.go_to(self.door['loop_point'], 'walk')
            return

        # Danger: your car or a police car, going fast, close by
        for car in cars:
            if car.kind in ('player', 'police') and abs(car.speed) > 6 and distance_xz(car, self) < 10:
                if distance_xz(car, self) < 1.8:
                    self.state, self.timer, self.rotation_z, self.y = 'knocked', 6, 90, 0.45
                    play('scream', 0.4)
                    if car.kind == 'player':
                        raise_heat(1)
                    return
                if self.state != 'flee':
                    self.state, self.timer = 'flee', 2
                    if random.random() < 0.3:
                        self.say(random.choice(['Aaah!', 'Watch out!', 'Slow down!']))
                    ahead, _ = self.spot_on_path(self.t + self.way)
                    if distance_xz(ahead, car) < distance_xz(self, car):
                        self.way *= -1

        # You walk up to them: they step aside by themselves
        self.dodge_cool -= time.dt
        if (self.state == 'walk' and self.dodge_cool <= 0 and current_car is None and inside is None
                and distance_xz(self, player) < 1.7):
            self.step_aside(player)
            if random.random() < 0.5:
                self.say(random.choice(SORRY_LINES))

        speed = 0
        if self.state == 'flee':
            self.timer -= time.dt
            if self.timer <= 0:
                self.state = 'walk'
            speed = 6
            self.t += self.way * speed * time.dt
            self.position, heading = self.spot_on_path(self.t)
            self.rotation_y = heading if self.way > 0 else heading + 180
        elif self.state == 'go':
            gap = self.target - self.position
            if gap.length() < 0.15:
                if self.then == 'inside':
                    self.state, self.visible, self.timer = 'inside', False, random.uniform(5, 15)
                elif self.then == 'back':
                    self.back_to_loop()
                else:
                    self.state = 'walk'
            else:
                speed = self.pace
                self.position += gap.normalized() * min(gap.length(), speed * time.dt)
                self.rotation_y = math.degrees(math.atan2(gap.x, gap.z))
        else:                                                         # walk round the block
            speed = self.pace
            self.t += self.way * speed * time.dt
            self.position, heading = self.spot_on_path(self.t)
            self.rotation_y = heading if self.way > 0 else heading + 180
            self.door_cool -= time.dt
            if self.door_cool <= 0:                                   # passing a shop door? maybe go in
                for door in doors:
                    if door['block'] == self.block and distance_xz(self, door['loop_point']) < 0.8:
                        self.door_cool = 6
                        if random.random() < 0.5:
                            self.door = door
                            self.go_to(door['face'] + door['normal'] * 0.35, 'inside')
                        break
        self.walk_animation(speed)


people = [Pedestrian() for n in range(26)]

# ---------- You: Maya or Leo ----------------------------------------------
HEROES = {
    'female': dict(name='Maya Reyes', blurb='Courier. Knows every shortcut in town.',
                   look=dict(shirt='#ff6b5b', skin='#c68642', hair='#1b1b1b', trousers='#33415c', skirt=False, long_hair=True)),
    'male': dict(name='Leo Brooks', blurb='Ex-surfer. Drives a little too fast.',
                 look=dict(shirt='#1fb5a8', skin='#e0ac69', hair='#3b2416', trousers='#2b2d42', beard=False)),
}
START = Vec3(SIZE + 4, 0, SIZE / 2)
player = Person(gender='female', look=HEROES['female']['look'], position=START)
current_car = None
inside = None                      # the door you went through, while you're in a shop
boost_time, boost = 0, 1           # drinks make you run faster for a while

# ---------- Money, jobs, wanted level -----------------------------------------
cash = 100
pickups = [Entity(model='cube', position=random_road_spot() + Vec3(0, 1.2, 0), scale=(1.3, 0.7, 0.3),
                  color=color.hex('#5bd96a')) for n in range(10)]
pickup_beam = Entity(model=Cylinder(16), scale=(4, 40, 4), color=color.rgba(1, 0.82, 0.25, 0.4))
drop_beam = Entity(model=Cylinder(16), scale=(4, 40, 4), color=color.rgba(0.2, 0.9, 0.85, 0.4), enabled=False)
mission, time_left = 'pickup', 0
wanted, heat_cool, cop_timer, escape_time, bust_time, cops_spoke = 0, 0, 0, 0, 0, False


def new_job():
    global mission
    mission = 'pickup'
    pickup_beam.position, pickup_beam.enabled, drop_beam.enabled = random_road_spot(), True, False


new_job()


def raise_heat(stars):
    global wanted, heat_cool, escape_time
    if heat_cool > 0:
        return
    heat_cool, escape_time = 1.5, 0
    wanted = min(5, wanted + stars)


def clear_cops():
    global cops_spoke
    for c in [c for c in cars if c.kind == 'police']:
        cars.remove(c)
        destroy(c)
    cops_spoke = False


def busted():
    global wanted, cash, current_car, bust_time
    show_message('BUSTED!', '#ff4f7b')
    play('voice_busted', 1)
    fine = min(cash, 100)
    cash -= fine
    if current_car:
        get_out()
    wanted, bust_time = 0, 0
    clear_cops()
    player.position = START
    invoke(show_message, f'Bail paid: ${fine}', delay=2.6)


# ---------- HUD ----------------------------------------------------------
Entity(parent=camera.ui, model='quad', color=color.rgba(0, 0, 0, 0.45), scale=(2, 0.11), y=0.445, z=1)
Entity(parent=camera.ui, model='quad', color=color.rgba(0, 0, 0, 0.45), scale=(2, 0.09), y=-0.43, z=1)
cash_text = Text('', position=(-0.85, 0.48), scale=2.3, color=color.hex('#a6ff8f'))
name_text = Text('', position=(-0.85, 0.415), scale=1.1)
wanted_text = Text('', position=(-0.55, 0.47), scale=2, color=color.hex('#ffd23f'))
job_text = Text('', origin=(0, 0), y=0.45, scale=1.2)
hint_text = Text('', position=(-0.85, -0.405), scale=1.4)
radio_text = Text('', position=(0.3, -0.405), scale=1.3, color=color.hex('#ffd23f'))
message = Text('', origin=(0, 0), y=0.15, scale=2.5, color=color.hex('#ffd23f'))


def show_message(words, colour='#ffd23f'):
    message.text, message.color = words, color.hex(colour)
    invoke(setattr, message, 'text', '', delay=2.5)


# ---------- The shop menu --------------------------------------------------
ITEMS = [('Ice cream', 6, 'carry a cone for a minute'), ('Cola', 4, 'run a bit faster for 20 s'),
         ('Energy drink', 15, 'run much faster for 45 s'), ('Sunglasses', 40, 'look cool, keep them'),
         ('Baseball cap', 30, 'a cap in a random colour'), ('Disguise kit', 150, 'lose 2 wanted stars')]
shop_menu = Entity(parent=camera.ui, enabled=False)
Entity(parent=shop_menu, model='quad', scale=(1.0, 0.78), color=color.rgba(0.1, 0.06, 0.05, 0.92))
shop_title = Text('', parent=shop_menu, origin=(0, 0), y=0.33, scale=2.2, color=color.hex('#ffd23f'))
shop_cash = Text('', parent=shop_menu, origin=(0, 0), y=0.27, scale=1.1)
item_buttons = []
for k, (item, price, what) in enumerate(ITEMS):
    b = Button(parent=shop_menu, text=f'{k + 1}  {item}  ${price}', position=(-0.22 if k % 2 == 0 else 0.22, 0.17 - (k // 2) * 0.12),
               scale=(0.42, 0.09), color=color.hex('#1fb5a8'), on_click=Func(lambda k=k: buy(k)))
    b.text_entity.scale *= 0.9
    Text(what, parent=shop_menu, origin=(0, 0), position=(b.x, b.y - 0.06), scale=0.8, color=color.hex('#d7b9a6'))
    item_buttons.append(b)
Button(parent=shop_menu, text='Done (E)', y=-0.3, scale=(0.3, 0.08), color=color.hex('#ff6b5b'), on_click=lambda: close_shop())


def open_shop():
    shop_menu.enabled = True
    shop_title.text = inside['name']
    clerk.say(random.choice(['Hi! What can I get you?', 'Welcome in!', 'Hey there!']))
    refresh_shop()


def close_shop():
    shop_menu.enabled = False


def refresh_shop():
    shop_cash.text = f'You have ${cash}. Click, or press 1 to 6.'
    for k, b in enumerate(item_buttons):
        can = cash >= ITEMS[k][1] and not (k == 5 and wanted == 0) and not (k == 3 and player.gear.get('shades'))
        b.color = color.hex('#1fb5a8') if can else color.hex('#4a3a33')


def buy(k):
    global cash, wanted, boost_time, boost
    item, price, what = ITEMS[k]
    if cash < price:
        show_message('Not enough cash')
        return
    if (k == 5 and wanted == 0) or (k == 3 and player.gear.get('shades')):
        return
    cash -= price
    play('till')
    if k == 0:
        player.gear['ice_cream'] = True
        invoke(finish_ice_cream, delay=60)
    elif k in (1, 2):
        boost_time, boost = (20, 1.2) if k == 1 else (45, 1.45)
    elif k == 3:
        player.gear['shades'] = True
    elif k == 4:
        player.gear['cap'] = random.choice(['#ff6b5b', '#1fb5a8', '#ffd23f', '#3a86ff', '#2b2d42'])
    else:
        wanted = max(0, wanted - 2)
        if wanted == 0:
            clear_cops()
    player.wear()
    clerk.say(random.choice(['Thanks!', 'Enjoy!', 'Come again!']))
    show_message(f'Bought: {item}')
    refresh_shop()


def finish_ice_cream():
    player.gear.pop('ice_cream', None)
    player.wear()


# ---------- Choose your character (the first screen) ------------------------
choose_menu = Entity(parent=camera.ui)
Entity(parent=choose_menu, model='quad', scale=(3, 2), color=color.rgba(0.16, 0.09, 0.07, 0.94))
Text('NEON BY THE BAY', parent=choose_menu, origin=(0, 0), y=0.33, scale=3.5, color=color.hex('#ffd23f'))
Text('Who do you want to play?', parent=choose_menu, origin=(0, 0), y=0.22, scale=1.6)
for n, (gender, hero) in enumerate(HEROES.items()):
    x = -0.25 if n == 0 else 0.25
    Button(parent=choose_menu, text=f'{n + 1}  {hero["name"]}', position=(x, 0.05), scale=(0.42, 0.12),
           color=color.hex('#ff6b5b' if n == 0 else '#1fb5a8'), on_click=Func(lambda g=gender: start_game(g)))
    Text(hero['blurb'], parent=choose_menu, origin=(0, 0), position=(x, -0.05), scale=0.9)
Text('Click a name, or press 1 or 2', parent=choose_menu, origin=(0, 0), y=-0.2, scale=1.1, color=color.hex('#d7b9a6'))


def set_hero(gender):
    player.rebuild(gender, HEROES[gender]['look'])
    name_text.text = HEROES[gender]['name']


def start_game(gender):
    set_hero(gender)
    choose_menu.enabled = False
    player.say(f"Hi, I'm {HEROES[gender]['name'].split()[0]}!", me=True)


# ---------- Doors, cars, talking ----------------------------------------------
def nearest_car():
    for car in cars:
        if car.kind in ('parked', 'traffic') and distance_xz(car, player) < 4:
            return car
    return None


def nearest_door():
    for door in doors:
        if distance_xz(door['outside'], player) < 2.2:
            return door
    return None


def get_out():
    global current_car
    player.position = current_car.position - current_car.right * 2.5
    player.rotation_y = current_car.rotation_y
    current_car.speed, current_car.kind = 0, 'parked'
    current_car = None
    player.visible = True
    play('door')


def go_inside(door):
    global inside
    inside = door
    inside_sign.texture = SIGNS[door['name']]
    player.position, player.rotation_y = Vec3(SX, 0, SZ - 5), 0
    play('door')
    show_message(f'Hiding in {door["name"]}' if wanted else f'Welcome to {door["name"]}')


def go_outside():
    global inside
    door, inside = inside, None
    player.position = door['outside'] + door['normal'] * 0.6
    player.rotation_y = door['turn']
    play('door')


def talk():
    player.say(random.choice(['Excuse me!', 'Coming through!', 'Hi there!']), me=True)
    for p in (shoppers if inside else people):
        if p.visible and distance_xz(p, player) < 5:
            p.say(random.choice(REPLY_LINES))
            if inside:
                p.wait = 1.5
            elif p.state == 'walk':
                p.step_aside(player)


def someone_in_the_way(new_position):
    """Is a person standing where you're about to step? (Only if it brings you closer to them.)"""
    for p in (shoppers if inside else people):
        if p.visible and getattr(p, 'state', 'walk') != 'knocked':
            gap_new, gap_now = distance_xz(p, new_position), distance_xz(p, player)
            if gap_new < 0.6 and gap_new < gap_now:
                return p
    return None


def input(key):
    global current_car, station, sound_on, music_on
    if choose_menu.enabled:
        if key in ('1', '2'):
            start_game('female' if key == '1' else 'male')
        return
    if shop_menu.enabled:
        if key in [str(n + 1) for n in range(len(ITEMS))]:
            buy(int(key) - 1)
        if key == 'e':
            close_shop()
        return
    if key == 'e':
        if inside:
            if distance_xz(player, EXIT) < 2.6:
                go_outside()
            elif distance_xz(player, COUNTER) < 2.2:
                open_shop()
            else:
                show_message('Go to the counter, or the EXIT')
        elif current_car:
            get_out()
        elif nearest_door():
            go_inside(nearest_door())
        elif nearest_car():
            car = nearest_car()
            if car.kind == 'traffic':
                show_message('Carjacked!')
                play('scream', 0.4)
                raise_heat(1)
            car.kind, current_car = 'player', car
            player.visible = False
            play('door')
    if key == 't' and current_car is None:
        talk()
    if key == 'r':
        station = (station + 1) % len(STATIONS)
        music_on = True
        show_message(STATIONS[station][0])
    if key == 'n':
        music_on = not music_on
        show_message('Music on' if music_on else 'Music off')
    if key == 'h':
        play('horn')
    if key == 'g' and current_car is None:
        set_hero('male' if player.gender == 'female' else 'female')
        show_message(f'Playing as {name_text.text}')
    if key == 'm':
        sound_on = 0 if sound_on else 1
        show_message('Sound on' if sound_on else 'Muted')


# ---------- The game loop ---------------------------------------------------
def update():
    global cash, mission, time_left, wanted, heat_cool, cop_timer, escape_time, bust_time, cops_spoke, boost_time

    if choose_menu.enabled or shop_menu.enabled:      # the world waits while a menu is open
        camera.position = player.position - player.forward * 3.5 + Vec3(0, 2.4, 0)
        camera.rotation = Vec3(14, player.rotation_y, 0)
        return

    # 1. You
    if current_car:
        current_car.drive()
        me, back, height = current_car, 11, 5
        hint_text.text = f'{abs(current_car.speed) * 3.6:.0f} km/h'
    else:
        boost_time -= time.dt
        player.rotation_y += (held_keys['d'] - held_keys['a']) * 140 * time.dt
        run = 11 * (boost if boost_time > 0 else 1)
        speed = (held_keys['w'] * (run if held_keys['shift'] else 6)) - held_keys['s'] * 3
        step = player.forward * speed * time.dt
        blocked = hits_room(player.position + step, 0.4) if inside else hits_building(player.position + step, 0.4)
        person = someone_in_the_way(player.position + step)
        if person and speed:
            blocked = True                                            # you can't walk through people
            if person.bump_cool <= 0:
                person.bump_cool = 2.5
                person.say(random.choice(BUMP_LINES))
                if inside:
                    person.wait = 1.2                                 # a shopper stops
                elif person.state == 'walk':
                    person.step_aside(player)                         # a pedestrian steps aside
        if not blocked:
            player.position += step
        player.y = 0 if inside else (0.3 if is_on_sidewalk(player.position) else 0)
        player.walk_animation(speed)
        me, back, height = player, (3.5 if inside else 5.5), (2.4 if inside else 2.8)
        if inside:
            hint_text.text = ('E: go back outside' if distance_xz(player, EXIT) < 2.6 else
                              'E: buy something' if distance_xz(player, COUNTER) < 2.2 else inside['name'])
        else:
            door, car = nearest_door(), nearest_car()
            hint_text.text = (f'E: go into {door["name"]}' if door else
                              ('E: carjack (raises heat)' if car.kind == 'traffic' else 'E: get in') if car else 'T: say excuse me')

    # Camera behind you; never inside a wall, never outside the shop room
    wanted_spot = me.position - me.forward * back
    if inside:
        wanted_spot.x, wanted_spot.z = clamp(wanted_spot.x, SX - 9.4, SX + 9.4), clamp(wanted_spot.z, SZ - 6.5, SZ + 6.5)
    else:
        for k in range(1, 13):
            probe = me.position + (wanted_spot - me.position) * (k / 12)
            if hits_building(probe, 0.3):
                wanted_spot = me.position + (wanted_spot - me.position) * max(0.15, (k - 1) / 12)
                break
    camera.position = Vec3(wanted_spot.x, me.y + height, wanted_spot.z)
    camera.rotation = Vec3(14, me.rotation_y, 0)

    # 2. Everyone else thinks for themselves
    target = inside['outside'] if inside else me.position          # where the police think you are
    for car in cars:
        if car.kind == 'traffic':
            car.think()
        elif car.kind == 'police':
            car.chase(target)
    for p in people:
        p.bump_cool -= time.dt
        p.think()
    if inside:
        for s in shoppers:
            speed = 0
            s.wait -= time.dt
            s.bump_cool -= time.dt
            if s.wait <= 0:
                gap = s.path[s.stop] - s.position
                if gap.length() < 0.1:
                    s.stop = (s.stop + 1) % len(s.path)
                    s.wait = random.choice([0, 0, 1.5])
                else:
                    speed = 1.4
                    s.position += gap.normalized() * min(gap.length(), speed * time.dt)
                    s.rotation_y = math.degrees(math.atan2(gap.x, gap.z))
            s.walk_animation(speed)
        clerk.look_at_2d(player.position, 'y')

    # 3. Police: more stars = more cop cars; hide or get far away to lose them
    heat_cool -= time.dt
    cops = [c for c in cars if c.kind == 'police']
    nearest = min([distance_xz(c, target) for c in cops], default=999)
    if wanted:
        cop_timer -= time.dt
        if len(cops) < wanted and cop_timer <= 0:
            cop_timer = 3
            for tries in range(30):
                i, j = random.randint(0, BLOCKS), random.randint(0, BLOCKS)
                if 50 < distance_xz(Vec3(i * CELL, 0, j * CELL), target) < 120:
                    cop = Car(Vec3(0, 0, 0), color.white, kind='police')
                    cop.start_route(i, j)
                    cars.append(cop)
                    play('whoop', 0.5)
                    break
        if not cops_spoke and nearest < 35 and not inside:            # they've arrived
            cops_spoke = True
            play('whoop', 0.7)
            play('voice_stop', 1)
        hiding = inside is not None and nearest > 20
        escape_time = escape_time + time.dt * (1.5 if hiding else 1) if (nearest > 70 or hiding) else 0
        if escape_time > 6 + wanted * 2:
            wanted, escape_time = wanted - 1, 0
            show_message('You lost them!' if wanted == 0 else 'Losing them...')
            if wanted == 0:
                clear_cops()
        slow = current_car is None or abs(current_car.speed) < 3
        bust_time = bust_time + time.dt if (nearest < 5 and slow and not inside) else max(0, bust_time - time.dt)
        if bust_time > 1.5:
            busted()
    elif cops:
        clear_cops()
    wanted_text.text = 'WANTED ' + '*' * wanted if wanted else ''

    # 4. Sound: the engine revs, music plays all the time, the siren gets louder as cops get close
    engine_sound.volume = (0.25 if current_car else 0) * sound_on
    if current_car:
        engine_sound.pitch = 0.6 + abs(current_car.speed) / 40 * 1.6
    for n, track in enumerate(radio):
        track.volume = ((0.5 if current_car else 0.2) if music_on and n == station else 0) * sound_on
    radio_text.text = f'Music: {STATIONS[station][0]} (R)' if music_on else 'Music off (N)'
    siren_sound.volume = clamp(1 - nearest / 120, 0, 1) * 0.3 * sound_on if wanted else 0

    # 5. Cash and the delivery job
    for p in pickups:
        p.rotation_y += 120 * time.dt
        if distance_xz(p, me) < 2.5 and not inside:
            cash += 50
            play('coin')
            p.position = random_road_spot() + Vec3(0, 1.2, 0)
    cash_text.text = f'${cash}'
    if mission == 'pickup':
        job_text.text = f'Pick up the package: {distance_xz(target, pickup_beam):.0f} m'
        if distance_xz(me, pickup_beam) < 5:
            mission = 'deliver'
            drop_beam.position, pickup_beam.enabled, drop_beam.enabled = random_road_spot(), False, True
            time_left = distance_xz(pickup_beam, drop_beam) / 10 + 15
            show_message('Package loaded!')
            play('coin')
    else:
        time_left -= time.dt
        job_text.text = f'Deliver it: {distance_xz(target, drop_beam):.0f} m, {time_left:.0f} s left'
        if distance_xz(me, drop_beam) < 5:
            reward = 200 + int(time_left * 10)
            cash += reward
            show_message(f'Delivered! +${reward}')
            play('delivered')
            new_job()
        elif time_left <= 0:
            show_message('Too slow!')
            new_job()


def is_on_sidewalk(pos):
    u, w = (pos.x + ROAD / 2) % CELL, (pos.z + ROAD / 2) % CELL
    return 0 < pos.x < SIZE and 0 < pos.z < SIZE and u > ROAD and w > ROAD


set_hero('female')

# ---------- Try these challenges ---------------------------------------
#  1. Add a 7th item to ITEMS: a skateboard that makes you go 8 m/s without running.
#  2. Give every shop its own interior colour: store a colour in each door dict
#     and paint the walls in go_inside().
#  3. Make the clerk say something different in each shop (a dict of lines per name).
#  4. Add a 3rd character to HEROES with your own name and look.
#  5. Police on foot: when a cop car stops near you, a Person jumps out and chases you.

app.run()
