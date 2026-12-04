# Neon by the Bay

A small open-world game about a sunny beach city: drive, run delivery jobs, grab cash and listen to the car radio.
It comes in two versions:

| Version | Where it runs | Folder |
|---|---|---|
| **Python game** (the learning course) | On your PC, in a window | the `lesson*.py` files |
| **Browser game** (the finished demo) | In any web browser, nothing to install | [`docs/index.html`](docs/index.html) |

## Quick start (Windows)

- Double-click **`Play in browser.bat`** for the browser game.
- Double-click **`Play Python game.bat`** for the Python game (lesson 4). The first time, it sets Python up by itself.

## Play in the browser

- **Right now:** open `docs/index.html` (double-click it) in Chrome or Edge.
- **As a link anyone can open:** turn on GitHub Pages (see "Put it on GitHub" below). The link will look like
  `https://YOUR-USERNAME.github.io/neon-by-the-bay/`

The Python lessons can't run in a browser: Python games run on your computer.

---

## Learn Python by building it

### 1. Setup (one time)

You need **Python 3.10 or newer** ([python.org/downloads](https://www.python.org/downloads/)).
Open PowerShell in this folder and run:

```powershell
python -m venv .venv
```

```powershell
.venv\Scripts\python -m pip install -r requirements.txt
```

`.venv` is a private box for this project's libraries. The game engine is [Ursina](https://www.ursinaengine.org/),
a beginner-friendly 3D library for Python.

### 2. Run a lesson

```powershell
.venv\Scripts\python lesson4_alive.py
```

Press **Esc** or the red X to close the game window.

| Lesson | What you build | Python you learn |
|---|---|---|
| `lesson1_walk.py` | A street and a player who walks and runs | `import`, variables, functions, `if`, the game loop |
| `lesson2_car.py` | Cars you get into and drive, a speedometer | classes, `self`, methods, lists, `for` loops, f-strings |
| `lesson3_city.py` | A random city, crashes, cash, a timed delivery job | `range()`, `random`, return values, mission state, timers |
| `lesson4_alive.py` | Traffic that drives itself, people with faces (men and women) who walk, run from danger and fall over, sound effects, an engine that revs, a 3-station car radio | your own modules, game AI, state machines, angles with `atan2`, inheritance, sound |
| `lesson5_shops.py` | Choose Maya or Leo, realistic buildings with shop doors, walk into shops and buy things, people who step aside and talk, police with a siren who shout and say "Busted!" | textures drawn with PIL, `combine()`, Buttons and menus, more AI states, teleporting |
| `lesson6_guns.py` | Pick up pistols, SMGs and shotguns, shoot, reload and switch guns; health, body armour and WASTED; police officers jump out of cars to arrest you or shoot back; play Officer Sam Cruz in uniform | a dictionary of guns, shooting as a ray, auto-aim with `atan2`, timers, a new `Officer(Person)` AI class |
| `lesson7_graphics.py` | The same game made to look real: sunlight with soft shadows, a cloudy sky, haze, textured roads, paving, brick and glass buildings, shop windows full of goods, striped awnings, curved palm trees and leafy trees, zebra crossings, traffic lights, benches, a beach and the sea, rounded shiny cars, smooth people. Ram cars hard and they fly off; play missions through 3 levels (deliver, buy, race, send cars flying, escape the police) | a **shader** (a tiny program on the graphics card), building shapes from numbers, gluing many shapes into one mesh, measuring and fixing slow code, simple physics (gravity, bounces), levels as a list of dictionaries |

Lesson 4 uses two helper modules:

- `people.py` builds people out of shapes: face, eyes, eyebrows, nose, mouth, hair, and clothes for each gender, plus a walking animation.
- `sound_maker.py` makes **every sound and all the radio music with maths** (sine waves), so nothing is downloaded
  and nothing is copyrighted. It writes the `.wav` files into `sounds/` the first time you run lesson 4.

Lesson 7 adds three more, still with nothing downloaded:

- `shapes.py` builds 3D shapes (boxes, balls, tubes, outlines spun round or pushed out) and glues many into one mesh.
- `city_shader.py` is the lighting: sun, shadows, sky light, haze and shiny paint, worked out for every pixel.
- `city_graphics.py` draws every texture with PIL and builds the sky, palm trees, street trees, street furniture and cars.

**Lesson 4 controls:** W/S/A/D move · Shift run · E get in or out (or carjack a moving car) · Space handbrake ·
R radio station · H horn · G switch between male and female (on foot) · M mute

### 3. How to study each lesson

1. **Run it first** and play for a minute.
2. **Read it top to bottom.** The comments explain each part.
3. **Break it on purpose.** Change a number, run it again, see what happens.
4. **Do the challenges** at the bottom of each file.
5. If you see a red error, read the **last line** first. It says what's wrong and on which line.

### 4. What's next (AI and machine learning)

Lesson 4 already uses **game AI**: rules and states that make traffic and people act on their own.
The next lessons go further:

- **Lesson 8:** smarter police using **pathfinding** (the A* algorithm)
- **Lesson 9:** **machine learning**: a small neural network learns to drive a car around the city by itself
  (neuroevolution, which trains by trial and error, generation after generation)
- **Lesson 10:** saving your game to a file (`json`)
- **Lesson 11:** turning the game into a `.exe` to share with friends

---

## Put it on GitHub

1. On [github.com/new](https://github.com/new), create a repository called **`neon-by-the-bay`**.
   Leave "Add a README" **unticked** (this project already has one).
2. In PowerShell, in this folder, connect it and upload (replace `YOUR-USERNAME`):

```powershell
git remote add origin https://github.com/YOUR-USERNAME/neon-by-the-bay.git
```

```powershell
git push -u origin main
```

3. **Browser link:** on GitHub open **Settings → Pages**, set *Source* to **Deploy from a branch**,
   pick **main** and the **/docs** folder, then **Save**. After a minute your game is live at
   `https://YOUR-USERNAME.github.io/neon-by-the-bay/`.

**Renaming later is fine:** in the repository's **Settings → General → Repository name**. GitHub redirects the old
address to the new one. Then update your PC with
`git remote set-url origin https://github.com/YOUR-USERNAME/NEW-NAME.git`.

## For the curious

`tools/smoke_test.py` runs a lesson for a few seconds with keys "held down", saves a screenshot and closes.
It was used to check that every lesson works.
