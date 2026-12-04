# =====================================================================
#  NEON BY THE BAY - LESSON 7: making it look real
# =====================================================================
#  Lesson 6 (guns, police on foot, Maya, Leo and Sam) with new graphics:
#    - a SHADER (city_shader.py): a tiny program on the graphics card that
#      lights every pixel - sunlight, soft shadows, blue light from the sky,
#      haze in the distance, shiny car paint that reflects the sky
#    - a SUN with shadows: DirectionalLight(shadows=True)
#    - textures drawn with code (city_graphics.py): asphalt, paving stones,
#      grass, sand, the sea, brick, painted walls with real windows, glass
#      towers, shop windows full of goods, striped awnings, a cloudy sky
#    - shapes built from numbers (shapes.py): curved palm trunks, palm
#      leaves with see-through gaps, leafy trees, rounded cars, smooth people
#    - many shapes glued into ONE mesh, so hundreds of trees draw fast
#    - a beach with palms and the sea on the east side of town
#    - crashes with physics: ram a car at over 45 km/h and it FLIES (speed,
#      gravity, bounces, spinning), then lands as a wreck; small bumps push
#      cars apart instead of jamming them together
#    - MISSIONS and LEVELS: a list of levels, each a list of missions
#      (deliver, buy, race, send cars flying, escape the police). Finish a
#      level and the next one gives you new, harder missions
#
#  Run it:   .venv\Scripts\python lesson7_graphics.py
#  Controls: W/S/A/D move | hold Shift to run | E car in/out, doors, buy at the counter
#            F or left mouse (hold) shoot | R reload | C switch gun
#            T say "excuse me" | Q radio station | N music on/off | H horn
#            G switch character | M mute everything
# =====================================================================

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

import city_graphics as gfx
import sound_maker
from people import Person, gun_model

sound_maker.make_all()        # makes the .wav files the first time (takes a few seconds)

from ursina import *

app = Ursina(title='Neon by the Bay - Lesson 7')
camera.fov = 80
SOUNDS = Path(__file__).resolve().parent / 'sounds'

# ---------- Textures drawn with code (PIL) -------------------------------
# A texture is just a picture. city_graphics.py draws them all with PIL;
# Ursina wraps them round our shapes. Sign pictures are drawn here.


def font(size):
    return ImageFont.load_default(size=size)


def sign_texture(words, background, ink):
    img = Image.new('RGB', (256, 64), background)
    ImageDraw.Draw(img).text((128, 33), words, fill=ink, font=font(34), anchor='mm')
    return Texture(img)


SHOP_NAMES = ['Bay Mart', 'Sunset Cafe', 'Palm Pharmacy', 'Neon Arcade', 'Tide Records', 'Surf Shack', 'Taco Wave']
SIGNS = {name: sign_texture(name, (29, 31, 43), random.choice(['#ff4f7b', '#2fe6d3', '#ffd23f'])) for name in SHOP_NAMES}

# ---------- City ------------------------------------------------------------
BLOCKS, BLOCK, ROAD = 5, 30, 12
CELL = BLOCK + ROAD
SIZE = BLOCKS * CELL
LOOP = BLOCK - 2.4                 # people walk a square loop around each block, this long per side
PASTELS = ['#ffb4a2', '#a8e6cf', '#fff1b5', '#b5d8ff', '#ffd1e8', '#f7f4ee', '#c9f2ef', '#ffc68a']

BEACH = SIZE + ROAD / 2 + 4        # the sand starts here (east of town); the sea starts 30 m further on

# Sunlight with shadows near the camera, a sky with clouds, and every
# new Entity is lit by city_shader from now on.
gfx.setup()
T = gfx.load_textures()
forest = gfx.Forest()              # plant trees anywhere, then forest.build() glues them together

Entity(model='cube', y=-0.5, scale=(1000, 1, 1000), texture=T['grass'], texture_scale=(220, 220))
Entity(model='cube', position=(SIZE / 2, 0.01, SIZE / 2), scale=(SIZE + ROAD, 0.02, SIZE + ROAD),
       texture=T['asphalt'], texture_scale=((SIZE + ROAD) / 9, (SIZE + ROAD) / 9))
# the beach: a promenade, sand, then the sea (shiny, so it reflects the sky)
Entity(model='cube', position=(BEACH - 2, 0.1, SIZE / 2), scale=(4, 0.2, 400), texture=T['pavers'], texture_scale=(1, 100))
Entity(model='cube', position=(BEACH + 15, 0.02, SIZE / 2), scale=(30, 0.04, 400), texture=T['sand'], texture_scale=(8, 100))
sea = Entity(model='cube', position=(BEACH + 330, 0.03, SIZE / 2), scale=(600, 0.04, 1000), texture=T['water'],
             texture_scale=(60, 100))
sea.set_shader_input('gloss', 0.45)
Entity(model='cube', position=(BEACH + 30.5, 0.035, SIZE / 2), scale=(1.2, 0.04, 400), color=color.hex('#eef6f4'))   # foam where waves break
for z in range(-20, SIZE + 30, 9):
    forest.palm(BEACH - 0.5 + random.uniform(-0.5, 0.5), 0.2, z + random.uniform(-2, 2))         # palms along the promenade
    if random.random() < 0.35:
        forest.palm(BEACH + random.uniform(6, 22), 0.04, z + random.uniform(-3, 3))           # and a few on the sand
for k in range(0, SIZE + 1, 11):                                                              # palms round the other edges
    for x, z in ((-ROAD / 2 - 3, k), (k, -ROAD / 2 - 3), (k, SIZE + ROAD / 2 + 3)):
        forest.palm(x + random.uniform(-1, 1), 0, z + random.uniform(-1, 1))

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
        Entity(model='cube', position=(x, 0.15, z), scale=(BLOCK, 0.3, BLOCK), texture=T['pavers'], texture_scale=(BLOCK / 4, BLOCK / 4))
        w, d, h = random.uniform(18, BLOCK - 7), random.uniform(18, BLOCK - 7), random.uniform(10, 45)
        # the building, wrapped in a wall texture: one picture = 2 windows wide, 2 floors high (8 m x 8 m)
        kind = random.choice(['glass', 'glass', 'stucco']) if h > 32 else random.choice(['stucco', 'stucco', 'stucco', 'brick'])
        wall = random.choice(T['stucco']) if kind == 'stucco' else T[kind]
        tint = color.hex(random.choice(PASTELS)) if kind == 'stucco' else color.hex(random.choice(['#ffffff', '#e8eef5', '#f4e6dc']))
        buildings.append(Entity(model='cube', position=(x, h / 2, z), scale=(w, h, d), texture=wall,
                                texture_scale=(round(w / 8 * 2) / 2, round(h / 8 * 2) / 2), color=tint))
        if kind == 'glass':
            buildings[-1].set_shader_input('gloss', 0.6)
        # ground floor shops, a ledge, a cornice round the roof, a roof, air conditioners
        Entity(model='cube', position=(x, 2.2, z), scale=(w + 0.12, 3.8, d + 0.12), texture=random.choice(T['shopfront']),
               texture_scale=(round(w / 8), 1))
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
        Entity(model='cube', position=(fx + nx * 0.8, 3.2, fz + nz * 0.8), rotation=(17, turn, 0), scale=(3.6, 0.06, 1.5),
               texture=random.choice(T['awnings']))                                                # striped awning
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

