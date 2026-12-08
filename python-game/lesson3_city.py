# =====================================================================
#  NEON BY THE BAY - LESSON 3: a whole city, cash and a delivery job
# =====================================================================
#  New Python ideas in this lesson:
#    - for loops + range()   : build a whole city with a few lines
#    - lists                 : keep many things together (buildings, cash)
#    - random                : every city is a little different
#    - functions that return : hits_building() answers True or False
#    - a "state" variable    : the mission is either 'pickup' or 'deliver'
#    - a timer               : count down using time.dt
#
#  Run it:   .venv\Scripts\python lesson3_city.py
#  Goal: grab a car, follow the yellow beam, deliver the package to the
#        blue beam before the timer hits zero. Collect green cash on the way.
# =====================================================================

import random
from ursina import *

app = Ursina()
Sky()
camera.fov = 80

# ---------- City settings (try changing these!) ------------------------
BLOCKS = 5            # the city is BLOCKS x BLOCKS blocks
BLOCK = 30            # size of one block (metres)
ROAD = 12             # width of a road
CELL = BLOCK + ROAD   # one block + one road
SIZE = BLOCKS * CELL  # size of the whole city

PASTELS = ['#ffb4a2', '#a8e6cf', '#fff1b5', '#b5d8ff', '#ffd1e8', '#f7f4ee', '#c9f2ef', '#ffc68a']

# ---------- Build the city with loops -----------------------------------
Entity(model='cube', y=-0.5, scale=(1000, 1, 1000), color=color.hex('#86c47a'))                  # grass
Entity(model='cube', position=(SIZE / 2, 0.01, SIZE / 2), scale=(SIZE + ROAD, 0.02, SIZE + ROAD),
       color=color.hex('#3d3c46'))                                                               # asphalt

buildings = []        # an empty list - we'll add every building into it

for i in range(BLOCKS):              # range(5) gives 0, 1, 2, 3, 4
    for j in range(BLOCKS):
        # the middle of this block
        x = i * CELL + ROAD / 2 + BLOCK / 2
        z = j * CELL + ROAD / 2 + BLOCK / 2
        Entity(model='cube', position=(x, 0.15, z), scale=(BLOCK, 0.3, BLOCK), color=color.hex('#e3d6c6'))  # sidewalk

        width = random.uniform(18, BLOCK - 6)
        depth = random.uniform(18, BLOCK - 6)
        height = random.uniform(8, 45)
        b = Entity(model='cube', position=(x, height / 2, z), scale=(width, height, depth),
                   color=color.hex(random.choice(PASTELS)))
        buildings.append(b)


def hits_building(pos, radius):
    """True if a circle at pos (with this radius) overlaps any building."""
    for b in buildings:
        if (abs(pos.x - b.x) < b.scale_x / 2 + radius and
                abs(pos.z - b.z) < b.scale_z / 2 + radius):
            return True
    return False


def random_road_spot():
    """Pick a random point on a road, near the kerb, away from crossroads."""
    line = random.randint(0, BLOCKS) * CELL + random.choice([-4, 4])   # which road, which side
    along = random.randint(0, BLOCKS - 1) * CELL + ROAD / 2 + random.uniform(4, BLOCK - 4)
    if random.random() < 0.5:
        return Vec3(line, 0, along)       # a road going north-south
    return Vec3(along, 0, line)           # a road going east-west


# ---------- Cars (the class from lesson 2, now with crashes) ------------
class Car(Entity):
    def __init__(self, position, paint):
        super().__init__(position=position)
        self.speed = 0
        Entity(parent=self, model='cube', y=0.75, scale=(2, 0.8, 4.2), color=paint)
        Entity(parent=self, model='cube', y=1.45, z=-0.2, scale=(1.7, 0.65, 2.1), color=color.hex('#2b3a48'))
        for x in (-1, 1):
            for z in (-1.3, 1.3):
                Entity(parent=self, model='cube', position=(x, 0.45, z), scale=(0.35, 0.9, 0.9), color=color.black)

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
        if hits_building(new_position, 1.6):
            self.speed *= -0.3            # CRASH! bounce back a little
        else:
            self.position = new_position


cars = []
for n in range(8):                        # 8 parked cars in random spots
    car = Car(random_road_spot(), color.hex(random.choice(['#ff6b5b', '#1fb5a8', '#ffd23f', '#3a86ff', '#ff9f1c'])))
    car.rotation_y = random.choice([0, 90, 180, 270])
    cars.append(car)

# ---------- Player --------------------------------------------------------
player = Entity(position=(0, 0, SIZE / 2))
Entity(parent=player, model='cube', y=0.9, scale=(0.8, 1.2, 0.5), color=color.hex('#ff6b5b'))
Entity(parent=player, model='cube', y=0.15, scale=(0.7, 0.3, 0.45), color=color.hex('#33415c'))
Entity(parent=player, model='sphere', y=1.8, scale=0.55, color=color.hex('#c98d6a'))
current_car = None

