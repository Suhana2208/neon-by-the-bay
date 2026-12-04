"""
people.py - builds people with real proportions, faces, hair and clothes.

A Person is about 1.75 m tall and made of simple shapes glued together
with parent=... Legs and arms hang from "joints" (invisible pivots):
    hip -> knee      (the thigh hangs from the hip, the shin from the knee)
    shoulder -> elbow
so when someone walks or runs, the knees bend and the elbows bend too.

Everything hangs off self.body, so the whole body can lean forward when
running, while the Person itself can still be turned or knocked over.

Python ideas: classes, default arguments (gender=None), dictionaries
(look={...}), dict.get() with a fallback, random.choice, methods that
change the object (self.walk_animation, self.say).
"""
import math
import random

from ursina import Entity, Text, Vec3, clamp, color, destroy, time
from ursina.models.procedural.cone import Cone
from ursina.models.procedural.cylinder import Cylinder

SKIN_TONES = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#a0673e']
HAIR_COLOURS = ['#1b1b1b', '#3b2416', '#6b4423', '#c9a15a', '#b5523b']
SHIRT_COLOURS = ['#ff6b5b', '#1fb5a8', '#ffd23f', '#3a86ff', '#9b5de5', '#f15bb5', '#ffffff', '#2b2d42']
TROUSER_COLOURS = ['#33415c', '#2b2d42', '#5c4033', '#22333b']


def limb(parent, length, width, colour):
    """A round limb that hangs DOWN from its parent joint (from y=0 to y=-length)."""
    return Entity(parent=parent, model=Cylinder(8, start=-1), scale=(width, length, width), color=colour)


def gun_model(kind, **kwargs):
    """A small gun ('pistol', 'smg' or 'shotgun') made of boxes. The barrel points along -y."""
    black, wood = color.hex('#1b1b1f'), color.hex('#6b4423')
    length = {'pistol': 0.17, 'smg': 0.3, 'shotgun': 0.55}[kind]
    g = Entity(**kwargs)
    Entity(parent=g, model='cube', y=0.05 - length / 2, scale=(0.045, length, 0.06), color=black)          # barrel + body
    Entity(parent=g, model='cube', position=(0, 0.02, -0.06), scale=(0.035, 0.045, 0.1),
           color=wood if kind == 'shotgun' else black)                                                      # grip
    if kind == 'smg':
        Entity(parent=g, model='cube', position=(0, -0.09, -0.08), scale=(0.03, 0.045, 0.13), color=black)  # magazine
    if kind == 'shotgun':
        Entity(parent=g, model='cube', position=(0, 0.15, 0), scale=(0.05, 0.22, 0.07), color=wood)         # stock
    return g