details.combine(include_normals=True)   # hundreds of shapes -> one mesh: much faster to draw (normals = so light works)
# crossings, road lines, traffic lights, benches, bins, hydrants and trees along every sidewalk
gfx.street_details(BLOCKS, CELL, ROAD, BLOCK, doors, forest)
forest.build()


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


room_part(0, -0.04, 0, 20, 0.1, 14, '#ece6da')                                   # floor (a little above the grass)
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
        self.kind = kind              # 'parked', 'traffic', 'police', 'player' or 'wreck'
        self.speed, self.wait, self.ignore_traffic = 0, 0, 0
        self.hp = 100                 # bullets damage cars too
        self.dropped_officers, self.stop_time = False, 0
        self.flying = False           # True while it tumbles through the air after a big crash
        self.vel, self.spin = Vec3(0, 0, 0), Vec3(0, 0, 0)    # metres per second, and degrees per second
        self.crash_cool = 0           # so one crash makes ONE bang, not one every frame
        self.gone_time = 0            # wrecks are towed away after a while
        # a rounded body, glass, wheels and lights, built in city_graphics.py
        self.paint = gfx.car_model(self, paint, police=(kind == 'police'))
        if kind == 'police':
            Entity(parent=self, model='cube', position=(0, 1.6, -0.3), scale=(1.3, 0.1, 0.4), color=color.hex('#1a1c1f'))
            self.lights = [Entity(parent=self, model='cube', position=(x, 1.71, -0.3), scale=(0.55, 0.14, 0.32), color=c, unlit=True)
                           for x, c in ((-0.33, color.red), (0.33, color.azure))]

    def wreck(self):
        """Shot to pieces: it turns black and never moves again."""
        global current_car
        self.kind, self.speed, self.gone_time = 'wreck', 0, 25
        for part in self.children:
            part.color = color.hex('#2a2522')
        play('crash', 1)
        camera.shake(duration=0.3, magnitude=0.4)
        if current_car is self:
            get_out()
            self.kind = 'wreck'
            show_message('WRECKED', '#ff4f7b')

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
        self.crash_cool -= time.dt
        new_position = self.position + self.forward * self.speed * time.dt
        for other in cars:
            if other is self or other.flying:
                continue
            gap = distance_xz(other.position, new_position)
            if gap > 3.2:
                continue
            push = other.position - self.position
            push.y = 0
            push = push.normalized() if push.length() > 0.01 else self.right
            hit = abs(self.speed)
            if hit > 12:
                # A BIG crash: the other car flies off. You lose about half your speed.
                other.launch(push + self.forward * (1 if self.speed > 0 else -1), hit)
                self.speed *= 0.55
                self.bang(hit)
                raise_heat(2 if other.kind == 'police' else 0)
            else:
                # A bump: nudge the other car out of the way, so the two never get stuck together
                nudge = other.position + push * (3.2 - gap)
                if not hits_building(nudge, 1.4):
                    other.position = nudge
                other.speed *= 0.5
                self.speed *= 0.6
                if hit > 4:
                    self.bang(hit)
        if hits_building(new_position, 1.6):
            self.bang(abs(self.speed))
            self.speed *= -0.3
        else:
            self.position = new_position

    def bang(self, hit):
        """Crash sound and a camera shake - at most once every 0.6 s."""
        if self.crash_cool <= 0 and hit > 4:
            self.crash_cool = 0.6
            play('crash', min(1, hit / 30))
            camera.shake(duration=0.2, magnitude=min(0.8, hit / 40))

    def launch(self, push, power):
        """Hit hard: fly off in the direction you were pushed, spinning, then land as a wreck."""
        global cars_flown
        self.flying, self.speed = True, 0
        self.vel = push.normalized() * power * 0.8 + Vec3(0, 5 + power * 0.3, 0)
        self.spin = Vec3(random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)) * power * 22
        if self.kind != 'wreck':
            cars_flown += 1
            mission_event('fly', police=(self.kind == 'police'))

    def fly(self):
        """Physics for a flying car: gravity pulls it down, it bounces, then it stops."""
        self.vel.y -= 22 * time.dt                                    # gravity
        step = self.position + self.vel * time.dt
        if hits_building(step, 1.2):                                  # hit a wall: bounce back off it
            self.vel.x, self.vel.z = -self.vel.x * 0.4, -self.vel.z * 0.4
            step = self.position + self.vel * time.dt
        self.position = step
        self.rotation += self.spin * time.dt
        if self.y <= 0 and self.vel.y < 0:                            # touched the ground
            self.y = 0
            if self.vel.y < -4:                                       # still fast: bounce
                self.vel = Vec3(self.vel.x * 0.6, -self.vel.y * 0.35, self.vel.z * 0.6)
                self.spin *= 0.5
                play('crash', 0.35)
            else:                                                     # settle down, maybe on its roof
                self.flying = False
                upside_down = math.cos(math.radians(self.rotation_x)) * math.cos(math.radians(self.rotation_z)) < 0
                self.rotation = Vec3(0, self.rotation_y, 180 if upside_down else 0)
                self.y = 1.62 if upside_down else 0
                if self.kind != 'wreck':
                    self.wreck()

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
        """Police AI: drive straight at you when close and nothing is in the way, else use the roads.
        The first time it gets close, it stops and two officers jump out."""
        top = 18 + wanted * 3
        for n, light in enumerate(self.lights):                    # flashing lights
            light.enabled = int(time.time() * 6 + n) % 2 == 0
        gap = distance_xz(self, target)
        if self.stop_time > 0:                                     # parked while the officers get out
            self.stop_time -= time.dt
            self.speed = 0
            return
        if not self.dropped_officers and gap < 22 and not inside and len(officers) < min(6, wanted * 2):
            self.dropped_officers, self.stop_time, self.speed = True, 3, 0
            for side in (1, -1):
                officer = Officer(self.position + self.right * 1.8 * side)
                if side == 1:
                    officer.say(random.choice(['Freeze!', 'Hands up!', 'Police! Drop it!']))
            play('voice_freeze', 1)
            return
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
        self.hp = 60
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

    def run_from(self, danger, seconds=2):
        """Start running along the path, in the direction away from `danger`."""
        self.state, self.timer = 'flee', seconds
        ahead, _ = self.spot_on_path(self.t + self.way)
        if distance_xz(ahead, danger) < distance_xz(self, danger):
            self.way *= -1

    def knock_down(self, seconds):
        self.state, self.timer, self.rotation_z, self.y, self.hp = 'knocked', seconds, 90, 0.45, 60

    def think(self):
        if self.state == 'knocked':
            self.timer -= time.dt
            if self.timer <= 0:
                self.rotation_z = 0
                self.back_to_loop()
            return
        # Gunshots close by: everyone runs
        if (self.state not in ('flee', 'inside') and time.time() - last_shot['time'] < 0.2
                and distance_xz(self, last_shot['where']) < 22):
            self.run_from(last_shot['where'], random.uniform(3, 5))
            if random.random() < 0.25:
                self.say(random.choice(['Aaah!', 'Help!', 'Run!', 'Call the cops!']))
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
                    self.run_from(car)
                    if random.random() < 0.3:
                        self.say(random.choice(['Aaah!', 'Watch out!', 'Slow down!']))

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


