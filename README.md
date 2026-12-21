# Neon by the Bay

A small open-world game about a sunny beach city: drive, run delivery jobs, grab cash and listen to the car radio.
It comes in two versions, kept together in this one project:

| Version | Where it runs | Language | Folder |
|---|---|---|---|
| **Browser game** (play from a link, multiplayer, bots) | In any web browser, nothing to install | TypeScript + three.js | [`frontend/`](frontend/) (the finished page is built into [`docs/index.html`](docs/index.html)) |
| **Python game** (the learning course) | On your PC, in a window | Python + Ursina | [`python-game/`](python-game/) |
| **Game server** (multiplayer and AI shopkeepers; logins and saves next) | On your PC or online | Python + FastAPI | [`backend/`](backend/) |

**Play online:** https://suhana2208.github.io/neon-by-the-bay/ (add `?room=anyword` to the link for a private town with your friends)

## Quick start (Windows)

- Double-click **`Play in browser.bat`** for the browser game.
- Double-click **`Play Python game.bat`** for the Python game (lesson 7). The first time, it sets Python up by itself.

## Play in the browser

- **Right now:** open `docs/index.html` (double-click it) in Chrome or Edge.
- **As a link anyone can open:** turn on GitHub Pages (see "Put it on GitHub" below). The link will look like
  `https://YOUR-USERNAME.github.io/neon-by-the-bay/`

The Python lessons can't run in a browser: Python games run on your computer.

---

## The browser game in TypeScript

The browser game's code is in `frontend/src/`, written in **TypeScript** (JavaScript with types, so many mistakes
show up before the game even runs). **Vite** turns it into one small, fast page at `docs/index.html`, which is what
GitHub Pages shows at the link above.

| File | What's in it |
|---|---|
| `src/main.ts` | Starts the game |
| `src/game.ts` | The game itself (being moved into smaller typed files, piece by piece) |
| `src/util.ts` | Small helpers: random numbers, angles, finding things on the page |
| `src/world/constants.ts` | The size of the town: blocks, roads, the grid |
| `src/net/room.ts` | What "playing together" looks like to the game (shared by the ways below) |
| `src/net/serverRoom.ts` | Playing together through our own Python game server |
| `src/net/mqttRoom.ts` | Playing together through a free public message server (used when our server isn't set up or can't be reached) |
| `src/audio/audio.ts` | Every sound: effects, car engine, police siren and the 3 radio stations, all made with maths |
| `src/data/vehicles.ts` | Cars, trucks, buses, motorbikes, bicycles: speed, steering, size, toughness |
| `src/data/heroes.ts` | Maya, Leo and Sam |
| `src/data/guns.ts` | Pistol, SMG, shotgun |
| `src/data/shops.ts` | The 9 shops, all 32 items with prices, and what each shop sells where |
| `src/data/missions.ts` | The 3 levels and their missions |
| `src/data/progress.ts` | Ranks and achievements |
| `src/data/extras.ts` | Cars for sale, upgrades, businesses, daily challenges (change the prices here) |
| `src/play/extras.ts` | The phone (Tab): street races, taxi, garage, businesses, combos, nitro, daily challenges, street events |
| `src/play/versus.ts` | Playing against each other: delivery battle, superpowers, bumping, stealing cars |
| `src/gfx/post.ts` | The camera look: soft contact shadows, reflections on wet roads, sun rays, glow, motion blur, film colours |
| `src/gfx/materials.ts` | Real-looking rooms behind windows, wet roads, street-lamp light, cloth |
| `src/gfx/cars.ts` | Car bodies made with maths: saloon, hatchback, 4x4, sports car |
| `src/gfx/effects.ts` | Smoke, sparks, fire, rain, skid marks |
| `src/shop/talk.ts` | Talking to the shopkeeper at the counter (and the Buy button for what they offer) |
| `src/style.css` | How the buttons, menus and HUD look |

