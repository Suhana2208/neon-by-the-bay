"""Runs a lesson for a few seconds with keys held, saves a screenshot, then quits.

Usage: python tools/smoke_test.py lesson1_walk.py out.png [w] [shift] [@e] ...
  plain names are held down the whole time; @name is pressed once after 1 second.
"""
import sys

import ursina
from direct.showbase.ShowBase import ShowBase
from panda3d.core import Filename
from ursina import application, held_keys, invoke

script, shot, *keys = sys.argv[1:]
_orig_run = ShowBase.run


def _run(self, *a, **k):
    def press(name):
        for f in [getattr(sys.modules['__main__'], 'input', None), *[getattr(e, 'input', None) for e in ursina.scene.entities]]:
            if callable(f):
                try:
                    f(name)
                except TypeError:
                    pass

    for key in keys:
        if key.startswith('@'):
            invoke(press, key[1:], delay=1)
        else:
            held_keys[key] = 1
    invoke(lambda: self.win.saveScreenshot(Filename.fromOsSpecific(shot)), delay=4)
    invoke(lambda: print('SMOKE_OK', flush=True), delay=4.2)
    invoke(application.quit, delay=4.5)
    _orig_run(self, *a, **k)


ShowBase.run = _run
sys.argv = [script]
# Ursina reads update()/input() from the __main__ module it imported at startup
# (this file), so run the lesson inside this module's own namespace.
import os
script = os.path.abspath(script)
sys.path.insert(0, os.path.dirname(script))   # so the lesson can import its own modules
globals()['__file__'] = script
exec(compile(open(script, encoding='utf-8').read(), script, 'exec'), globals())
