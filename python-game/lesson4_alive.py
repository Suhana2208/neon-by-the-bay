# =====================================================================
#  NEON BY THE BAY - LESSON 4: a city that's alive (AI, people, sound, radio)
# =====================================================================
#  New ideas in this lesson:
#    - your own modules     : `from people import Person` uses people.py
#    - game AI              : traffic that follows roads and brakes for you,
#                             people who walk, run away from danger, fall over
#    - state machines       : a person is in ONE state: 'walk', 'flee' or 'knocked'
#    - vectors and angles   : math.atan2 turns "where is my target?" into a heading
#    - sound                : sound effects, an engine that revs, a car radio
#    - inheritance          : Pedestrian(Person) = a Person with a brain added
#
#  Run it:   .venv\Scripts\python lesson4_alive.py
#  Controls: W/S/A/D move | Shift run | E get in/out (or carjack!) | Space handbrake
#            R radio station | H horn | G switch male/female (on foot) | M mute
# =====================================================================

import math
import random
from pathlib import Path

import sound_maker
from people import Person

sound_maker.make_all()        # makes the .wav files the first time (takes a few seconds)

from ursina import *

app = Ursina(title='Neon by the Bay')
Sky()
camera.fov = 80
SOUNDS = Path(__file__).resolve().parent / 'sounds'

# ---------- City (same idea as lesson 3) --------------------------------
BLOCKS, BLOCK, ROAD = 5, 30, 12
CELL = BLOCK + ROAD
SIZE = BLOCKS * CELL
PASTELS = ['#ffb4a2', '#a8e6cf', '#fff1b5', '#b5d8ff', '#ffd1e8', '#f7f4ee', '#c9f2ef', '#ffc68a']

Entity(model='cube', y=-0.5, scale=(1000, 1, 1000), color=color.hex('#86c47a'))
Entity(model='cube', position=(SIZE / 2, 0.01, SIZE / 2), scale=(SIZE + ROAD, 0.02, SIZE + ROAD), color=color.hex('#3d3c46'))
buildings = []
for i in range(BLOCKS):
    for j in range(BLOCKS):
        x, z = i * CELL + ROAD / 2 + BLOCK / 2, j * CELL + ROAD / 2 + BLOCK / 2
        Entity(model='cube', position=(x, 0.15, z), scale=(BLOCK, 0.3, BLOCK), color=color.hex('#e3d6c6'))
        w, d, h = random.uniform(18, BLOCK - 7), random.uniform(18, BLOCK - 7), random.uniform(8, 45)
        buildings.append(Entity(model='cube', position=(x, h / 2, z), scale=(w, h, d), color=color.hex(random.choice(PASTELS))))


def hits_building(pos, radius):
    for b in buildings:
        if abs(pos.x - b.x) < b.scale_x / 2 + radius and abs(pos.z - b.z) < b.scale_z / 2 + radius:
            return True
    return False


def random_road_spot():
    line = random.randint(0, BLOCKS) * CELL + random.choice([-4.5, 4.5])
    along = random.randint(0, BLOCKS - 1) * CELL + ROAD / 2 + random.uniform(4, BLOCK - 4)
    return Vec3(line, 0, along) if random.random() < 0.5 else Vec3(along, 0, line)


# ---------- Sound ---------------------------------------------------------
def play(name, volume=0.6):
    """Play a sound effect once."""
    Audio(SOUNDS / f'{name}.wav', volume=volume * sound_on, auto_destroy=True)


sound_on = 1
engine_sound = Audio(SOUNDS / 'engine.wav', loop=True, volume=0)
STATIONS = [('Sunset FM 88.3', 'sunset_fm'), ('Bay Bounce 101.7', 'bay_bounce'), ('Low Tide 94.1', 'low_tide'), ('Radio off', None)]
radio = [Audio(SOUNDS / f'{file}.wav', loop=True, volume=0) if file else None for title, file in STATIONS]
station = 0


# ---------- Roads as a grid of crossroads (for the traffic AI) -----------
# Crossroad (i, j) sits at (i*CELL, j*CELL). A car drives from one crossroad
# to the next. DIRECTIONS: 0 = north (+z), 1 = east (+x), 2 = south, 3 = west.
DIRECTIONS = [(0, 1), (1, 0), (0, -1), (-1, 0)]


def on_map(i, j):
    return 0 <= i <= BLOCKS and 0 <= j <= BLOCKS