# ---------- Guns ----------------------------------------------------------
# Every gun is a dictionary of numbers. Try changing them!
#   damage: health taken per bullet     rate: seconds between shots
#   mag: bullets before reloading        reload: seconds to reload
#   range: metres                        spread: how wobbly (radians)
#   pellets: bullets per shot (a shotgun fires 6 at once)
#   ammo: spare bullets you get when you pick one up
GUNS = {
    'pistol':  dict(name='Pistol',  damage=34, rate=0.28,  mag=12, reload=1.2, range=45, spread=0.03, pellets=1, ammo=36),
    'smg':     dict(name='SMG',     damage=18, rate=0.085, mag=30, reload=1.8, range=38, spread=0.07, pellets=1, ammo=90),
    'shotgun': dict(name='Shotgun', damage=22, rate=0.8,   mag=6,  reload=2.2, range=22, spread=0.12, pellets=6, ammo=18),
}
last_shot = {'time': -9, 'where': Vec3(0, 0, 0)}      # people nearby hear it and run


def angle_between(a, b):
    """How many degrees apart two directions are (0 to 180)."""
    return abs((a - b + 180) % 360 - 180)


def direction_to(a, b):
    """The rotation_y that faces from a towards b."""
    return math.degrees(math.atan2(b.x - a.x, b.z - a.z))


def clear_line(a, b):
    """True if no building is between a and b (we check a point every metre)."""
    steps = int(distance_xz(a, b))
    for k in range(1, steps):
        if hits_building(lerp(a, b, k / steps), 0):
            return False
    return True


def flash(position, size=0.22):
    """A muzzle flash: a yellow ball for a split second."""
    destroy(Entity(model='sphere', position=position, scale=size, color=color.hex('#ffd27a'), unlit=True), delay=0.06)


def tracer(start, end):
    """A bullet trail: a very thin long box from start to end, gone after 0.08 s."""
    line = Entity(model='cube', position=(start + end) / 2, scale=(0.03, 0.03, distance(start, end)),
                  color=color.hex('#fff2b0'), unlit=True)
    line.look_at(end)
    destroy(line, delay=0.08)


class Officer(Person):
    """A police officer on foot. 1 star: runs at you to arrest you.
    2+ stars: stops 16 m away and shoots. Can be shot or run over."""

    def __init__(self, position):
        super().__init__(gender=random.choice(['male', 'male', 'female']), position=position,
                         look=dict(shirt='#1d2c4d', trousers='#161a2b', uniform=True, skirt=False, long_hair=False, beard=False))
        self.hp, self.state, self.timer, self.fire_cool = 100, 'chase', 0, random.uniform(0.6, 1.4)
        self.hold('pistol')
        officers.append(self)

    def knock_down(self):
        self.state, self.timer, self.rotation_z, self.y, self.aiming = 'down', 10, 90, 0.45, False
        drop_gun('pistol', self.position + Vec3(0.8, 0, 0))      # you can pick up their pistol

    def think(self, target):
        if self.state == 'down':
            self.timer -= time.dt
            if self.timer <= 0:
                officers.remove(self)
                destroy(self)
            return
        gap = distance_xz(self, target)
        if gap > 90:                                              # left far behind: gone
            officers.remove(self)
            destroy(self)
            return
        if current_car and abs(current_car.speed) > 5 and distance_xz(current_car, self) < 2:
            self.knock_down()                                     # run over
            raise_heat(2)
            return
        self.rotation_y = turn_towards(self.rotation_y, direction_to(self, target), min(1, 8 * time.dt))
        can_see = inside is None and gap < 26 and clear_line(self.position, target)
        self.aiming = wanted >= 2 and can_see
        self.fire_cool -= time.dt
        speed = 0
        if self.aiming and gap < 16:                              # stand still and shoot
            if self.fire_cool <= 0:
                self.fire_cool = random.uniform(0.8, 1.2)
                muzzle = self.position + self.forward * 0.75 + self.right * 0.25 + Vec3(0, 1.4, 0)
                play('shot_pistol', clamp(1 - gap / 50, 0.25, 0.8) * 0.6)
                flash(muzzle, 0.18)
                hit = random.random() < (0.55 if current_car else 0.35) * (1.4 if gap < 7 else 1)
                miss = Vec3(0, 0, 0) if hit else Vec3(random.uniform(-2, 2), 0, random.uniform(-2, 2))
                tracer(muzzle, target + miss + Vec3(0, 1.1, 0))
                if hit:
                    hurt_player(8)
                if random.random() < 0.15:
                    self.say(random.choice(['Drop the weapon!', 'Get down!', 'Stop resisting!']))
        elif inside is None and gap > 1.4:                        # run after you, around walls
            speed = 6.5 if wanted >= 2 else 6
            for turn in (0, 40, -40, 80, -80):
                self.rotation_y += turn
                step = self.position + self.forward * speed * time.dt
                self.rotation_y -= turn
                if not hits_building(step, 0.35):
                    self.position = step
                    break
        self.y = 0.3 if is_on_sidewalk(self.position) else 0
        self.walk_animation(speed)


officers = []

# Guns lying around town, and first-aid kits. They spin so you notice them.
gun_pickups, health_kits = [], []


def make_gun_pickup(kind, where, temporary=False):
    p = Entity(position=where + Vec3(0, 1, 0))
    gun_model(kind, parent=p, rotation_z=90, scale=2.6)          # lying on its side, 2.6 x bigger
    Entity(parent=p, model=Cylinder(16), y=-0.75, scale=(1.6, 0.04, 1.6), color=color.hex('#ffd23f'), unlit=True)   # glowing ring
    p.kind, p.temporary, p.life, p.respawn = kind, temporary, 25, 0
    gun_pickups.append(p)
    return p