class Person(Entity):
    def __init__(self, gender=None, position=(0, 0, 0), look=None, **kwargs):
        super().__init__(position=position, **kwargs)
        # If no gender is given, pick one at random
        self.gender = gender or random.choice(['male', 'female'])
        # look = a fixed appearance, e.g. {'skin': '#c68642', 'long_hair': True}. Missing parts are random.
        self.look = look or {}
        # things this person wears: {'shades': True, 'cap': '#ff6b5b', 'ice_cream': True}
        self.gear = {}
        self.walk_time = 0
        self.speech = None
        self.build()

    def build(self):
        L = self.look
        hex_ = color.hex
        skin = hex_(L.get('skin') or random.choice(SKIN_TONES))
        hair = hex_(L.get('hair') or random.choice(HAIR_COLOURS))
        shirt = hex_(L.get('shirt') or random.choice(SHIRT_COLOURS))
        trousers = hex_(L.get('trousers') or random.choice(TROUSER_COLOURS))
        dark = hex_('#222222')
        female = self.gender == 'female'
        skirt = L.get('skirt', female and random.random() < 0.5)

        self.body = Entity(parent=self)            # everything hangs off this, so the body can lean
        b = self.body

        # Legs: hip joint -> thigh, knee joint -> shin + shoe
        self.legs, self.knees = [], []
        leg_colour = skin if skirt else trousers
        for side in (-1, 1):
            hip = Entity(parent=b, position=(0.1 * side, 0.92, 0))
            limb(hip, 0.46, 0.16, leg_colour)
            knee = Entity(parent=hip, y=-0.46)
            limb(knee, 0.4, 0.11, leg_colour)
            Entity(parent=knee, model='cube', position=(0, -0.42, 0.05), scale=(0.11, 0.08, 0.26), color=dark)   # shoe
            self.legs.append(hip)
            self.knees.append(knee)

        Entity(parent=b, model=Cylinder(10), y=0.82, scale=(0.32, 0.2, 0.22), color=trousers)                   # hips
        if skirt:
            Entity(parent=b, model=Cone(12), y=0.66, scale=(0.5, 0.7, 0.4), color=trousers)
        # Chest: wider shoulders for men
        Entity(parent=b, model=Cylinder(10), y=1.0, scale=(0.38 if female else 0.46, 0.5, 0.28), color=shirt)

        # Arms: shoulder joint -> upper arm, elbow joint -> forearm + hand
        self.arms, self.elbows = [], []
        shoulder_x = 0.22 if female else 0.27
        for side in (-1, 1):
            Entity(parent=b, model='sphere', position=(shoulder_x * side, 1.43, 0), scale=0.16, color=shirt)
            shoulder = Entity(parent=b, position=(shoulder_x * side, 1.43, 0))
            limb(shoulder, 0.29, 0.11, shirt)
            elbow = Entity(parent=shoulder, y=-0.29)
            limb(elbow, 0.25, 0.085, skin)
            hand = Entity(parent=elbow, model='sphere', y=-0.28, scale=(0.09, 0.11, 0.08), color=skin)
            self.arms.append(shoulder)
            self.elbows.append(elbow)
        self.right_hand = hand

        # Neck, head and FACE. The face points forward (+z), the way the person walks.
        Entity(parent=b, model=Cylinder(8), y=1.48, scale=(0.1, 0.12, 0.1), color=skin)
        Entity(parent=b, model='sphere', y=1.68, scale=(0.21, 0.25, 0.23), color=skin)
        for side in (-1, 1):
            Entity(parent=b, model='sphere', position=(0.104 * side, 1.68, 0), scale=(0.04, 0.07, 0.05), color=skin)          # ear
            Entity(parent=b, model='sphere', position=(0.04 * side, 1.695, 0.098), scale=(0.044, 0.028, 0.024), color=color.white)
            Entity(parent=b, model='sphere', position=(0.04 * side, 1.695, 0.108), scale=0.018, color=dark)                   # pupil
            Entity(parent=b, model='cube', position=(0.042 * side, 1.722, 0.104), scale=(0.045, 0.009, 0.012), color=hair)  # eyebrow
        Entity(parent=b, model='sphere', position=(0, 1.668, 0.112), scale=(0.032, 0.056, 0.04), color=skin)                 # nose
        Entity(parent=b, model='cube', position=(0, 1.632, 0.103), scale=(0.042, 0.009, 0.012),
               color=hex_('#c0392b' if female else '#8e3b2f'))                                                             # mouth

        # Hair: a cap of hair on top, then long hair / a ponytail for women, maybe a beard for men
        Entity(parent=b, model='sphere', position=(0, 1.715, -0.018), scale=(0.224, 0.2, 0.23), color=hair)
        if female:
            if L.get('long_hair', random.random() < 0.5):
                Entity(parent=b, model='cube', position=(0, 1.56, -0.085), scale=(0.21, 0.34, 0.06), color=hair)
                for side in (-1, 1):
                    Entity(parent=b, model='cube', position=(0.1 * side, 1.61, -0.03), scale=(0.03, 0.24, 0.09), color=hair)
            else:
                Entity(parent=b, model='sphere', position=(0, 1.6, -0.14), scale=(0.1, 0.26, 0.1), color=hair)       # ponytail
        elif L.get('beard', random.random() < 0.25):
            Entity(parent=b, model='cube', position=(0, 1.6, 0.09), scale=(0.13, 0.05, 0.03), color=hair)

        # A police uniform: peaked cap with a gold badge, a badge on the chest, a belt with a radio
        if L.get('uniform'):
            navy, gold = hex_('#15203a'), hex_('#ffc83d')
            Entity(parent=b, model='sphere', position=(0, 1.75, -0.01), scale=(0.236, 0.144, 0.248), color=navy)
            Entity(parent=b, model='cube', position=(0, 1.745, 0.115), scale=(0.18, 0.018, 0.11), color=dark)
            Entity(parent=b, model='cube', position=(0, 1.79, 0.118), scale=(0.04, 0.035, 0.01), color=gold)
            Entity(parent=b, model='cube', position=(0.08, 1.36, 0.135), scale=(0.045, 0.055, 0.012), color=gold)
            Entity(parent=b, model=Cylinder(10), y=0.99, scale=(0.35, 0.06, 0.25), color=dark)
            Entity(parent=b, model='cube', position=(-0.13, 1.37, 0.12), scale=(0.05, 0.08, 0.04), color=dark)

        self.aiming = False           # True = the right arm points forward (holding a gun up)
        self.gun_model = None
        self.wear()

    def wear(self):
        """Put on the things in self.gear (sunglasses, a cap, an ice cream)."""
        for e in getattr(self, 'gear_parts', []):
            destroy(e)
        self.gear_parts = []
        b, g = self.body, self.gear
        if g.get('shades'):
            black = color.hex('#111111')
            for side in (-1, 1):
                self.gear_parts.append(Entity(parent=b, model='cube', position=(0.042 * side, 1.695, 0.118), scale=(0.062, 0.036, 0.014), color=black))
            self.gear_parts.append(Entity(parent=b, model='cube', position=(0, 1.707, 0.118), scale=(0.2, 0.012, 0.012), color=black))
        if g.get('cap'):
            cap = color.hex(g['cap'])
            self.gear_parts.append(Entity(parent=b, model='sphere', position=(0, 1.75, -0.01), scale=(0.236, 0.14, 0.248), color=cap))
            self.gear_parts.append(Entity(parent=b, model='cube', position=(0, 1.75, 0.115), scale=(0.17, 0.016, 0.11), color=cap))
        if g.get('ice_cream'):
            hand = self.right_hand
            self.gear_parts.append(Entity(parent=hand, model=Cone(8), position=(0, 0.6, 0.6), rotation_x=180, scale=(0.8, 1.3, 0.8), color=color.hex('#d9a45b')))
            self.gear_parts.append(Entity(parent=hand, model='sphere', position=(0, 0.75, 0.6), scale=0.9, color=color.hex('#ffb3c7')))

    def hold(self, gun=None):
        """Put a gun in the right hand ('pistol', 'smg' or 'shotgun'), or None for empty hands.
        The gun hangs off the elbow joint, so it moves with the forearm. Its barrel points
        down the forearm (-y): when the arm is raised, the barrel points forward."""
        if self.gun_model:
            destroy(self.gun_model)
            self.gun_model = None
        if gun:
            self.gun_model = gun_model(gun, parent=self.elbows[1], y=-0.27, z=0.02)

    def rebuild(self, gender, look=None):
        """Throw away the old body and build a new one (used to switch character)."""
        destroy(self.body)
        self.gender = gender
        if look is not None:
            self.look = look
        self.build()

    def walk_animation(self, speed):
        """Swing arms and legs. Call this every frame with how fast they move (metres per second).
        Faster = quicker steps, bigger swing, bent elbows and a forward lean."""
        speed = abs(speed)
        run = clamp((speed - 3.5) / 4, 0, 1)                # 0 = walking ... 1 = sprinting
        self.walk_time += (3.2 + speed * 1.3) * time.dt
        size = min(1, 0.38 + speed * 0.07) if speed > 0.1 else 0
        s, c = math.sin(self.walk_time) * size, math.cos(self.walk_time)
        deg = 57.3                                          # radians -> degrees
        self.legs[0].rotation_x, self.legs[1].rotation_x = s * deg, -s * deg
        self.arms[0].rotation_x, self.arms[1].rotation_x = -s * 0.9 * deg, s * 0.9 * deg   # opposite arm and leg
        self.knees[0].rotation_x = (max(0, -c) * 1.3 + 0.08) * size * (1 + run) * deg   # knee bends as the leg swings forward
        self.knees[1].rotation_x = (max(0, c) * 1.3 + 0.08) * size * (1 + run) * deg
        for e in self.elbows:
            e.rotation_x = -(0.2 + run * 1.1) * deg
        if self.aiming:                                     # right arm straight out in front
            self.arms[1].rotation_x = -83
            self.elbows[1].rotation_x = 0
        self.body.rotation_x = run * 0.2 * deg
        self.body.y = abs(math.sin(self.walk_time)) * (0.03 + run * 0.05) if size else 0

    def say(self, words, seconds=2.5, me=False):
        """Show a speech bubble above the head for a few seconds."""
        if self.speech:
            try:
                destroy(self.speech)
            except Exception:
                pass
        self.speech = Text(words, parent=self, y=2.1, origin=(0, 0), scale=7, billboard=True,
                           color=color.black, background=True)
        self.speech.background.color = color.hex('#ffd23f') if me else color.white
        destroy(self.speech, delay=seconds)
