"""
sound_maker.py - makes every sound in the game out of pure maths.

No sound files are downloaded: a sound is just a long list of numbers
between -1 and 1 (a "wave"). We build waves with math.sin(), mix them
together and save them as .wav files in the sounds/ folder.

Python ideas in here: modules (other files can `import sound_maker`),
the math and wave libraries, list comprehensions, dictionaries.

Run it by itself to (re)make all sounds:   .venv\\Scripts\\python sound_maker.py
"""
import math
import os
import random
import struct
import wave

RATE = 22050                      # samples per second (how detailed the sound is)
FOLDER = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sounds')


# ---------- tiny building blocks ----------------------------------------
def note_freq(midi):
    """Turn a piano key number (60 = middle C) into a frequency in Hz."""
    return 440 * 2 ** ((midi - 69) / 12)


def tone(freq, seconds, shape='sine', volume=0.5, slide_to=None, decay=6):
    """One note. shape is 'sine', 'square', 'saw' or 'triangle'. It fades out (decay)."""
    out, phase = [], 0.0
    n = int(seconds * RATE)
    for i in range(n):
        f = freq if slide_to is None else freq + (slide_to - freq) * i / n
        phase += f / RATE
        p = phase % 1
        if shape == 'sine':
            v = math.sin(2 * math.pi * p)
        elif shape == 'square':
            v = 1 if p < 0.5 else -1
        elif shape == 'saw':
            v = 2 * p - 1
        else:
            v = 4 * abs(p - 0.5) - 1
        fade = math.exp(-decay * i / RATE)            # gets quieter over time
        attack = min(1, i / (0.005 * RATE))           # no click at the start
        out.append(v * volume * fade * attack)
    return out


def noise(seconds, volume=0.5, decay=20, bright=False):
    """Random hiss: drums, crashes. bright=True keeps only the sharp part (hi-hats)."""
    out, last = [], 0.0
    for i in range(int(seconds * RATE)):
        r = random.uniform(-1, 1)
        v = r - last if bright else r                 # difference = high frequencies only
        last = r
        out.append(v * volume * math.exp(-decay * i / RATE))
    return out


def mix_into(track, sound, start_seconds):
    """Add a sound into a longer track starting at a time (in seconds)."""
    start = int(start_seconds * RATE)
    for i, v in enumerate(sound):
        if start + i < len(track):
            track[start + i] += v


def save(name, samples):
    os.makedirs(FOLDER, exist_ok=True)
    peak = max(1.0, max(abs(s) for s in samples))     # never louder than 100%
    with wave.open(os.path.join(FOLDER, name + '.wav'), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b''.join(struct.pack('<h', int(s / peak * 32000)) for s in samples))


# ---------- sound effects ------------------------------------------------
def make_effects():
    save('coin', tone(988, 0.08, 'square', 0.3, decay=2) + tone(1319, 0.25, 'square', 0.3, decay=8))

    jingle = [0.0] * int(0.9 * RATE)
    for k, f in enumerate([784, 988, 1175, 1568]):
        mix_into(jingle, tone(f, 0.4, 'square', 0.25, decay=7), k * 0.1)
    save('delivered', jingle)

    crash = noise(0.5, 0.8, decay=7)
    mix_into(crash, tone(110, 0.4, 'sine', 0.9, slide_to=40, decay=8), 0)
    save('crash', crash)

    horn = [a + b for a, b in zip(tone(370, 0.5, 'square', 0.25, decay=1), tone(466, 0.5, 'square', 0.25, decay=1))]
    save('horn', horn)

    save('door', noise(0.08, 0.6, decay=40) + tone(160, 0.1, 'square', 0.2, decay=30))
    save('scream', tone(900, 0.5, 'saw', 0.25, slide_to=1300, decay=3))

    # Engine: exactly 20 cycles of a buzzy wave at 80 Hz loops with no click.
    # The game changes its pitch to sound like revving.
    engine = []
    for i in range(int(RATE / 4)):
        p = (i * 80 / RATE) % 1
        engine.append(0.35 * (2 * p - 1) + 0.25 * math.sin(2 * math.pi * p * 2))
    save('engine', engine)


def make_police_and_shop():
    """Lesson 5 sounds: the police whoop, a siren that loops, and a cash register."""
    whoop = []
    for k in range(2):                                 # "whoop whoop": slide up, then down, twice
        whoop += tone(450, 0.3, 'square', 0.25, slide_to=1300, decay=1) + tone(1300, 0.28, 'square', 0.25, slide_to=450, decay=2)
    save('whoop', whoop)
    save('siren', tone(720, 0.5, 'square', 0.18, decay=0) + tone(960, 0.5, 'square', 0.18, decay=0))   # hi-lo, loops
    till = tone(1568, 0.08, 'square', 0.25, decay=2) + tone(2093, 0.3, 'square', 0.25, decay=8)
    mix_into(till, noise(0.12, 0.2, decay=30, bright=True), 0.02)
    save('till', till)


def make_guns():
    """Lesson 6 sounds: three gunshots, reloading, an empty click, getting hurt, picking things up."""
    for name, bang, thump, length in [('shot_pistol', 0.5, 150, 0.16), ('shot_smg', 0.35, 220, 0.09), ('shot_shotgun', 0.75, 90, 0.4)]:
        shot = noise(length, bang, decay=14 / length)                  # the crack
        mix_into(shot, tone(thump, length, 'square', 0.3, slide_to=thump / 3, decay=12), 0)   # the boom
        save(name, shot)
    reload = tone(900, 0.04, 'square', 0.2, decay=20) + [0] * int(0.3 * RATE) + tone(600, 0.05, 'square', 0.25, decay=20)
    mix_into(reload, noise(0.06, 0.3, decay=60, bright=True), 0.03)     # magazine out ...
    mix_into(reload, noise(0.07, 0.4, decay=50, bright=True), 0.37)     # ... and back in
    save('reload', reload)
    save('click', tone(1800, 0.03, 'square', 0.2, decay=60))
    save('hurt', tone(220, 0.15, 'saw', 0.4, slide_to=120, decay=10))
    save('pickup', tone(523, 0.06, 'square', 0.2, decay=4) + tone(784, 0.06, 'square', 0.2, decay=4) + tone(1047, 0.15, 'square', 0.2))