def drop_gun(kind, where):
    make_gun_pickup(kind, where, temporary=True)


for n in range(9):
    make_gun_pickup(['pistol', 'smg', 'shotgun'][n % 3], random_road_spot())
for n in range(5):
    kit = Entity(position=random_road_spot() + Vec3(0, 1, 0))
    Entity(parent=kit, model='cube', scale=(0.7, 0.5, 0.5), color=color.white)
    Entity(parent=kit, model='cube', scale=(0.42, 0.12, 0.52), color=color.hex('#ff2a3a'), unlit=True)
    Entity(parent=kit, model='cube', scale=(0.12, 0.42, 0.52), color=color.hex('#ff2a3a'), unlit=True)
    kit.respawn = 0
    health_kits.append(kit)

# ---------- You: Maya or Leo ----------------------------------------------
HEROES = {
    'maya': dict(name='Maya Reyes', gender='female', blurb='Courier. Knows every shortcut.',
                 look=dict(shirt='#ff6b5b', skin='#c68642', hair='#1b1b1b', trousers='#33415c', skirt=False, long_hair=True)),
    'leo': dict(name='Leo Brooks', gender='male', blurb='Ex-surfer. Drives too fast.',
                look=dict(shirt='#1fb5a8', skin='#e0ac69', hair='#3b2416', trousers='#2b2d42', beard=False)),
    'sam': dict(name='Sam Cruz', gender='male', blurb='Off-duty cop. Pistol + armour.',
                look=dict(shirt='#1d2c4d', skin='#8d5524', hair='#1b1b1b', trousers='#161a2b', beard=False, uniform=True)),
}
START = Vec3(SIZE + 4, 0, SIZE / 2)
player = Person(gender='female', look=HEROES['maya']['look'], position=START)
hero = 'maya'
current_car = None
inside = None                      # the door you went through, while you're in a shop
boost_time, boost = 0, 1           # drinks make you run faster for a while
health, armour = 100, 0            # armour soaks up 70% of each hit until it runs out
my_guns = {}                       # e.g. {'pistol': {'mag': 12, 'spare': 36}}
gun = None                         # the gun in your hand (None = empty hands)
fire_cool, reload_time, aim_time, hurt_flash = 0, 0, 0, 0
aim_target = None                  # who auto-aim has picked (shown with a red ring)

# ---------- Money, jobs, wanted level -----------------------------------------
cash = 100
pickups = [Entity(model='cube', position=random_road_spot() + Vec3(0, 1.2, 0), scale=(1.3, 0.7, 0.3),
                  color=color.hex('#5bd96a')) for n in range(10)]
pickup_beam = Entity(model=Cylinder(16), scale=(4, 40, 4), color=color.rgba(1, 0.82, 0.25, 0.4), unlit=True)
drop_beam = Entity(model=Cylinder(16), scale=(4, 40, 4), color=color.rgba(0.2, 0.9, 0.85, 0.4), enabled=False, unlit=True)
wanted, heat_cool, cop_timer, escape_time, bust_time, cops_spoke = 0, 0, 0, 0, 0, False
cars_flown = 0

# ---------- Missions and levels ------------------------------------------------
# A list of levels; each level is a list of missions (dictionaries). Finish every
# mission in a level to reach the next one. Add your own missions here!
#   deliver - pick up packages and drop them off before the time runs out
#   buy     - buy a certain thing in a shop
#   fly     - crash into cars hard (over 45 km/h) so they fly off
#   race    - drive through checkpoints before the time runs out
#   escape  - get some wanted stars, then lose the police
LEVELS = [
    ('New in town', [
        dict(kind='deliver', count=1, text='Deliver a package'),
        dict(kind='buy', item='Cola', text='Buy a cola in any shop'),
        dict(kind='fly', count=1, text='Ram a car so hard it flies'),
    ]),
    ('Making a name', [
        dict(kind='deliver', count=2, hurry=0.8, text='Deliver 2 packages'),
        dict(kind='race', count=4, time=70, text='Race through 4 checkpoints'),
        dict(kind='fly', count=3, text='Send 3 cars flying'),
        dict(kind='escape', stars=2, text='Get 2 stars, then lose the police'),
    ]),
    ('Bay legend', [
        dict(kind='race', count=6, time=85, text='Race through 6 checkpoints'),
        dict(kind='deliver', count=3, hurry=0.65, text='Deliver 3 packages, fast'),
        dict(kind='fly', count=2, police=True, text='Send 2 police cars flying'),
        dict(kind='escape', stars=4, text='Get 4 stars, then lose the police'),
    ]),
]
level, mission_no = 0, 0          # which level (0 = level 1) and which mission in it
job = {}                          # the mission being played now, plus its progress
time_left = 0


def far_road_spot(near, low=40, high=130):
    """A random spot on a road, not too close and not too far from `near`."""
    for tries in range(40):
        spot = random_road_spot()
        if low < distance_xz(spot, near) < high:
            return spot
    return random_road_spot()


def start_mission():
    """Set up the current mission: beams, timers, progress back to 0."""
    global job, time_left
    if level >= len(LEVELS):                                        # every level done: deliveries forever
        job = dict(kind='deliver', count=10 ** 9, text='Free roam: deliver packages for cash')
    else:
        job = dict(LEVELS[level][1][mission_no])                    # a copy, so we can add progress to it
    job.update(done=0, stage='start', fly_start=0)
    pickup_beam.enabled = drop_beam.enabled = False
    time_left = 0
    if job['kind'] == 'deliver':
        next_package()
    elif job['kind'] == 'race':
        job['stage'] = 'get a car'
    elif job['kind'] == 'escape':
        job['stage'] = 'heat'
    show_message(job['text'], '#7dffb0')


def next_package():
    job['stage'] = 'pickup'
    pickup_beam.position, pickup_beam.enabled, drop_beam.enabled = far_road_spot(player.position, 20, 110), True, False


def next_checkpoint():
    global time_left
    pickup_beam.position, pickup_beam.enabled = far_road_spot(pickup_beam.position if job['done'] else player.position, 35, 110), True


def mission_event(what, **info):
    """Other parts of the game report things here: 'buy' (with item=...), 'fly' (with police=...)."""
    if what == 'buy' and job.get('kind') == 'buy' and info['item'] == job['item']:
        mission_done()
    if what == 'fly' and job.get('kind') == 'fly' and (info['police'] or not job.get('police')):
        job['done'] += 1
        if job['done'] >= job['count']:
            mission_done()


