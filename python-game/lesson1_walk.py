# =====================================================================
#  NEON BY THE BAY - LESSON 1: a world and a player who can walk
# =====================================================================
#  Python ideas you will learn here:
#    - import         : borrowing code someone else wrote (the Ursina engine)
#    - variables      : names that hold values   (speed = 5)
#    - function       : a named block of code     (def update(): ...)
#    - if             : doing something only when a condition is true
#
#  Run it:   .venv\Scripts\python lesson1_walk.py
#  Controls: W/S walk forward/back, A/D turn, Shift to run, Esc to quit
# =====================================================================

from ursina import *          # "*" means: give me everything Ursina has

app = Ursina()                # creates the game window

# ---------- The world --------------------------------------------------
# An Entity is any object in the game. We give it a shape (model),
# a colour, a size (scale) and a place (position = x, y, z).
#   x = left/right, y = up/down, z = forward/back


Sky()                         # a ready-made sky

ground = Entity(model='cube', y=-0.5, scale=(200, 1, 200), color=color.hex('#86c47a'))   # grass
road = Entity(model='cube', y=0.01, scale=(12, 0.02, 200), color=color.hex('#3d3c46'))

# A few buildings so you can see yourself moving
Entity(model='cube', position=(15, 6, 20), scale=(10, 12, 10), color=color.hex('#ffb4a2'))
Entity(model='cube', position=(-15, 9, 40), scale=(10, 18, 10), color=color.hex('#b5d8ff'))
Entity(model='cube', position=(15, 4, 60), scale=(10, 8, 10), color=color.hex('#fff1b5'))

# ---------- The player -------------------------------------------------
# "player" is an invisible point we move around. The body and head are
# glued to it with parent=player, so when the player moves, they follow.
player = Entity(position=(0, 0, 0))
body = Entity(parent=player, model='cube', y=0.9, scale=(0.8, 1.2, 0.5), color=color.hex('#ff6b5b'))
legs = Entity(parent=player, model='cube', y=0.15, scale=(0.7, 0.3, 0.45), color=color.hex('#33415c'))
head = Entity(parent=player, model='sphere', y=1.8, scale=0.55, color=color.hex('#c98d6a'))

camera.fov = 80               # how wide the camera sees (in degrees, side to side)

walk_speed = 5                # a variable: change it and see what happens!
run_speed = 10
turn_speed = 120              # degrees per second


# ---------- The game loop ----------------------------------------------
# Ursina calls this function by itself about 60 times every second.
# time.dt is "delta time": how many seconds passed since the last frame.
# Multiplying by it makes movement smooth on fast AND slow computers.
def update():
    # Turning: held_keys['d'] is 1 while D is held down, otherwise 0
    player.rotation_y += (held_keys['d'] - held_keys['a']) * turn_speed * time.dt

    # Pick the speed: running or walking?
    if held_keys['shift']:
        speed = run_speed
    else:
        speed = walk_speed

    # Move forward (W) or backward (S) in the direction the player faces
    direction = held_keys['w'] - held_keys['s']
    player.position += player.forward * direction * speed * time.dt

    # Camera: stay behind and above the player, face the same way,
    # and tilt down a little (rotation_x) so we can see them
    camera.position = player.position - player.forward * 7 + Vec3(0, 3.5, 0)
    camera.rotation = Vec3(14, player.rotation_y, 0)


# ---------- Try these challenges ---------------------------------------
#  1. Change walk_speed to 3 and run_speed to 20. What changes?
#  2. Add another building with a different colour and height.
#  3. Make the player jump: if held_keys['space'] then raise player.y
#     (hint: you will also need to bring them back down!)

app.run()                     # start the game - this line must be last
