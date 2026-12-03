"""
people.py - builds people with faces, hair and clothes, male or female.

A Person is made of simple shapes glued together with parent=...
Arms and legs hang from "joints" (invisible pivots at the shoulder and
hip) so they can swing when the person walks.

Python ideas: classes, default arguments (gender='male'),
random.choice, methods that change the object (self.walk_animation).
"""
import math
import random

from ursina import Entity, Vec3, color

SKIN_TONES = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#a0673e']
HAIR_COLOURS = ['#1b1b1b', '#3b2416', '#6b4423', '#c9a15a', '#b5523b']
SHIRT_COLOURS = ['#ff6b5b', '#1fb5a8', '#ffd23f', '#3a86ff', '#9b5de5', '#f15bb5', '#ffffff', '#2b2d42']
TROUSER_COLOURS = ['#33415c', '#2b2d42', '#5c4033', '#22333b']


def hex_colour(h):
    return color.hex(h)


class Person(Entity):
    def __init__(self, gender=None, position=(0, 0, 0), **kwargs):
        super().__init__(position=position, **kwargs)
        # If no gender is given, pick one at random
        self.gender = gender or random.choice(['male', 'female'])
        self.walk_time = 0
        self.parts = []
        self.build()

    def part(self, parent=None, **kwargs):
        """Make one body part and remember it, so rebuild() can remove it later."""
        e = Entity(parent=parent or self, **kwargs)
        self.parts.append(e)
        return e

    def build(self):
        skin = hex_colour(random.choice(SKIN_TONES))
        hair = hex_colour(random.choice(HAIR_COLOURS))
        shirt = hex_colour(random.choice(SHIRT_COLOURS))
        trousers = hex_colour(random.choice(TROUSER_COLOURS))
        female = self.gender == 'female'

        # Legs hang from hip joints so they can swing
        self.legs = []
        for side in (-1, 1):
            hip = self.part(position=(0.17 * side, 0.85, 0))
            self.part(parent=hip, model='cube', y=-0.42, scale=(0.24, 0.85, 0.26), color=trousers if not female else skin)
            self.part(parent=hip, model='cube', y=-0.82, z=0.05, scale=(0.26, 0.1, 0.36), color=color.hex('#222222'))  # shoe
            self.legs.append(hip)

        # Body: women get a narrower waist and a skirt, men a wider chest
        self.part(model='cube', y=1.25, scale=(0.62 if female else 0.72, 0.8, 0.38), color=shirt)
        if female:
            self.part(model='cube', y=0.82, scale=(0.7, 0.32, 0.46), color=trousers)       # skirt
        else:
            self.part(model='cube', y=0.88, scale=(0.66, 0.16, 0.36), color=trousers)      # belt area

        # Arms hang from shoulder joints
        self.arms = []
        for side in (-1, 1):
            shoulder = self.part(position=((0.38 if female else 0.45) * side, 1.6, 0))
            self.part(parent=shoulder, model='cube', y=-0.3, scale=(0.18, 0.62, 0.2), color=shirt)
            self.part(parent=shoulder, model='sphere', y=-0.66, scale=0.17, color=skin)    # hand
            self.arms.append(shoulder)

        # Head and FACE. The face points forward (+z), the way the person walks.
        self.part(model='cube', y=1.72, scale=(0.18, 0.12, 0.18), color=skin)             # neck
        self.part(model='sphere', y=2.0, scale=(0.5, 0.56, 0.5), color=skin)              # head
        for side in (-1, 1):
            self.part(model='sphere', position=(0.1 * side, 2.05, 0.21), scale=(0.1, 0.08, 0.04), color=color.white)
            self.part(model='sphere', position=(0.1 * side, 2.05, 0.235), scale=0.045, color=color.hex('#1b1b1b'))
            self.part(model='cube', position=(0.1 * side, 2.14, 0.22), scale=(0.12, 0.025, 0.02), color=hair)  # eyebrow
        self.part(model='cube', position=(0, 1.98, 0.25), scale=(0.05, 0.08, 0.06), color=skin)            # nose
        self.part(model='cube', position=(0, 1.86, 0.225), scale=(0.14, 0.03, 0.02),
                  color=color.hex('#c0392b' if female else '#8e3b2f'))                                    # mouth

        # Hair: short for men, long (with a ponytail or long back) for women
        self.part(model='sphere', y=2.12, z=-0.03, scale=(0.54, 0.4, 0.54), color=hair)
        if female:
            self.part(model='cube', position=(0, 1.85, -0.17), scale=(0.5, 0.6, 0.18), color=hair)     # long hair
            for side in (-1, 1):
                self.part(model='cube', position=(0.24 * side, 1.95, -0.02), scale=(0.06, 0.4, 0.3), color=hair)
        else:
            self.part(model='cube', position=(0, 2.0, -0.2), scale=(0.44, 0.25, 0.1), color=hair)

    def rebuild(self, gender):
        """Throw away the old body and build a new one (used to switch gender)."""
        from ursina import destroy
        for e in self.parts:
            destroy(e)
        self.parts = []
        self.gender = gender
        self.build()

    def walk_animation(self, speed):
        """Swing arms and legs. Call this every frame with how fast they move."""
        self.walk_time += speed * 0.035
        swing = math.sin(self.walk_time * 6) * min(1, abs(speed) / 4) * 35
        self.legs[0].rotation_x, self.legs[1].rotation_x = swing, -swing
        self.arms[0].rotation_x, self.arms[1].rotation_x = -swing, swing