def mission_done():
    """A mission is finished: pay, then the next mission - or the next level!"""
    global cash, level, mission_no
    reward = 150 * (level + 1)
    cash += reward
    play('delivered')
    if level >= len(LEVELS):
        show_message(f'Delivered! +${reward}')
        next_package()
        return
    mission_no += 1
    if mission_no >= len(LEVELS[level][1]):                         # that was the last one: level up!
        level, mission_no = level + 1, 0
        bonus = 500 * level
        cash += bonus
        play('voice_level', 1)
        if level < len(LEVELS):
            show_message(f'LEVEL {level + 1}: {LEVELS[level][0]}!  Bonus ${bonus}', '#ffd23f')
        else:
            show_message(f'You beat the game! Bonus ${bonus}', '#ffd23f')
        invoke(start_mission, delay=3)
        job['kind'] = 'wait'
    else:
        show_message(f'Mission complete! +${reward}', '#7dffb0')
        invoke(start_mission, delay=2.5)
        job['kind'] = 'wait'


def mission_failed(words):
    show_message(words + ' Try again!', '#ff4f7b')
    invoke(start_mission, delay=2.5)
    job['kind'] = 'wait'


def update_mission(me):
    """Called every frame: check the current mission and write it at the top of the screen."""
    global time_left
    kind = job['kind']
    if kind == 'wait':
        return
    head = f'Level {level + 1} - mission {mission_no + 1}/{len(LEVELS[level][1])}:  ' if level < len(LEVELS) else ''
    count = f' ({job["done"]}/{job["count"]})' if job.get('count', 1) > 1 and job['count'] < 10 ** 9 else ''
    if kind == 'deliver':
        if job['stage'] == 'pickup':
            status = f'Pick up the package: {distance_xz(me, pickup_beam):.0f} m'
            if distance_xz(me, pickup_beam) < 5:
                job['stage'] = 'drop'
                drop_beam.position, pickup_beam.enabled, drop_beam.enabled = far_road_spot(pickup_beam.position, 50, 150), False, True
                time_left = distance_xz(pickup_beam, drop_beam) / 10 * job.get('hurry', 1) + 15
                show_message('Package loaded!')
                play('coin')
        else:
            time_left -= time.dt
            status = f'Deliver it: {distance_xz(me, drop_beam):.0f} m, {time_left:.0f} s left'
            if distance_xz(me, drop_beam) < 5:
                job['done'] += 1
                drop_beam.enabled = False
                if job['done'] >= job['count']:
                    mission_done()
                else:
                    show_message('Delivered! Next one...')
                    play('coin')
                    next_package()
            elif time_left <= 0:
                drop_beam.enabled = False
                mission_failed('Too slow!')
    elif kind == 'buy':
        status = f'Buy a {job["item"].lower()} in a shop (walk in a door, press E at the counter)'
    elif kind == 'fly':
        status = f'Ram {"police " if job.get("police") else ""}cars at over 45 km/h{count}'
        count = ''
    elif kind == 'race':
        if job['stage'] == 'get a car':
            status = 'Get in a car to start the race (E next to a car)'
            if current_car:
                job['stage'], time_left = 'go', job['time']
                next_checkpoint()
                show_message('GO!', '#7dffb0')
                play('whoop', 0.6)
        else:
            time_left -= time.dt
            status = f'Checkpoint {job["done"] + 1}/{job["count"]}: {distance_xz(me, pickup_beam):.0f} m, {time_left:.0f} s left'
            count = ''
            if distance_xz(me, pickup_beam) < 6:
                job['done'] += 1
                play('coin')
                if job['done'] >= job['count']:
                    pickup_beam.enabled = False
                    mission_done()
                else:
                    next_checkpoint()
            elif time_left <= 0:
                pickup_beam.enabled = False
                mission_failed('Out of time!')
    else:  # escape
        if job['stage'] == 'heat':
            status = f'Cause trouble until you have {job["stars"]} stars (shoot, ram police...)'
            if wanted >= job['stars']:
                job['stage'] = 'lose'
                show_message('Now lose them!', '#ffd23f')
        else:
            status = 'Lose the police: get far away or hide in a shop'
            if wanted == 0:
                mission_done()
    job_text.text = head + status + count


def raise_heat(stars, at_least=0):
    """More wanted stars (at most once every 1.5 s), and never fewer than at_least."""
    global wanted, heat_cool, escape_time
    if heat_cool <= 0:
        heat_cool, escape_time = 1.5, 0
        wanted = min(5, wanted + stars)
    if wanted < at_least:
        wanted, escape_time = at_least, 0


def clear_cops():
    global cops_spoke
    for c in [c for c in cars if c.kind == 'police']:
        cars.remove(c)
        destroy(c)
    for o in officers[:]:
        officers.remove(o)
        destroy(o)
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
    lose_guns()
    player.position = START
    invoke(show_message, f'Bail paid: ${fine}. They kept your guns.', delay=2.6)


def wasted():
    global wanted, cash, bust_time, health, armour, escape_time
    show_message('WASTED', '#ff4f7b')
    play('voice_wasted', 1)
    bill = min(cash, 200)
    cash -= bill
    if current_car:
        get_out()
    wanted, bust_time, escape_time = 0, 0, 0
    clear_cops()
    lose_guns()
    health, armour = 100, (50 if hero == 'sam' else 0)
    player.position = START
    invoke(show_message, f'Hospital bill: ${bill}', delay=2.6)


def hurt_player(amount):
    """A bullet hits you (or your car). Armour takes 70% of it while it lasts."""
    global health, armour, hurt_flash
    if current_car:
        current_car.hp -= amount * 0.8
        if current_car.hp <= 0:
            current_car.wreck()
        return
    soaked = min(armour, amount * 0.7)
    armour -= soaked
    health -= amount - soaked
    hurt_flash = 0.9
    play('hurt', 0.5)
    if health <= 0:
        wasted()


# ---------- Your guns: pick up, switch, reload, shoot -------------------------
def give_gun(kind, quiet=False):
    global gun, reload_time
    new = kind not in my_guns
    if new:
        my_guns[kind] = {'mag': GUNS[kind]['mag'], 'spare': GUNS[kind]['ammo']}
    else:
        my_guns[kind]['spare'] += GUNS[kind]['ammo']
    gun, reload_time = kind, 0
    player.hold(gun)
    if not quiet:
        play('pickup')
        show_message(f'Picked up a {GUNS[kind]["name"]}!' if new else f'+{GUNS[kind]["ammo"]} {GUNS[kind]["name"]} ammo')


def lose_guns():
    global gun
    my_guns.clear()
    gun = None
    player.hold(None)
    if hero == 'sam':
        give_gun('pistol', quiet=True)      # Sam always has his service pistol


