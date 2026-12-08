"""
people.py - builds people with real proportions, faces, hair and clothes.

A Person is about 1.75 m tall. Smooth shapes (a chest spun from an outline,
round limbs, a face with eyes, lips and eyebrows, hair) are glued together
with shapes.py, so each body part is ONE mesh: a whole person is just 9
meshes, which is fast to draw. Legs and arms hang from "joints" (invisible pivots):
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

from ursina import Entity, Text, clamp, color, destroy, time
from ursina.models.procedural.cone import Cone

from shapes import Shape, box, cylinder, lathe, sphere

SKIN_TONES = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#a0673e']
HAIR_COLOURS = ['#1b1b1b', '#3b2416', '#6b4423', '#c9a15a', '#b5523b']
SHIRT_COLOURS = ['#ff6b5b', '#1fb5a8', '#ffd23f', '#3a86ff', '#9b5de5', '#f15bb5', '#ffffff', '#2b2d42']
TROUSER_COLOURS = ['#33415c', '#2b2d42', '#5c4033', '#22333b']
SHOE_COLOURS = ['#f4f4f0', '#1b1b1b', '#8a5a3a', '#d7263d', '#3a86ff', '#555a60']
EYE_COLOURS = ['#4a2e1a', '#2b1a10', '#3a6ea5', '#4f7a3a', '#6b4a2a']

# The chest is a side outline (radius, height) spun round, like a pot on a potter's wheel,
# then squashed front-to-back. Wider shoulders for men, a waist for women.
TORSO = {
    'female': lathe([(0.16, 0.94), (0.17, 1.0), (0.155, 1.06), (0.13, 1.13), (0.14, 1.22), (0.17, 1.31),
                     (0.18, 1.39), (0.17, 1.45), (0.1, 1.5), (0.05, 1.52)], seg=18, z_scale=0.62),
    'male': lathe([(0.155, 0.94), (0.16, 1.0), (0.155, 1.08), (0.155, 1.16), (0.17, 1.25), (0.205, 1.35),
                   (0.22, 1.42), (0.19, 1.47), (0.1, 1.51), (0.05, 1.53)], seg=18, z_scale=0.62),
}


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
        skin = L.get('skin') or random.choice(SKIN_TONES)
        hair = L.get('hair') or random.choice(HAIR_COLOURS)
        shirt = L.get('shirt') or random.choice(SHIRT_COLOURS)
        trousers = L.get('trousers') or random.choice(TROUSER_COLOURS)
        uniform = L.get('uniform', False)
        female = self.gender == 'female'
        skirt = L.get('skirt', female and random.random() < 0.45)
        long_sleeves = uniform or random.random() < 0.4
        shoe = '#111111' if uniform else random.choice(SHOE_COLOURS)
        iris = random.choice(EYE_COLOURS)
        dark = '#1b1b1b'
        if uniform:
            style = 'buzz'
        elif female:
            style = {True: 'long', False: random.choice(['pony', 'bun'])}.get(L.get('long_hair'), random.choice(['long', 'long', 'pony', 'bun', 'curly']))
        else:
            style = random.choice(['short', 'short', 'buzz', 'curly', 'bald'])

        self.body = Entity(parent=self)            # everything hangs off this, so the body can lean
        b = self.body
        ball, small = sphere(1, seg=12, rings=8), sphere(1, seg=8, rings=6)

        # Everything that doesn't swing is glued into ONE shape: hips, chest, head, face, hair
        B = Shape()
        B.add(ball, trousers, pos=(0, 0.96, 0), scale=(0.175 if female else 0.165, 0.11, 0.115))               # hips
        B.add(TORSO['female' if female else 'male'], shirt)                                                   # chest
        if female:
            for side in (-1, 1):
                B.add(small, shirt, pos=(0.062 * side, 1.31, 0.062), scale=(0.062, 0.056, 0.05))
        if skirt:
            B.add(cylinder(0.165, 0.28, 0.42, seg=14, caps=False, hang=True), trousers, pos=(0, 1.03, 0), scale=(1, 1, 0.78))
        else:
            B.add(cylinder(0.158, 0.158, 0.045, seg=14, hang=True), dark if uniform else random.choice(['#3a2a1e', '#1b1b1b', '#5a4030']),
                  pos=(0, 1.0, 0), scale=(1, 1, 0.66))                                                          # belt
        B.add(cylinder(0.072, 0.072, 0.04, seg=12, hang=True), shirt, pos=(0, 1.52, 0), scale=(1, 1, 0.9))     # collar
        B.add(cylinder(0.047, 0.055, 0.12, seg=10, hang=True), skin, pos=(0, 1.6, 0))                         # neck
        B.add(sphere(1, seg=16, rings=10), skin, pos=(0, 1.685, 0), scale=(0.1, 0.122, 0.112))                # head
        B.add(ball, skin, pos=(0, 1.627, 0.014), scale=(0.08, 0.062, 0.088))                                  # jaw
        for side in (-1, 1):
            B.add(small, skin, pos=(0.1 * side, 1.68, -0.005), scale=(0.02, 0.034, 0.024))                    # ears
            B.add(small, '#f8f6f2', pos=(0.038 * side, 1.695, 0.096), scale=(0.022, 0.014, 0.012))            # eyes
            B.add(small, iris, pos=(0.038 * side, 1.695, 0.105), scale=(0.01, 0.01, 0.006))
            B.add(box(0.044, 0.009, 0.012), hair, pos=(0.04 * side, 1.722, 0.104))                            # eyebrows
        B.add(small, skin, pos=(0, 1.665, 0.108), scale=(0.016, 0.03, 0.024))                                 # nose
        B.add(small, '#b0434a' if female else '#9a5a4e', pos=(0, 1.632, 0.1), scale=(0.025, 0.008, 0.012))    # lips
        if style == 'buzz':
            B.add(ball, hair, pos=(0, 1.712, -0.016), scale=(0.104, 0.098, 0.112))
        elif style != 'bald':
            B.add(ball, hair, pos=(0, 1.715, -0.02), scale=(0.11, 0.1, 0.113))
        if style == 'short':
            B.add(ball, hair, pos=(0, 1.665, -0.045), scale=(0.1, 0.08, 0.085))
        if style == 'long':
            B.add(ball, hair, pos=(0, 1.56, -0.07), scale=(0.112, 0.2, 0.06))
            for side in (-1, 1):
                B.add(ball, hair, pos=(0.095 * side, 1.6, -0.01), scale=(0.032, 0.13, 0.06))
        if style == 'pony':
            B.add(ball, hair, pos=(0, 1.6, -0.135), scale=(0.045, 0.12, 0.045))
        if style == 'bun':
            B.add(ball, hair, pos=(0, 1.755, -0.095), scale=0.055)
        if style == 'curly':
            for k in range(9):
                a = k * 0.7
                B.add(small, hair, pos=(math.cos(a) * 0.08, 1.73 + math.sin(k) * 0.03, math.sin(a) * 0.08 - 0.02), scale=0.05)
        if not female and L.get('beard', random.random() < 0.25):
            B.add(ball, hair, pos=(0, 1.605, 0.03), scale=(0.086, 0.05, 0.075))
        if uniform:     # peaked cap with a gold badge, a badge on the chest, a radio, a holster
            navy, gold = '#15203a', '#ffc83d'
            B.add(ball, navy, pos=(0, 1.75, -0.01), scale=(0.118, 0.072, 0.124))
            B.add(box(0.18, 0.018, 0.11), dark, pos=(0, 1.745, 0.115))
            B.add(box(0.04, 0.035, 0.01), gold, pos=(0, 1.79, 0.118))
            B.add(box(0.045, 0.055, 0.012), gold, pos=(0.08, 1.37, 0.135))
            B.add(box(0.05, 0.08, 0.04), dark, pos=(-0.13, 1.4, 0.12))
            B.add(box(0.06, 0.14, 0.08), dark, pos=(0.17, 0.98, 0.02))
        shoulder_x = 0.2 if female else 0.235
        for side in (-1, 1):
            B.add(ball, shirt, pos=(shoulder_x * side, 1.42, 0), scale=0.062)                  # shoulders
        Entity(parent=b, model=B.mesh())

        # Legs: hip joint -> thigh, knee joint -> shin + shoe. Each part is one shape.
        self.legs, self.knees = [], []
        leg_colour = skin if skirt else trousers
        sole = '#dedad2' if shoe == '#f4f4f0' else '#f0ede6'
        for side in (-1, 1):
            hip = Entity(parent=b, position=(0.095 * side, 0.92, 0))
            T = Shape()
            T.add(ball, leg_colour, scale=0.085)
            T.add(cylinder(0.086, 0.064, 0.46, seg=12, caps=False, hang=True), leg_colour)
            T.add(ball, leg_colour, pos=(0, -0.46, 0), scale=0.064)
            Entity(parent=hip, model=T.mesh())
            knee = Entity(parent=hip, y=-0.46)
            S = Shape()
            S.add(cylinder(0.062, 0.044, 0.4, seg=12, caps=False, hang=True), leg_colour)
            S.add(small, skin, pos=(0, -0.4, 0), scale=0.044)
            S.add(ball, shoe, pos=(0, -0.425, 0.045), scale=(0.056, 0.048, 0.13))
            S.add(box(0.105, 0.026, 0.26), sole, pos=(0, -0.462, 0.045))
            Entity(parent=knee, model=S.mesh())
            self.legs.append(hip)
            self.knees.append(knee)

        # Arms: shoulder joint -> upper arm, elbow joint -> forearm + hand
        self.arms, self.elbows = [], []
        for side in (-1, 1):
            shoulder = Entity(parent=b, position=(shoulder_x * side, 1.42, 0))
            U = Shape()
            if long_sleeves:
                U.add(cylinder(0.056, 0.046, 0.29, seg=10, caps=False, hang=True), shirt)
            else:
                U.add(cylinder(0.06, 0.054, 0.15, seg=10, hang=True), shirt)
                U.add(cylinder(0.048, 0.042, 0.29, seg=10, caps=False, hang=True), skin)
            U.add(small, shirt if long_sleeves else skin, pos=(0, -0.29, 0), scale=0.044)
            Entity(parent=shoulder, model=U.mesh())
            elbow = Entity(parent=shoulder, y=-0.29)
            F = Shape()
            F.add(cylinder(0.043, 0.033, 0.25, seg=10, caps=False, hang=True), shirt if long_sleeves else skin)
            F.add(small, skin, pos=(0, -0.29, 0.005), scale=(0.026, 0.052, 0.04))                               # hand
            F.add(small, skin, pos=(-0.022 * side, -0.27, 0.03), scale=(0.013, 0.028, 0.013))                   # thumb
            Entity(parent=elbow, model=F.mesh())
            self.arms.append(shoulder)
            self.elbows.append(elbow)
        # an invisible marker where the right hand is: things you hold (an ice cream) hang off it
        self.right_hand = Entity(parent=self.elbows[1], y=-0.28, scale=(0.09, 0.11, 0.08))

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
        self.speech.background.unlit = True
        destroy(self.speech, delay=seconds)