def lane_point(i, j, d):
    """Where a car going in direction d drives through crossroad (i, j): 3 m to the right."""
    angle = math.radians(d * 90)
    return Vec3(i * CELL + math.cos(angle) * 3, 0, j * CELL - math.sin(angle) * 3)


def turn_towards(current, target, amount):
    """Turn an angle (degrees) part of the way towards another angle, the short way round."""
    diff = (target - current + 180) % 360 - 180
    return current + diff * amount


# ---------- Cars ------------------------------------------------------------
class Car(Entity):
    def __init__(self, position, paint, ai=False):
        super().__init__(position=position)
        self.speed = 0
        self.ai = ai                 # True = the computer drives this car
        self.wait = 0
        self.ignore_traffic = 0
        Entity(parent=self, model='cube', y=0.75, scale=(2, 0.8, 4.2), color=paint)
        Entity(parent=self, model='cube', y=1.45, z=-0.2, scale=(1.7, 0.65, 2.1), color=color.hex('#2b3a48'))
        for x in (-1, 1):
            for z in (-1.3, 1.3):
                Entity(parent=self, model='cube', position=(x, 0.45, z), scale=(0.35, 0.9, 0.9), color=color.black)
            Entity(parent=self, model='cube', position=(x * 0.6, 0.85, 2.11), scale=(0.4, 0.2, 0.05), color=color.hex('#fff6d8'))

    # --- the player drives ---
    def drive(self):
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
                other.speed = 0
        if crashed:
            if abs(self.speed) > 8:
                play('crash', min(1, abs(self.speed) / 30))
                camera.shake(duration=0.2, magnitude=abs(self.speed) / 40)
            self.speed *= -0.3
        else:
            self.position = new_position

    # --- the computer drives (traffic AI) ---
    def start_route(self):
        i, j = random.randint(0, BLOCKS), random.randint(0, BLOCKS)
        self.dir = random.choice([d for d in range(4) if on_map(i + DIRECTIONS[d][0], j + DIRECTIONS[d][1])])
        self.position = lane_point(i, j, self.dir)
        self.rotation_y = self.dir * 90
        self.ni, self.nj = i + DIRECTIONS[self.dir][0], j + DIRECTIONS[self.dir][1]   # next crossroad

    def something_ahead(self):
        """Look 8 m ahead in my lane. Is the player or another car there?"""
        things = [c for c in cars if c is not self] + ([player] if current_car is None else [])
        for t in things:
            rel = t.position - self.position
            ahead = rel.x * self.forward.x + rel.z * self.forward.z       # distance in front of me
            side = abs(rel.x * self.forward.z - rel.z * self.forward.x)   # distance to the side
            if 0 < ahead < 8 and side < 2:
                return True
        return False

    def think(self):
        target = lane_point(self.ni, self.nj, self.dir)
        if distance_xz(self.position, target) < 2:
            # Reached the crossroad: choose where to go next (never straight back)
            choices = [d for d in range(4) if d != (self.dir + 2) % 4
                       and on_map(self.ni + DIRECTIONS[d][0], self.nj + DIRECTIONS[d][1])]
            self.dir = random.choice(choices)
            self.ni += DIRECTIONS[self.dir][0]
            self.nj += DIRECTIONS[self.dir][1]
            return

        self.ignore_traffic -= time.dt
        if self.ignore_traffic <= 0 and self.something_ahead():
            self.speed = max(0, self.speed - 25 * time.dt)      # brake!
            self.wait += time.dt
            if self.wait > 3:                                    # stuck too long? squeeze past
                self.ignore_traffic, self.wait = 1.5, 0
        else:
            self.wait = 0
            self.speed += (12 - self.speed) * min(1, 2 * time.dt)

        heading = math.degrees(math.atan2(target.x - self.x, target.z - self.z))
        self.rotation_y = turn_towards(self.rotation_y, heading, min(1, 5 * time.dt))
        self.position += self.forward * self.speed * time.dt


PAINTS = ['#ff6b5b', '#1fb5a8', '#ffd23f', '#3a86ff', '#ff9f1c', '#f7f4ee', '#2b2d42']
cars = []
for n in range(6):                                   # parked cars
    c = Car(random_road_spot(), color.hex(random.choice(PAINTS)))
    c.rotation_y = random.choice([0, 90, 180, 270])
    cars.append(c)