def switch_gun():
    global gun, reload_time
    choices = [None] + list(my_guns)        # empty hands, then each gun you have
    if len(choices) == 1:
        show_message('No guns yet: walk over a spinning gun')
        return
    gun = choices[(choices.index(gun) + 1) % len(choices)]
    reload_time = 0
    player.hold(gun)
    play('click')
    show_message(GUNS[gun]['name'] if gun else 'Gun put away')


def reload():
    global reload_time
    if not gun or reload_time > 0 or my_guns[gun]['mag'] >= GUNS[gun]['mag']:
        return
    if my_guns[gun]['spare'] == 0:
        show_message('No spare ammo. Buy some at a shop')
        return
    reload_time = GUNS[gun]['reload']
    play('reload')


def everything_shootable():
    """(thing, kind) for every person, officer and car a bullet could hit."""
    things = [(p, 'person') for p in people if p.visible and p.state != 'knocked']
    things += [(o, 'officer') for o in officers if o.state != 'down']
    things += [(c, 'car') for c in cars if c.kind != 'wreck' and c is not current_car]
    return things


def find_target(reach):
    """Auto-aim: whoever is closest to straight ahead, within 20 degrees, with no wall in between."""
    best, best_score = None, 999
    for thing, kind in everything_shootable():
        gap = distance_xz(player, thing)
        if gap > reach or gap < 0.4:
            continue
        off = angle_between(direction_to(player, thing), player.rotation_y)
        if off > 20:
            continue
        score = off + gap * 0.4 + (6 if kind == 'car' else -2 if kind == 'officer' else 0)
        if score < best_score and clear_line(player.position, thing.position):
            best, best_score = (thing, kind), score
    return best


def shoot():
    global fire_cool, aim_time
    g, mine = GUNS[gun], my_guns[gun]
    if reload_time > 0 or fire_cool > 0:
        return
    if mine['mag'] == 0:                    # empty: reload by yourself, or click if there's nothing left
        if mine['spare']:
            reload()
        else:
            play('click')
            fire_cool = 0.35
            show_message('Out of ammo!')
        return
    mine['mag'] -= 1
    fire_cool, aim_time = g['rate'], 1.5
    play(f'shot_{gun}', 0.6)
    last_shot['time'], last_shot['where'] = time.time(), Vec3(player.position)
    if aim_target:                          # turn to face what you're aiming at
        player.rotation_y = direction_to(player, aim_target[0])
    muzzle = player.position + player.forward * 0.75 + player.right * 0.25 + Vec3(0, 1.4, 0)
    flash(muzzle)
    damage_done = {}
    for pellet in range(g['pellets']):
        heading = player.rotation_y + math.degrees(random.uniform(-g['spread'], g['spread']))
        direction = Vec3(math.sin(math.radians(heading)), 0, math.cos(math.radians(heading)))
        end, hit = g['range'], None
        if aim_target:                      # does this bullet pass close enough to the target?
            thing, kind = aim_target
            gap = distance_xz(player, thing)
            miss_by = math.sin(math.radians(angle_between(heading, direction_to(player, thing)))) * gap
            if miss_by < (1.5 if kind == 'car' else 0.55):
                end, hit = gap, aim_target
        if not hit:                         # bullets stop at walls
            for metre in range(1, g['range']):
                if hits_building(player.position + direction * metre, 0):
                    end = metre
                    break
        tracer(muzzle, player.position + direction * end + Vec3(0, 0.9 if hit and hit[1] == 'car' else 1.2, 0))
        if hit:                             # add up all pellets that hit the same thing
            thing, kind, total = damage_done.get(id(hit[0]), (*hit, 0))
            damage_done[id(hit[0])] = (thing, kind, total + g['damage'])
    for thing, kind, amount in damage_done.values():
        damage(thing, kind, amount)
    if not damage_done and wanted == 0 and any(distance_xz(p, player) < 22 for p in people if p.visible):
        raise_heat(1)                       # somebody heard the shots and called the police


def damage(thing, kind, amount):
    if kind == 'car':
        if thing.kind == 'police':
            raise_heat(1, at_least=2)
        thing.hp -= amount * 0.5
        if thing.kind == 'traffic':
            thing.speed = 0
        if thing.hp <= 0:
            thing.wreck()
    elif kind == 'officer':
        thing.hp -= amount
        raise_heat(1, at_least=2)            # shooting at the police: at least 2 stars
        if thing.hp <= 0:
            thing.knock_down()
            show_message('Officer down! The police are furious')
        elif random.random() < 0.5:
            thing.say(random.choice(['Officer hit!', 'Shots fired!', 'Need backup!']))
    else:
        thing.hp -= amount
        raise_heat(1)
        if thing.hp <= 0:
            thing.knock_down(15)
            thing.say('Ugh...')
        else:
            thing.say(random.choice(['Ow!', 'Aah!', 'Stop!']))
            thing.run_from(player.position, 4)


# ---------- HUD ----------------------------------------------------------
Entity(parent=camera.ui, model='quad', color=color.rgba(0, 0, 0, 0.45), scale=(2, 0.11), y=0.445, z=1)
Entity(parent=camera.ui, model='quad', color=color.rgba(0, 0, 0, 0.45), scale=(2, 0.09), y=-0.43, z=1)
cash_text = Text('', position=(-0.85, 0.48), scale=2.3, color=color.hex('#a6ff8f'))
name_text = Text('', position=(-0.85, 0.415), scale=1.1)
wanted_text = Text('', position=(-0.85, 0.3), scale=1.6, color=color.hex('#ffd23f'))
job_text = Text('', origin=(0, 0), y=0.45, scale=1.2)
hint_text = Text('', position=(-0.85, -0.405), scale=1.4)
radio_text = Text('', position=(0.3, -0.405), scale=1.3, color=color.hex('#ffd23f'))
message = Text('', origin=(0, 0), y=0.15, scale=2.5, color=color.hex('#ffd23f'))
# health bar (red), armour bar (blue) under it, the gun and its bullets
Entity(parent=camera.ui, model='quad', origin=(-0.5, 0), position=(-0.85, 0.37), scale=(0.3, 0.025), color=color.rgba(0, 0, 0, 0.5))
health_bar = Entity(parent=camera.ui, model='quad', origin=(-0.5, 0), position=(-0.85, 0.37), scale=(0.3, 0.025), color=color.hex('#ff4f5e'))
armour_bar = Entity(parent=camera.ui, model='quad', origin=(-0.5, 0), position=(-0.85, 0.352), scale=(0, 0.008), color=color.hex('#5aa9ff'))
gun_text = Text('', position=(-0.85, 0.335), scale=1.2)
aim_ring = Text('O', origin=(0, 0), scale=2.4, color=color.hex('#ff4f5e'), enabled=False)       # over the auto-aim target
aim_helper = Entity()              # an invisible point in the world; .screen_position says where it is on screen
red_edge = Entity(parent=camera.ui, model='quad', scale=(2, 1), color=color.rgba(0.85, 0.08, 0.15, 0))  # flashes when you're hit