# Real spoken words can't be made with sine waves, so we ask Windows' built-in
# speech engine to say them into .wav files. On other computers this is skipped.
VOICES = {'voice_busted': 'Busted!', 'voice_stop': 'Police! Stop right there!', 'voice_wasted': 'Wasted.',
          'voice_freeze': 'Freeze! Drop the weapon!', 'voice_level': 'Level up!'}


def make_voices():
    import subprocess
    if os.name != 'nt':
        return
    os.makedirs(FOLDER, exist_ok=True)
    lines = ['Add-Type -AssemblyName System.Speech',
             '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer']
    for name, words in VOICES.items():
        path = os.path.join(FOLDER, name + '.wav').replace("'", "''")
        lines += [f"$s.SetOutputToWaveFile('{path}')", f"$s.Speak('{words}')"]
    lines.append('$s.Dispose()')
    try:
        subprocess.run(['powershell', '-NoProfile', '-Command', '; '.join(lines)], timeout=60,
                       capture_output=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except Exception as problem:
        print('Could not record the police voice:', problem)


# ---------- radio stations ---------------------------------------------
# Each station is a little "recipe" (a dictionary). Change the numbers to
# write your own music! Chords are 4 bars: root note + chord shape.
STATIONS = {
    'sunset_fm': dict(title='Sunset FM 88.3', bpm=100, roots=[57, 53, 48, 55],
                      shapes=[[0, 3, 7], [0, 4, 7], [0, 4, 7], [0, 4, 7]],
                      kick=[0, 4, 8, 12], snare=[4, 12], hat=[2, 6, 10, 14],
                      bass=[0, 2, 4, 6, 8, 10, 12, 14], lead='arp'),
    'bay_bounce': dict(title='Bay Bounce 101.7', bpm=88, roots=[50, 46, 43, 45],
                       shapes=[[0, 3, 7], [0, 4, 7], [0, 3, 7], [0, 4, 7]],
                       kick=[0, 3, 10], snare=[4, 12], hat=[0, 2, 4, 6, 8, 10, 12, 14, 15],
                       bass=[0, 3, 10], lead='stab'),
    'low_tide': dict(title='Low Tide 94.1', bpm=74, roots=[53, 52, 50, 48],
                     shapes=[[0, 4, 7, 11], [0, 3, 7, 10], [0, 3, 7, 10], [0, 4, 7, 11]],
                     kick=[0, 9], snare=[4, 12], hat=[0, 4, 8, 12],
                     bass=[0, 8], lead='melody'),
}


def make_station(name, s, repeats=2):
    random.seed(name)                                  # same music every time you build it
    step = 60 / s['bpm'] / 4                           # one 16th note, in seconds
    bars = 4 * repeats
    track = [0.0] * int(bars * 16 * step * RATE + RATE)
    for bar in range(bars):
        root, shape = s['roots'][bar % 4], s['shapes'][bar % 4]
        for i in range(16):
            t = (bar * 16 + i) * step
            if i in s['kick']:
                mix_into(track, tone(150, 0.25, 'sine', 0.9, slide_to=45, decay=12), t)
            if i in s['snare']:
                mix_into(track, noise(0.15, 0.35, decay=25), t)
            if i in s['hat']:
                mix_into(track, noise(0.04, 0.15, decay=90, bright=True), t)
            if i in s['bass']:
                mix_into(track, tone(note_freq(root - 12), step * 2, 'saw', 0.22, decay=4), t)
            if i == 0:                                 # a soft chord at the start of each bar
                for n in shape:
                    mix_into(track, tone(note_freq(root + 12 + n), step * 15, 'triangle', 0.09, decay=0.8), t)
            if s['lead'] == 'arp':
                mix_into(track, tone(note_freq(root + 24 + shape[i % 3]), step, 'square', 0.05, decay=14), t)
            elif s['lead'] == 'stab' and i in (6, 14):
                for n in shape:
                    mix_into(track, tone(note_freq(root + 12 + n), step, 'square', 0.05, decay=18), t)
            elif s['lead'] == 'melody' and i % 4 == 2 and random.random() < 0.6:
                n = random.choice([0, 2, 4, 7, 9])
                mix_into(track, tone(note_freq(root + 24 + n), step * 3, 'sine', 0.12, decay=3), t)
    save(name, track[:int(bars * 16 * step * RATE)])


def make_all(force=False):
    """Make any sound that doesn't exist yet. The radio takes a few seconds the first time."""
    if force or not os.path.exists(os.path.join(FOLDER, 'engine.wav')):
        make_effects()
    if force or not os.path.exists(os.path.join(FOLDER, 'whoop.wav')):
        make_police_and_shop()
    if force or not os.path.exists(os.path.join(FOLDER, 'shot_pistol.wav')):
        make_guns()
    if force or not os.path.exists(os.path.join(FOLDER, 'voice_level.wav')):
        make_voices()
    for name, recipe in STATIONS.items():
        if force or not os.path.exists(os.path.join(FOLDER, name + '.wav')):
            print(f'Recording radio station {recipe["title"]} (first time only)...')
            make_station(name, recipe)


if __name__ == '__main__':          # only runs when you start THIS file directly
    make_all(force=True)
    print('All sounds saved in', FOLDER)
