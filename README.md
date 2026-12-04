# Autolite

A racing roguelite for mobile, built as an HTML web app with low-poly 3D art.
Build your car and driver between legs, then watch the race and step in with
Overtake, Nitro and Risk taps. Design notes: [docs/DESIGN.md](docs/DESIGN.md).

## Run it

Open `index.html` through any static server, for example:

```sh
python3 -m http.server 8000
```

then visit http://localhost:8000 (on a phone, use your computer's local IP).
The page is currently a shell with the race controls; the 3D view comes next.

**Stress test:** `stress.html` ([live](https://raw.githack.com/DianteClark/autolite/main/stress.html))
builds a random circuit from Racing Kit pieces and races up to 10,000 instanced
cars around it. Settings choose the class, car count, track size, scenery,
shadows and resolution; *Run benchmark* raises the car count until the frame
rate drops below 30 and reports the limits. Add `?seed=123` to the URL to get
the same track again.

## Assets

The art comes from Kenney's All-in-1 bundle (CC0), attached to the `Kenney`
release rather than committed, because it is 555 MB. Only the models the game
uses should be copied into `assets/`.

## Assets in the repo

`assets/models/` holds the Kenney models the prototype uses (CC0): 20 Car Kit
vehicles, 8 Toy Car Kit vehicles, and Racing Kit track pieces, racers and
scenery. Each kit keeps its own `Textures/colormap.png`. three.js r170 is
vendored in `vendor/three/` so the page has no outside dependencies.

## Layout

| Path | What's there |
| --- | --- |
| `index.html` | The web app |
| `stress.html`, `src/stress.js` | Performance stress test |
| `docs/DESIGN.md` | Stats, overtake formula, drivers, run structure |
| `tools/` | Python scripts for checking and previewing assets |

## Tools

Need Python 3 with Pillow, `numpy` and `trimesh`.

- `inventory.py PACK [OUT]` — counts files in a pack (.zip or folder), lists
  image sizes and sprite frames, and can write contact sheets.
- `render3d.py GLB_DIR OUT.gif name1,name2 COLS FRAMES [CELL]` — spinning GIFs
  of `.glb` models (names are paths under GLB_DIR, without `.glb`).
- `scene3d.py KENNEY_DIR OUT.gif` — a chase-camera race preview built from the
  Racing Kit track and Car Kit karts. KENNEY_DIR is the unzipped bundle.
