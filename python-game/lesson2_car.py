# =====================================================================
#  NEON BY THE BAY - LESSON 2: get in a car and drive
# =====================================================================
#  New Python ideas in this lesson:
#    - class          : a blueprint for making objects (one Car blueprint -> many cars)
#    - __init__ / self: how an object sets itself up and remembers its own data
#    - method         : a function that belongs to a class (car.drive())
#    - input(key)     : a function Ursina calls once each time a key is pressed
#    - distance()     : how far apart two things are
#    - clamp()        : keep a number between a minimum and a maximum
#
#  Run it:   .venv\Scripts\python lesson2_car.py
#  Controls: on foot W/S/A/D (+Shift)  |  E get in/out of a car
#            in a car W accelerate, S brake/reverse, A/D steer, Space handbrake
# =====================================================================

from ursina import *

app = Ursina()

# Text on the screen (the HUD). position (0,0) is the middle of the screen.
speed_text = Text('', position=(-0.85, -0.4), scale=2)
hint_text = Text('', origin=(0, 0), y=-0.3, scale=1.3)

Sky()
camera.fov = 80

# ---------- World (same as lesson 1) -----------------------------------
Entity(model='cube', y=-0.5, scale=(400, 1, 400), color=color.hex('#86c47a'))
Entity(model='cube', y=0.01, scale=(14, 0.02, 400), color=color.hex('#3d3c46'))
Entity(model='cube', y=0.01, scale=(400, 0.02, 14), z=60, color=color.hex('#3d3c46'))
Entity(model='cube', position=(15, 6, 20), scale=(10, 12, 10), color=color.hex('#ffb4a2'))
Entity(model='cube', position=(-15, 9, 40), scale=(10, 18, 10), color=color.hex('#b5d8ff'))
Entity(model='cube', position=(15, 4, 80), scale=(10, 8, 10), color=color.hex('#fff1b5'))


# ---------- The Car class -----------------------------------------------
# A class is a blueprint. "class Car(Entity)" means: a Car IS an Entity,
# plus some extra things of its own (speed, wheels, a drive method...).
class Car(Entity):
    def __init__(self, position, paint):
        super().__init__(position=position)          # set up the Entity part first
        self.speed = 0                               # 'self.' = data that belongs to THIS car
        self.max_speed = 40
        # Build the car out of boxes, all glued to the car (parent=self)
        Entity(parent=self, model='cube', y=0.75, scale=(2, 0.8, 4.2), color=paint)                      # body
        Entity(parent=self, model='cube', y=1.45, z=-0.2, scale=(1.7, 0.65, 2.1), color=color.hex('#2b3a48'))  # windows
        for x in (-1, 1):                            # a loop: runs once with x=-1, once with x=1
            for z in (-1.3, 1.3):
                Entity(parent=self, model='cube', position=(x, 0.45, z), scale=(0.35, 0.9, 0.9), color=color.black)  # wheels

    def drive(self):
        # Gas and brake
        if held_keys['w']:
            self.speed += 16 * time.dt
        elif held_keys['s']:
            self.speed -= 30 * time.dt if self.speed > 0 else 10 * time.dt
        else:
            self.speed -= self.speed * 0.8 * time.dt     # slowly roll to a stop

        if held_keys['space']:
            self.speed -= self.speed * 2.5 * time.dt     # handbrake

        self.speed = clamp(self.speed, -12, self.max_speed)

        # Steering only works while moving (like a real car)
        steer = held_keys['d'] - held_keys['a']
        self.rotation_y += steer * 100 * time.dt * clamp(self.speed / 8, -1, 1)

        # Move the car forward in the direction it is facing
        self.position += self.forward * self.speed * time.dt


# Make three cars using the same blueprint - that's the power of classes!
cars = [
    Car(position=(4, 0, 8), paint=color.hex('#1fb5a8')),
    Car(position=(-4, 0, 30), paint=color.hex('#ffd23f')),
    Car(position=(30, 0, 64), paint=color.hex('#ff9fb2')),
]

# ---------- Player (same as lesson 1) -----------------------------------
player = Entity()
Entity(parent=player, model='cube', y=0.9, scale=(0.8, 1.2, 0.5), color=color.hex('#ff6b5b'))
Entity(parent=player, model='cube', y=0.15, scale=(0.7, 0.3, 0.45), color=color.hex('#33415c'))
Entity(parent=player, model='sphere', y=1.8, scale=0.55, color=color.hex('#c98d6a'))

current_car = None             # None means "no car" - we are walking



def nearest_car():
    """Return the car closest to the player if it's within 4 metres, else None."""
    best = None
    for car in cars:
        if distance(car, player) < 4:
            best = car
    return best


def input(key):
    global current_car                    # we want to CHANGE the variable outside this function
    if key == 'e':
        if current_car is None:           # on foot -> get in
            car = nearest_car()
            if car:
                current_car = car
                player.visible = False
        else:                             # in a car -> get out on the left side
            player.position = current_car.position - current_car.right * 2.5
            player.rotation_y = current_car.rotation_y
            current_car.speed = 0
            current_car = None
            player.visible = True


def update():
    if current_car:
        current_car.drive()
        target, back, height, tilt = current_car, 11, 5, 14
        speed_text.text = f'{abs(current_car.speed) * 3.6:.0f} km/h'     # an f-string puts values into text
        hint_text.text = 'Press E to get out' if abs(current_car.speed) < 2 else ''
    else:
        player.rotation_y += (held_keys['d'] - held_keys['a']) * 120 * time.dt
        speed = 10 if held_keys['shift'] else 5
        player.position += player.forward * (held_keys['w'] - held_keys['s']) * speed * time.dt
        target, back, height, tilt = player, 7, 3.5, 14
        speed_text.text = ''
        hint_text.text = 'Press E to get in' if nearest_car() else ''

    # Camera follows whatever we are controlling right now
    camera.position = target.position - target.forward * back + Vec3(0, height, 0)
    camera.rotation = Vec3(tilt, target.rotation_y, 0)


# ---------- Try these challenges ---------------------------------------
#  1. Add a 4th car to the list with your favourite colour.
#  2. Make a "sports car": give one car self.max_speed = 70.
#  3. Press H for a horn: in input(), if key == 'h': print('BEEP!')
#  4. Hard: make the camera move further back the faster you drive.

app.run()
