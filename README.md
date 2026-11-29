# Ink City

![Portofino diorama](assets/demo-portofino.png)

![Gion, Kyoto — the Yasaka Pagoda over the machiya roofs](assets/demo-gion.png)

Hand-drawn isometric dioramas of real places, from OpenStreetMap. Warm paper, flat
colour, fine ink — rendered with a **real depth buffer**
(three.js toon + ink shader), so no painter's-algorithm sorting artefacts. One
self-contained interactive HTML page (~0.7 MB), orbit + zoom. MIT.

```bash
npm install
npm run demo                     # fetch → prep → build → publish → check (Portofino)
# or step by step:
node scripts/fetch.mjs --place "Portofino, Liguria" --size 230
node scripts/prep.mjs
node scripts/build.mjs --style ligurian
node scripts/publish.mjs          # → dist/index.html
node scripts/check.mjs            # headless-Chrome screenshot → work/check.png
# or anything in one command:
node scripts/inkcity.mjs --place "Yasaka Pagoda, Kyoto" --size 200 --style kyoto --work work/gion
node scripts/check.mjs --page dist/index.html --params "dusk=1&season=autumn"   # variant screenshots
```

## How it works

| step | script | what |
|---|---|---|
| fetch | `fetch.mjs` | Nominatim + Overpass → `work/osm.json` |
| terrain | `terrain.mjs` | AWS elevation tiles → `work/elev.json` (optional; flat without it) |
| prep | `prep.mjs` | footprints + oriented boxes + levels, clipped to the plot; **coastline → sea**; streets by class (pedestrian/footway/steps); woods/parks; trees; boats moored on the water side of the quay |
| build | `build.mjs` | scene + a researched **style** (colourways, shutters, roof, palette) → render description |
| publish | `publish.mjs` | bundle three.js + scene → self-contained `dist/index.html` |
| check | `check.mjs` | headless-Chrome screenshot of the page → `work/check.png` |

`inkcity.mjs` chains all five; `--skip-fetch` rebuilds offline from an existing extract.

The engine (`viewer/entry.mjs`) draws buildings with a procedural facade shader
(window grids aligned per face, shutters, ground-floor shopfronts, and a Kyoto
`machiya` branch: 格子 lattice, 虫籠窓, plaster 塗屋, a shop with a のれん). Each
window is built up in layers — reveal, sash, glazing with a sky reflection,
mullions, sill and its shade, lintel — with per-window blinds, curtains, guards
and flower boxes, and front doors on the street bay; the finest layers fade out
with screen-space derivatives instead of moiréing at overview zoom. Small ground
objects (people, cars, tables, bollards, trees) sit on a soft contact shadow.
Street life is assembled, not blocked out: walkers have swinging legs and arms
on a real stride cycle, a height and a wardrobe of their own, and put on coats in
winter; cars have a body, a narrow glazed greenhouse under a painted roof, four
wheels on a wheelbase, lamps and a plate, in four body types; harbour boats are
extruded from a plan outline (transom, fullest beam, sharp stem) with a dark
well, a mast or cabin, and a line to the nearest bollard. All of it is inked:
one line-weight rule for the whole scene — the pen is a fraction of the thing it
draws, clamped so it stays a hairline from far off and never a band from close.
Traffic keeps to the rules of the street it is on: a lane per direction driven on
the right, one-way where OSM says so or where the street is too narrow for two
cars, and even spacing within a lane, so cars meet and pass instead of driving
through each other.
3-band toon walls, ink outlines, gabled/hipped roofs that follow the footprint with kawara
or pantile banding and a ridge cap, paved streets with ink edges — where the map
says `surface=sett` the lane is stone, where it says asphalt it stays asphalt —
turquoise water with a hint of planar reflection + ripples + bobbing boats,
illustrated woods in seasonal colour (maple, pine, camphor, cherry), landmark
massing for campaniles, castles, lighthouses, five-storey pagodas, Buddhist halls
and shrines with 千木, all draped over real elevation data on a warm-paper
isometric slab. Serif street-name and landmark labels (toggleable, CJK-aware),
PNG export, auto-rotate, dusk mode, circling gulls, named camera views, rain with
umbrellas, four seasons, and the camera lives in the URL hash
(`?still=1` freezes motion for deterministic exports).

## The style is the research

`styles/*.json` holds the local character: wall colourways, shutter colour, roof
form/colour, awnings, palette, typical storeys, season, facade type, the rules that
pick a facade per building, the tree species mix and the named camera views. Look
at photos of the place and set these to match — that is what makes Portofino read
as Portofino. Presets: `ligurian`, `kyoto`, `paris`, `amsterdam`, `santorini`,
`nyc`, `default` (each new preset carries its photo/source references in a
`sources` field; `kyoto` cites 京都市『京町家のいろは』, 平入り roofs, いぶし銀 kawara
and the pagoda's documented height). To tune a place without forking the preset,
copy it (`--style work/gion/kyoto.json`) and edit that.

## Development

```bash
npm test        # geometry unit tests + prep end-to-end regression (no network)
npm run demo    # full pipeline on Portofino, incl. headless-Chrome check
```

CI (GitHub Actions) runs the tests plus an offline pipeline on a synthetic
fixture and uploads the screenshot. The Portofino demo renders in **248 draw
calls** (walls merged into one geometry with per-vertex colour attributes;
roofs, roads, ripples merged; boats instanced). Page chrome: `?lang=zh`.

## Licence

MIT (engine, pipeline, page). Map data © OpenStreetMap contributors (ODbL); keep
the credit (the page footer does).

See `SKILL.md` for the agent workflow and known limits.
