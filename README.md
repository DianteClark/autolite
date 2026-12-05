# Autolite

A racing roguelite for mobile, built as an HTML web app with low-poly 3D art.
Build your car and driver between legs, then watch the race and step in with
Overtake, Nitro and Risk taps.

**▶ [Play Autolite](https://dianteclark.github.io/autolite/)** ·
[Stress test](https://dianteclark.github.io/autolite/stress.html) ·
[Design notes](docs/DESIGN.md)

## Run it

Open `index.html` through any static server, for example:

```sh
python3 -m http.server 8000
```

then visit http://localhost:8000 (on a phone, use your computer's local IP).
The page is currently a shell with the race controls; the 3D view comes next.

**Race prototype:** `race.html` ([live](https://dianteclark.github.io/autolite/race.html))
— one race against 9 rivals on a generated course. Your car drives itself; when
you're stuck behind someone, the Overtake button shows your odds (from both
drivers' and cars' stats, the road and the traffic) and you decide when to go.
Nitro and Risk are limited boosts. Drivers drift through hairpins, signature
skills trigger cut-ins, and races can be in rain or at night. Between races, the
garage lets you tune, restyle (paint, carbon parts, spoiler, underglow) and buy
cars, train your driver and buy skills; it's saved in the browser. The camera button cycles Follow (your car),
Race (whole course, zooming in on overtakes) and Track (whole course); drag to
pan and pinch to zoom for free look, then tap the camera button to lock again.
Add `?speed=4` to run the simulation faster when testing.

**Stress test:** `stress.html` ([live](https://dianteclark.github.io/autolite/stress.html))
generates a course and races up to 10,000 instanced cars around it. Course types,
inspired by public roads rather than race tracks:

- **Mountain pass** — up one road and down another, with hairpin switchbacks and a small town
- **Lake loop** — a road around a lake
- **Island coast** — a road all the way round an island, palms by the shore
- **Seaside highway** — a wide coastal road one way, a twisty inland road back
- **Hairpin touge** — a pass with a long run of hairpins on both legs
- **Forest loop** — a narrow, rolling ribbon through dense woods
- **Snow pass** — steeper, with ice in the shade
- **Desert canyon** — sand on the road, ruins and cactus
- **City expressway** — elevated roads between towers
- **Cliff road** — high above the sea, in and out of rock tunnels
- **Night harbour** — quays between container stacks and cranes
- **Race circuit** — the Racing Kit track pieces, for comparison

Roads vary between about 1 and 3.5 cars wide; cars squeeze into one file on the
narrow parts and can only pass where it widens. Settings choose the class, car
count, course size, scenery, shadows and resolution; *Run benchmark* raises the
car count until the frame rate drops below 30 and reports the limits. Add
`?seed=123` to the URL to get the same course again.

## Assets in the repo

`assets/models/` holds the Kenney models the prototype uses (CC0): 20 Car Kit
vehicles, 8 Toy Car Kit vehicles, Racing Kit track pieces, racers and scenery,
City Kit Suburban houses, and Nature Kit trees, palms and rocks. Each kit keeps its own `Textures/colormap.png`. three.js r170 is
vendored in `vendor/three/` so the page has no outside dependencies.

## Publishing updates

The site is served by GitHub Pages from `main`. Before committing, run
`python3 tools/stamp.py`: it puts a new `?v=` version on every script URL so
phones fetch the new code instead of reusing cached files. The build stamp is
shown on the race menu and in the stress test's stats. GitHub Pages itself can
take a minute to publish, and browsers may keep the page for up to 10 minutes;
a refresh after that picks up the new build.

## Layout

| Path | What's there |
| --- | --- |
| `index.html` | Opens the app (`race.html`) |
| `race.html`, `src/race.js` | The app: title screen, menus, profiles, settings, garage and races |
| `stress.html`, `src/stress.js` | Performance stress test |
| `src/game/sim.js` | The race simulation (no rendering): speeds, lanes, overtakes, results |
| `src/game/profile.js` | Garage: cash, cars, upgrades, mods, skills, training, saving |
| `src/game/style.js` | Car styling: repaint, carbon panels, spoiler, underglow |
| `src/game/portrait.js` | Anime-style driver portraits drawn as SVG |
| `src/game/season.js` | Seasons: rounds, cut line, points, route cards, boons, nemesis, Fame and ranks |
| `src/game/saves.js` | Profiles, settings, transfer codes and erase-all (all in the browser) |
| `src/game/audio.js` | Music (synthesised live) and sound effects (`assets/audio/`) |
| `src/game/fx.js` | Effects: tire smoke, skid marks, sparks, lights, rain |
| `src/lib/` | Shared code: models, course generation, world building, camera |
| `docs/DESIGN.md` | Stats, overtake formula, drivers, run structure |
| `assets/icons/`, `icon-render.html` | App icon (re-render with `python3 tools/make_icon.py`) |
| `tools/` | Python scripts for checking and previewing assets |

## Tests

`node --import ./tools/three-loader.mjs tools/sim-test.mjs` generates courses of every
type and runs full races with the real simulation, failing if cars overlap, get stuck or
never finish.

## Tools

Need Python 3 with Pillow, `numpy` and `trimesh`.

- `inventory.py PACK [OUT]` — counts files in a pack (.zip or folder), lists
  image sizes and sprite frames, and can write contact sheets.
- `render3d.py GLB_DIR OUT.gif name1,name2 COLS FRAMES [CELL]` — spinning GIFs
  of `.glb` models (names are paths under GLB_DIR, without `.glb`).
- `scene3d.py KENNEY_DIR OUT.gif` — a chase-camera race preview built from the
  Racing Kit track and Car Kit karts. KENNEY_DIR is the unzipped bundle.