for n in range(12):                                  # traffic
    c = Car(Vec3(0, 0, 0), color.hex(random.choice(PAINTS)), ai=True)
    c.start_route()
    cars.append(c)


# ---------- Pedestrians: a Person with a brain -------------------------
class Pedestrian(Person):
    def __init__(self):
        super().__init__()                           # build a random man or woman
        i, j = random.randint(0, BLOCKS - 1), random.randint(0, BLOCKS - 1)
        self.corner = Vec3(i * CELL + ROAD / 2 + 1.2, 0.3, j * CELL + ROAD / 2 + 1.2)
        self.side = BLOCK - 2.4                      # they walk around their block
        self.t = random.uniform(0, 4 * self.side)
        self.way = random.choice([1, -1])
        self.state = 'walk'                          # the state machine
        self.timer = 0

    def spot_on_path(self, t):
        """Turn a distance along the square path into a position and a heading."""
        t %= 4 * self.side
        seg, u, s = int(t // self.side), t % self.side, self.side
        offsets = [(u, 0, 90), (s, u, 0), (s - u, s, 270), (0, s - u, 180)]
        ox, oz, heading = offsets[seg]
        return self.corner + Vec3(ox, 0, oz), heading

    def think(self):
        if self.state == 'knocked':                  # lying on the ground
            self.timer -= time.dt
            if self.timer <= 0:
                self.state, self.rotation_z = 'walk', 0
            return

        # Look around: is a fast car near me?
        danger = None
        for car in cars:
            if abs(car.speed) > 6 and distance_xz(car, self) < 10:
                danger = car
                if distance_xz(car, self) < 1.8:      # too late - hit!
                    self.state, self.timer, self.rotation_z = 'knocked', 6, 90
                    self.y = 0.45
                    play('scream', 0.4)
                    return

        self.timer -= time.dt
        if danger:
            self.state, self.timer = 'flee', 2
            ahead, _ = self.spot_on_path(self.t + self.way)
            if distance_xz(ahead, danger) < distance_xz(self, danger):
                self.way *= -1                       # running TOWARDS the car? turn around!
        elif self.state == 'flee' and self.timer <= 0:
            self.state = 'walk'

        speed = 6 if self.state == 'flee' else 2.2
        self.t += self.way * speed * time.dt
        self.position, heading = self.spot_on_path(self.t)
        self.rotation_y = heading if self.way > 0 else heading + 180
        self.walk_animation(speed)


people = [Pedestrian() for n in range(30)]

# ---------- Player: a Person too ---------------------------------------
player = Person(gender='female', position=(0, 0, SIZE / 2))
current_car = None

# ---------- Cash and the delivery job (from lesson 3) --------------------
cash = 0
pickups = [Entity(model='cube', position=random_road_spot() + Vec3(0, 1.2, 0), scale=(1.3, 0.7, 0.3),
                  color=color.hex('#5bd96a')) for n in range(10)]
pickup_beam = Entity(model=Cylinder(16), scale=(4, 40, 4), color=color.rgba(1, 0.82, 0.25, 0.4))
drop_beam = Entity(model=Cylinder(16), scale=(4, 40, 4), color=color.rgba(0.2, 0.9, 0.85, 0.4), enabled=False)
mission, time_left = 'pickup', 0


def new_job():
    global mission
    mission = 'pickup'
    pickup_beam.position, pickup_beam.enabled, drop_beam.enabled = random_road_spot(), True, False


new_job()

# ---------- HUD ----------------------------------------------------------
Entity(parent=camera.ui, model='quad', color=color.rgba(0, 0, 0, 0.45), scale=(2, 0.11), y=0.445, z=1)
Entity(parent=camera.ui, model='quad', color=color.rgba(0, 0, 0, 0.45), scale=(2, 0.09), y=-0.43, z=1)
cash_text = Text('$0', position=(-0.85, 0.47), scale=2.5, color=color.hex('#a6ff8f'))
job_text = Text('', origin=(0, 0), y=0.45, scale=1.4)
speed_text = Text('', position=(-0.85, -0.4), scale=2)
radio_text = Text('', position=(0.25, -0.405), scale=1.4, color=color.hex('#ffd23f'))
message = Text('', origin=(0, 0), y=0.15, scale=2.5, color=color.hex('#ffd23f'))


def show_message(words):
    message.text = words
    invoke(setattr, message, 'text', '', delay=2.5)


def nearest_car():
    for car in cars:
        if distance_xz(car, player) < 4:
            return car
    return None


def input(key):
    global current_car, station, sound_on
    if key == 'e':
        if current_car is None:
            car = nearest_car()
            if car:
                if car.ai:                           # a moving traffic car: carjack!
                    car.ai = False
                    show_message('Carjacked!')
                    play('scream', 0.4)
                current_car = car
                player.visible = False
                play('door')
        else:
            player.position = current_car.position - current_car.right * 2.5
            player.rotation_y = current_car.rotation_y
            current_car.speed = 0
            current_car = None
            player.visible = True
            play('door')
    if key == 'r':
        station = (station + 1) % len(STATIONS)
        show_message(STATIONS[station][0])
    if key == 'h':
        play('horn')
        for p in people:                             # people jump out of the way of a horn
            if distance_xz(p, player if current_car is None else current_car) < 15 and p.state == 'walk':
                p.state, p.timer = 'flee', 2
    if key == 'g' and current_car is None:
        player.rebuild('male' if player.gender == 'female' else 'female')
        show_message(f'Playing as: {player.gender}')
    if key == 'm':
        sound_on = 0 if sound_on else 1
        show_message('Sound on' if sound_on else 'Muted')


def update():
    global cash, mission, time_left

    # 1. You
    if current_car:
        current_car.drive()
        me, back, height = current_car, 11, 5
        speed_text.text = f'{abs(current_car.speed) * 3.6:.0f} km/h'
        radio_text.text = STATIONS[station][0]
    else:
        player.rotation_y += (held_keys['d'] - held_keys['a']) * 120 * time.dt
        speed = (held_keys['w'] - held_keys['s']) * (11 if held_keys['shift'] else 6)   # jog, or hold Shift to sprint
        step = player.forward * speed * time.dt
        if not hits_building(player.position + step, 0.5):
            player.position += step
        player.walk_animation(speed)
        me, back, height = player, 5.5, 2.8
        car = nearest_car()
        speed_text.text = ('Press E to carjack' if car.ai else 'Press E to get in') if car else ''
        radio_text.text = ''

    camera.position = me.position - me.forward * back + Vec3(0, height, 0)
    camera.rotation = Vec3(14, me.rotation_y, 0)

    # 2. Everyone else thinks for themselves
    for car in cars:
        if car.ai:
            car.think()
    for p in people:
        p.think()

    # 3. Sound: engine pitch follows speed, radio only plays inside a car
    engine_sound.volume = (0.25 if current_car else 0) * sound_on
    if current_car:
        engine_sound.pitch = 0.6 + abs(current_car.speed) / 40 * 1.6
    for n, track in enumerate(radio):
        if track:
            track.volume = (0.5 if current_car and n == station else 0) * sound_on

    # 4. Cash and the delivery job
    for p in pickups:
        p.rotation_y += 120 * time.dt
        if distance_xz(p, me) < 2.5:
            cash += 50
            play('coin')
            p.position = random_road_spot() + Vec3(0, 1.2, 0)
    cash_text.text = f'${cash}'

    if mission == 'pickup':
        job_text.text = f'Pick up the package: {distance_xz(me, pickup_beam):.0f} m'
        if distance_xz(me, pickup_beam) < 5:
            mission = 'deliver'
            drop_beam.position, pickup_beam.enabled, drop_beam.enabled = random_road_spot(), False, True
            time_left = distance_xz(pickup_beam, drop_beam) / 10 + 15
            show_message('Package loaded!')
            play('coin')
    else:
        time_left -= time.dt
        job_text.text = f'Deliver it: {distance_xz(me, drop_beam):.0f} m, {time_left:.0f} s left'
        if distance_xz(me, drop_beam) < 5:
            reward = 200 + int(time_left * 10)
            cash += reward
            show_message(f'Delivered! +${reward}')
            play('delivered')
            new_job()
        elif time_left <= 0:
            show_message('Too slow!')
            new_job()


# ---------- Try these challenges ---------------------------------------
#  1. Make your own radio station: add a recipe to STATIONS in sound_maker.py,
#     delete the sounds folder, and run again.
#  2. Make pedestrians walk faster at night... or add a 'dance' state when
#     the radio is loud and your car is parked next to them!
#  3. Traffic is always 12 m/s. Give each car its own random top speed.
#  4. Add a 4th state 'angry': a carjacked driver chases you on foot.

app.run()