You need [Node.js](https://nodejs.org/) (version 20 or newer). In PowerShell:

```powershell
cd frontend
```

```powershell
npm install
```

```powershell
npm run dev
```

Then open http://localhost:5173. Every time you save a file, the game reloads by itself.
When you are happy, build the page that goes online (this also checks the types):

```powershell
npm run build
```

Commit and push the updated `docs/index.html` and the link shows the new version after a minute.

---

## The game server (Python + FastAPI)

The server in `backend/` connects players: each browser sends where its player is about 10 times a second,
and 10 times a second the server sends everyone one message with whoever moved. It checks every message
(size, shape, how often) and keeps each `?room=` separate.

| File | What's in it |
|---|---|
| `app/main.py` | The web server: `/ws/{room}` for players, `/health` to check it is alive |
| `app/rooms.py` | The multiplayer rules: rooms, players, checking messages, sending updates |
| `app/shopkeeper.py` | AI shopkeepers: each shop's person answers in character (free local AI), and can offer you an item |
| `app/rag.py` | The RAG pipeline: splits the knowledge into sections, finds the ones that fit a question (keywords + meaning) |
| `knowledge/*.md` | What the shopkeepers know: their own stories, the town, the police, how to play. Add to it freely |
| `tests/test_multiplayer.py` | Automatic tests: pretend players join, move, chat and leave |
| `tests/test_shopkeeper.py` | Automatic tests for the shopkeepers and the search, with a pretend Ollama |

### Run it on your computer

Double-click **`Run game server.bat`**, then open the game with your server:
https://suhana2208.github.io/neon-by-the-bay/?server=ws://localhost:8000

Or by hand, in PowerShell:

```powershell
cd backend
```

```powershell
python -m venv .venv
```

```powershell
.venv\Scripts\python -m pip install -r requirements-dev.txt
```

```powershell
.venv\Scripts\python -m uvicorn app.main:app --reload
```

Run the tests:

```powershell
.venv\Scripts\python -m pytest
```

### AI shopkeepers (free, runs on your own computer)

At any shop counter, type anything to the shopkeeper (Ravi at Bay Mart, Lucia at Sunset Café, Kai at Surf Shack…).
They answer in character, in your language, and can offer you an item to buy (prices always come from the game).
No paid AI service is used: everything runs on your computer, for free.

How it works (this is called a **RAG pipeline**, retrieval-augmented generation):

1. **Knowledge**: `backend/knowledge/*.md` is a small wiki about the town. Each `## heading` is one section.
2. **Retrieval**: when you say something, the server finds the 3 sections that fit best, two ways at once:
   keyword search (**BM25**, good for names like "Hank") and meaning search (**embeddings** from the
   `nomic-embed-text` model, so "I'm hurt" finds the first-aid kit). The two lists are mixed with
   reciprocal rank fusion. The shopkeeper's own story is always included.
3. **Generation**: the open-source language model **Qwen 2.5 (3B)** reads those sections, the shop's items
   and your message, and answers as the shopkeeper, in a fixed JSON shape `{"reply", "offer"}`.

The models run in [Ollama](https://ollama.com), a free program. One time, after installing it:

```powershell
ollama pull qwen2.5:3b
```

```powershell
ollama pull nomic-embed-text
```

Then start the game server (`Run game server.bat`) and open the game with `?server=ws://localhost:8000`.
The first answer takes a few seconds while the model loads; after that it stays loaded for 30 minutes.
Without Ollama, shopkeepers answer with simple built-in lines, so the game never breaks.

Settings (environment variables): `NEON_AI_MODEL` (default `qwen2.5:3b`; try `llama3.2:3b` or, with more memory,
`qwen2.5:7b`), `NEON_EMBED_MODEL`, `NEON_OLLAMA_URL` (default `http://localhost:11434`), and the limits that
stop one player keeping the AI busy: `NEON_AI_PER_MINUTE` (8), `NEON_AI_PER_DAY` (150), `NEON_AI_DAILY_LIMIT` (2000).

### Put it online (free, on Render)

1. Sign up at [render.com](https://render.com) with your GitHub account.
2. **New > Blueprint**, pick the `neon-by-the-bay` repository. Render reads `render.yaml` and starts the server.
3. Copy its address (like `https://neon-by-the-bay-server.onrender.com`).
4. Create `frontend/.env.production` with one line, using `wss://` instead of `https://`:
   `VITE_GAME_SERVER=wss://neon-by-the-bay-server.onrender.com`
5. `npm run build` in `frontend`, then commit and push. Everyone who opens the link now plays through your server.

On the free plan the server sleeps after 15 minutes with nobody playing, and takes about a minute to wake up.
Until it is awake the game quietly uses the free public server, so nobody is stuck.
Render's free plan has no room for an AI model, so there the shopkeepers use their built-in lines;
the AI shopkeepers work when the server runs on your computer with Ollama.

---

## Learn Python by building it

### 1. Setup (one time)

You need **Python 3.10 or newer** ([python.org/downloads](https://www.python.org/downloads/)).
Open PowerShell in this folder and run:

```powershell
python -m venv .venv
```

```powershell
.venv\Scripts\python -m pip install -r python-game\requirements.txt
```

`.venv` is a private box for this project's libraries. The game engine is [Ursina](https://www.ursinaengine.org/),
a beginner-friendly 3D library for Python.

### 2. Run a lesson

The lessons are in the `python-game` folder:

```powershell
cd python-game
```

```powershell
..\.venv\Scripts\python lesson4_alive.py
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

`python-game/tools/smoke_test.py` runs a lesson for a few seconds with keys "held down", saves a screenshot and closes.
It was used to check that every lesson works.
