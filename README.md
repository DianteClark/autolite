# Autolite

A racing roguelite for mobile, built as an HTML web app. Build your car and
driver between legs, then watch the race and step in with Overtake, Nitro and
Risk taps. Design notes: [docs/DESIGN.md](docs/DESIGN.md).

## Run it

Open `index.html` through any static server, for example:

```sh
python3 -m http.server 8000
```

then visit http://localhost:8000 (on a phone, use your computer's local IP).
The current page is a scaffold: a scrolling road and a car you can switch
lanes with.

## Layout

| Path | What's there |
| --- | --- |
| `index.html` | The web app |
| `assets/mini-pixel-pack-2/` | Mini Pixel Pack 2 sprites (CC0) |
| `docs/DESIGN.md` | Stats, overtake formula, drivers, run structure |
| `tools/` | Python scripts for checking and previewing assets |

## Tools

Need Python 3 with Pillow (`pip install pillow`); `render3d.py` also needs
`trimesh` and `numpy`.

- `inventory.py PACK [OUT]` — counts files in a pack (.zip or folder), lists
  image sizes and sprite frames, and can write contact sheets.
- `sprite_gifs.py PACK_DIR OUT` — spinning GIFs of the pixel cars and portraits.
- `recolor.py PACK_DIR OUT` — hue-swapped car and driver variants.
- `race.py PACK_DIR OUT` — a scrolling race preview GIF.
- `render3d.py GLB_DIR OUT.gif name1,name2 COLS FRAMES [CELL]` — spinning GIFs
  of 3D `.glb` models.

## Credits

Mini Pixel Pack 2 by GrafxKid, CC0 1.0. Highway and desert graphics by
Devurandom. See `assets/mini-pixel-pack-2/LICENSE.txt` and `Extras credit.txt`.
