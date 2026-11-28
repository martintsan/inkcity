# Ink City

![Portofino diorama](assets/demo-portofino.png)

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
node scripts/inkcity.mjs --place "Kyoto, Gion" --size 200 --style kyoto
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
(window grids aligned per face, shutters, street-facing shopfronts), 3-band toon
walls, ink outlines, gabled/hipped roofs that follow the footprint, paved streets
with ink edges and stepped lanes, turquoise water with a hint of planar reflection
+ ripples + bobbing boats, illustrated woods, landmark massing (campaniles,
battlements, lighthouses), all draped over real elevation data on a warm-paper
isometric slab. Serif street-name and landmark labels (toggleable), PNG export,
auto-rotate, dusk mode, circling gulls, and the camera lives in the URL hash
(`?still=1` freezes motion for deterministic exports).

## The style is the research

`styles/*.json` holds the local character: wall colourways, shutter colour, roof
form/colour, awnings, palette, typical storeys, season. Look at photos of the place
and set these to match — that is what makes Portofino read as Portofino. Presets:
`ligurian`, `kyoto`, `paris`, `amsterdam`, `santorini`, `nyc`, `default` (each new
preset carries its photo/source references in a `sources` field).

## Development

```bash
npm test        # geometry unit tests + prep end-to-end regression (no network)
npm run demo    # full pipeline on Portofino, incl. headless-Chrome check
```

CI (GitHub Actions) runs the tests plus an offline pipeline on a synthetic
fixture and uploads the screenshot. The Portofino demo renders in **127 draw
calls** (walls merged into one geometry with per-vertex colour attributes;
roofs, roads, ripples merged; boats instanced). Page chrome: `?lang=zh`.

## Licence

MIT (engine, pipeline, page). Map data © OpenStreetMap contributors (ODbL); keep
the credit (the page footer does).

See `SKILL.md` for the agent workflow and known limits.