def show_message(words, colour='#ffd23f'):
    message.text, message.color = words, color.hex(colour)
    invoke(setattr, message, 'text', '', delay=2.5)


# ---------- The shop menu --------------------------------------------------
ITEMS = [('Ice cream', 6, 'carry a cone for a minute'), ('Cola', 4, 'run a bit faster for 20 s'),
         ('Energy drink', 15, 'run much faster for 45 s'), ('Sunglasses', 40, 'look cool, keep them'),
         ('Baseball cap', 30, 'a cap in a random colour'), ('Disguise kit', 150, 'lose 2 wanted stars'),
         ('Ammo box', 25, '2 magazines for every gun'), ('Body armour', 60, 'takes most of the next 50 damage')]
shop_menu = Entity(parent=camera.ui, enabled=False)
Entity(parent=shop_menu, model='quad', scale=(1.0, 0.84), color=color.rgba(0.1, 0.06, 0.05, 0.92))
shop_title = Text('', parent=shop_menu, origin=(0, 0), y=0.36, scale=2.2, color=color.hex('#ffd23f'))
shop_cash = Text('', parent=shop_menu, origin=(0, 0), y=0.3, scale=1.1)
item_buttons = []
for k, (item, price, what) in enumerate(ITEMS):
    b = Button(parent=shop_menu, text=f'{k + 1}  {item}  ${price}', position=(-0.22 if k % 2 == 0 else 0.22, 0.21 - (k // 2) * 0.115),
               scale=(0.42, 0.09), color=color.hex('#1fb5a8'), on_click=Func(lambda k=k: buy(k)))
    b.text_entity.scale *= 0.9
    Text(what, parent=shop_menu, origin=(0, 0), position=(b.x, b.y - 0.06), scale=0.8, color=color.hex('#d7b9a6'))
    item_buttons.append(b)
Button(parent=shop_menu, text='Done (E)', y=-0.34, scale=(0.3, 0.07), color=color.hex('#ff6b5b'), on_click=lambda: close_shop())


def open_shop():
    shop_menu.enabled = True
    shop_title.text = inside['name']
    clerk.say(random.choice(['Hi! What can I get you?', 'Welcome in!', 'Hey there!']))
    refresh_shop()


def close_shop():
    shop_menu.enabled = False


def cannot_buy(k):
    """Things that make no sense to buy right now."""
    return ((k == 5 and wanted == 0) or (k == 3 and player.gear.get('shades'))
            or (k == 6 and not my_guns) or (k == 7 and armour >= 50))


def refresh_shop():
    shop_cash.text = f'You have ${cash}. Click, or press 1 to 8.'
    for k, b in enumerate(item_buttons):
        can = cash >= ITEMS[k][1] and not cannot_buy(k)
        b.color = color.hex('#1fb5a8') if can else color.hex('#4a3a33')


def buy(k):
    global cash, wanted, boost_time, boost, armour
    item, price, what = ITEMS[k]
    if cash < price:
        show_message('Not enough cash')
        return
    if cannot_buy(k):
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
    elif k == 5:
        wanted = max(0, wanted - 2)
        if wanted == 0:
            clear_cops()
    elif k == 6:
        for kind in my_guns:
            my_guns[kind]['spare'] += GUNS[kind]['mag'] * 2
    else:
        armour = 50
    player.wear()
    clerk.say(random.choice(['Thanks!', 'Enjoy!', 'Come again!']))
    show_message(f'Bought: {item}')
    refresh_shop()
    mission_event('buy', item=item)


def finish_ice_cream():
    player.gear.pop('ice_cream', None)
    player.wear()


# ---------- Choose your character (the first screen) ------------------------
choose_menu = Entity(parent=camera.ui)
Entity(parent=choose_menu, model='quad', scale=(3, 2), color=color.rgba(0.16, 0.09, 0.07, 0.94))
Text('NEON BY THE BAY', parent=choose_menu, origin=(0, 0), y=0.33, scale=3.5, color=color.hex('#ffd23f'))
Text('Who do you want to play?', parent=choose_menu, origin=(0, 0), y=0.22, scale=1.6)
for n, (key, h) in enumerate(HEROES.items()):
    x = (n - 1) * 0.42                       # three buttons side by side
    Button(parent=choose_menu, text=f'{n + 1}  {h["name"]}', position=(x, 0.05), scale=(0.38, 0.12),
           color=color.hex(['#ff6b5b', '#1fb5a8', '#33415c'][n]), on_click=Func(lambda k=key: start_game(k)))
    Text(h['blurb'], parent=choose_menu, origin=(0, 0), position=(x, -0.05), scale=0.85)
Text('Click a name, or press 1, 2 or 3', parent=choose_menu, origin=(0, 0), y=-0.2, scale=1.1, color=color.hex('#d7b9a6'))


def set_hero(key):
    global hero
    hero = key
    player.rebuild(HEROES[key]['gender'], HEROES[key]['look'])
    player.hold(gun)                         # rebuild() threw the old body (and gun) away
    name_text.text = HEROES[key]['name']


def start_game(key):
    global armour
    set_hero(key)
    choose_menu.enabled = False
    if key == 'sam':
        give_gun('pistol', quiet=True)
        armour = 50
    player.say(f"Hi, I'm {HEROES[key]['name'].split()[0]}!", me=True)
    start_mission()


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
        if key in ('1', '2', '3'):
            start_game(list(HEROES)[int(key) - 1])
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
        reload()
    if key == 'c' and current_car is None:
        switch_gun()
    if key == 'f' and not gun and current_car is None:
        show_message('No gun yet: walk over a spinning gun')
    if key == 'q':
        station = (station + 1) % len(STATIONS)
        music_on = True
        show_message(STATIONS[station][0])
    if key == 'n':
        music_on = not music_on
        show_message('Music on' if music_on else 'Music off')
    if key == 'h':
        play('horn')
    if key == 'g' and current_car is None:
        keys = list(HEROES)
        set_hero(keys[(keys.index(hero) + 1) % len(keys)])
        show_message(f'Playing as {name_text.text}')
    if key == 'm':
        sound_on = 0 if sound_on else 1
        show_message('Sound on' if sound_on else 'Muted')


# ---------- The game loop ---------------------------------------------------
def update():
    global cash, time_left, wanted, heat_cool, cop_timer, escape_time, bust_time, cops_spoke, boost_time
    global health, fire_cool, reload_time, aim_time, hurt_flash, aim_target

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

    # Guns: timers, auto-aim, shooting while F or the left mouse button is held
    fire_cool -= time.dt
    aim_time -= time.dt
    if reload_time > 0:
        reload_time -= time.dt
        if reload_time <= 0:                                          # reload finished: fill the magazine
            mine = my_guns[gun]
            moved = min(GUNS[gun]['mag'] - mine['mag'], mine['spare'])
            mine['mag'] += moved
            mine['spare'] -= moved
    can_shoot = gun and current_car is None and inside is None
    aim_target = find_target(GUNS[gun]['range']) if can_shoot else None
    trigger = held_keys['f'] or held_keys['left mouse']
    if can_shoot and trigger:
        shoot()
    player.aiming = bool(can_shoot and (trigger or aim_time > 0))
    if wanted == 0 and health < 100:
        health = min(100, health + 2 * time.dt)                       # slowly heal when nobody's after you
    hurt_flash = max(0, hurt_flash - 1.4 * time.dt)
    red_edge.color = color.rgba(0.85, 0.08, 0.15, hurt_flash * 0.5)
    health_bar.scale_x = 0.3 * max(0, health) / 100
    armour_bar.scale_x = 0.3 * armour / 50
    if gun:
        mine = my_guns[gun]
        gun_text.text = f'{GUNS[gun]["name"]}  ' + ('reloading...' if reload_time > 0 else f'{mine["mag"]} / {mine["spare"]}')
    else:
        gun_text.text = 'Empty hands (C to switch)' if my_guns else ''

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
    aim_ring.enabled = aim_target is not None                         # red ring over who you're aiming at
    if aim_target:
        aim_helper.position = aim_target[0].world_position + Vec3(0, 1.1, 0)
        aim_ring.position = aim_helper.screen_position

    # 2. Everyone else thinks for themselves
    target = inside['outside'] if inside else me.position          # where the police think you are
    for car in cars[:]:
        if car.flying:
            car.fly()
        elif car.kind == 'wreck' and car is not current_car:
            car.gone_time -= time.dt
            if car.gone_time <= 0 and distance_xz(car, me) > 40:     # towed away; a new car joins the traffic
                cars.remove(car)
                destroy(car)
                fresh = Car(Vec3(0, 0, 0), color.hex(random.choice(PAINTS)), kind='traffic')
                fresh.start_route()
                cars.append(fresh)
        elif car.kind == 'traffic':
            car.think()
        elif car.kind == 'police':
            car.chase(target)
    for p in people:
        p.bump_cool -= time.dt
        p.think()
    for officer in officers[:]:                                     # [:] = a copy, since officers can leave the list
        officer.think(target)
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
    standing = [o for o in officers if o.state != 'down']
    nearest = min([distance_xz(c, target) for c in cops + standing], default=999)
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
        # Who can arrest you: a police car next to you (only at 1 star, or if you're in a car),
        # or an officer on foot who reaches you
        slow = current_car is None or abs(current_car.speed) < 3
        car_close = min([distance_xz(c, target) for c in cops], default=999) < 5 and (wanted < 2 or current_car)
        officer_close = current_car is None and any(distance_xz(o, target) < 2 for o in standing)
        caught = (car_close or officer_close) and slow and not inside
        bust_time = bust_time + time.dt if caught else max(0, bust_time - time.dt)
        if bust_time > 1.5:
            busted()
    elif cops or officers:
        clear_cops()
    wanted_text.text = 'WANTED ' + '*' * wanted if wanted else ''

    # 4. Sound: the engine revs, music plays all the time, the siren gets louder as cops get close
    engine_sound.volume = (0.25 if current_car else 0) * sound_on
    if current_car:
        engine_sound.pitch = 0.6 + abs(current_car.speed) / 40 * 1.6
    for n, track in enumerate(radio):
        track.volume = ((0.5 if current_car else 0.2) if music_on and n == station else 0) * sound_on
    radio_text.text = f'Music: {STATIONS[station][0]} (Q)' if music_on else 'Music off (N)'
    siren_sound.volume = clamp(1 - nearest / 120, 0, 1) * 0.3 * sound_on if wanted else 0

    # 5. Cash and the delivery job
    for p in pickups:
        p.rotation_y += 120 * time.dt
        if distance_xz(p, me) < 2.5 and not inside:
            cash += 50
            play('coin')
            p.position = random_road_spot() + Vec3(0, 1.2, 0)
    for p in gun_pickups[:]:                                         # spinning guns: walk over one to take it
        if p.respawn > 0:
            p.respawn -= time.dt
            if p.respawn <= 0:
                p.position, p.enabled = random_road_spot() + Vec3(0, 1, 0), True
            continue
        p.rotation_y += 90 * time.dt
        if p.temporary:
            p.life -= time.dt
        if distance_xz(p, me) < 2.4 and not inside:
            give_gun(p.kind)
            if p.temporary:
                p.life = 0                                             # gone for good
            else:
                p.respawn, p.enabled = 30, False                       # comes back somewhere else in 30 s
        if p.temporary and p.life <= 0:                                # dropped guns vanish after a while
            gun_pickups.remove(p)
            destroy(p)
    for kit in health_kits:
        if kit.respawn > 0:
            kit.respawn -= time.dt
            kit.enabled = kit.respawn <= 0
            continue
        kit.rotation_y += 90 * time.dt
        if health < 100 and distance_xz(kit, me) < 2.4 and not inside:
            health, kit.respawn, kit.enabled = 100, 40, False
            kit.position = random_road_spot() + Vec3(0, 1, 0)
            play('pickup')
            show_message('First-aid kit: health full')
    cash_text.text = f'${cash}'
    update_mission(me)


def is_on_sidewalk(pos):
    u, w = (pos.x + ROAD / 2) % CELL, (pos.z + ROAD / 2) % CELL
    return 0 < pos.x < SIZE and 0 < pos.z < SIZE and u > ROAD and w > ROAD


set_hero('maya')

# ---------- Try these challenges ---------------------------------------
#  1. Make it sunset: in city_graphics.py change SUN_DIRECTION so the sun is low
#     (y close to 0) and SUN_COLOUR more orange, e.g. color.Color(2.2, 1.3, 0.7, 1).
#  2. Make the sea darker and shinier: change its color and its 'gloss' (0..1).
#  3. Plant a row of palms down the middle of one road with forest.palm(x, 0, z).
#     (Plant them BEFORE forest.build() is called.)
#  4. Give glass towers a green tint: change their `tint` colour.
#  5. In city_shader.py, change 'exposure' to 1.3. What happens? And 0.7?
#  6. Add a Level 4 to LEVELS with your own missions (e.g. a race with 8 checkpoints).
#  7. Make flying cars go higher: change the 0.3 in launch() (vel = ... power * 0.3).
#  8. Invent a new mission kind, e.g. 'shoot' a number of targets: add it to
#     update_mission() and report hits with mission_event(...).

app.run()