# ---------- Cash pickups ------------------------------------------------
cash = 0
pickups = []
for n in range(10):
    pickups.append(Entity(model='cube', position=random_road_spot() + Vec3(0, 1.2, 0),
                          scale=(1.3, 0.7, 0.3), color=color.hex('#5bd96a')))

# ---------- The delivery mission ----------------------------------------
pickup_beam = Entity(model=Cylinder(16), scale=(4, 40, 4), color=color.rgba(1, 0.82, 0.25, 0.4))
drop_beam = Entity(model=Cylinder(16), scale=(4, 40, 4), color=color.rgba(0.2, 0.9, 0.85, 0.4), enabled=False)
mission = 'pickup'        # the mission "state": 'pickup' or 'deliver'
time_left = 0


def new_job():
    global mission
    mission = 'pickup'
    pickup_beam.position = random_road_spot()
    pickup_beam.enabled = True
    drop_beam.enabled = False


new_job()

# ---------- HUD (text on screen) ----------------------------------------
# Dark see-through strips so white text is readable on bright buildings.
# camera.ui is the flat 2D layer on top of the 3D world.
Entity(parent=camera.ui, model='quad', color=color.rgba(0, 0, 0, 0.45), scale=(2, 0.11), y=0.445, z=1)
Entity(parent=camera.ui, model='quad', color=color.rgba(0, 0, 0, 0.45), scale=(2, 0.09), y=-0.43, z=1)
cash_text = Text('$0', position=(-0.85, 0.47), scale=2.5, color=color.hex('#a6ff8f'))
job_text = Text('', origin=(0, 0), y=0.45, scale=1.4)
speed_text = Text('', position=(-0.85, -0.4), scale=2)
message = Text('', origin=(0, 0), y=0.15, scale=2.5, color=color.hex('#ffd23f'))


def show_message(words):
    message.text = words
    invoke(setattr, message, 'text', '', delay=2.5)   # clear it after 2.5 seconds


def nearest_car():
    for car in cars:
        if distance(car, player) < 4:
            return car
    return None


def input(key):
    global current_car
    if key == 'e':
        if current_car is None:
            car = nearest_car()
            if car:
                current_car = car
                player.visible = False
        else:
            player.position = current_car.position - current_car.right * 2.5
            player.rotation_y = current_car.rotation_y
            current_car.speed = 0
            current_car = None
            player.visible = True


def update():
    global cash, mission, time_left

    # 1. Move whatever we control
    if current_car:
        current_car.drive()
        me, back, height = current_car, 11, 5
        speed_text.text = f'{abs(current_car.speed) * 3.6:.0f} km/h'
    else:
        player.rotation_y += (held_keys['d'] - held_keys['a']) * 120 * time.dt
        step = player.forward * (held_keys['w'] - held_keys['s']) * (10 if held_keys['shift'] else 5) * time.dt
        if not hits_building(player.position + step, 0.5):
            player.position += step
        me, back, height = player, 7, 3.5
        speed_text.text = 'Press E to get in' if nearest_car() else ''

    camera.position = me.position - me.forward * back + Vec3(0, height, 0)
    camera.rotation = Vec3(14, me.rotation_y, 0)

    # 2. Cash pickups: spin them, collect them, move them somewhere new
    for p in pickups:
        p.rotation_y += 120 * time.dt
        if distance_xz(p, me) < 2.5:
            cash += 50
            p.position = random_road_spot() + Vec3(0, 1.2, 0)
    cash_text.text = f'${cash}'

    # 3. The mission
    if mission == 'pickup':
        job_text.text = f'Pick up the package: {distance_xz(me, pickup_beam):.0f} m'
        if distance_xz(me, pickup_beam) < 5:
            mission = 'deliver'
            drop_beam.position = random_road_spot()
            pickup_beam.enabled = False
            drop_beam.enabled = True
            time_left = distance_xz(pickup_beam, drop_beam) / 10 + 15
            show_message('Package loaded!')
    elif mission == 'deliver':
        time_left -= time.dt
        job_text.text = f'Deliver it: {distance_xz(me, drop_beam):.0f} m, {time_left:.0f} s left'
        if distance_xz(me, drop_beam) < 5:
            reward = 200 + int(time_left * 10)
            cash += reward
            show_message(f'Delivered! +${reward}')
            new_job()
        elif time_left <= 0:
            show_message('Too slow!')
            new_job()


# ---------- Try these challenges ---------------------------------------
#  1. Make the city bigger: BLOCKS = 8. Make buildings taller.
#  2. Give a bonus: every 5th delivery pays double (hint: count deliveries).
#  3. Add a "health" number to Car that goes down when you crash.
#  4. Big one: add a police car that drives towards you (look at how
#     the camera follows the player - a cop can follow you the same way).

app.run()
