---
name: inkcity
description: Build a hand-drawn isometric diorama of any real place from OpenStreetMap — warm paper, flat colour, fine ink — as one self-contained interactive HTML page (orbit, zoom). A real z-buffer renderer (three.js toon + ink shader) so there are no painter's-algorithm sorting artefacts, with procedural facade detail (window grids, shutters, shopfronts) on every building, coastline-derived harbours, illustrated woods with seasonal colour, and moored boats. Use when someone wants a city diorama / isometric miniature / illustrated 3D map of a real neighbourhood, square, harbour or landmark's surroundings. MIT-licensed; output free for commercial use (keep the OpenStreetMap credit).
---

# Ink City

You make one page: a real place, fetched from OpenStreetMap, drawn as a hand-drawn
isometric diorama — warm paper, flat colour, fine ink. The reader orbits and zooms
it. Everything measurable comes from the map; the local character comes from a
researched **style** (wall colourways, shutters, roof form, palette).

**Why this engine.** It draws the hand-drawn isometric look with a
real depth buffer (three.js + a 3-band toon shader + ink outlines), so none of the
painter's-algorithm sorting bugs that plague 2D isometric kits. Facade detail is a
procedural shader (window grids, shutters, ground-floor shopfronts) applied to every
face of every footprint — richer and more consistent than hand-painted elevations.
The whole page is ~0.7 MB and opens from disk.

Works in any coding agent that runs Node 20+. Paths below are relative to this
skill's folder (`SKILL_DIR`); keep work in the user's project, e.g. `work/`.

## Setup (once)

- Node 20+ (tested on 22). `npm install` here (three + esbuild + pngjs).
- `npm test` runs the geometry unit tests and a prep end-to-end regression on a
  synthetic fixture — no network needed.
- Network to openstreetmap.org (Nominatim + Overpass) for the fetch. Sandboxed
  agents: ask the user to allow network, or to run `fetch.mjs` and hand you the JSON.
- Google Chrome / Chromium optional, only for the check screenshot.

## The steps

One command runs the whole pipeline (fetch → terrain → prep → build → publish → check):
`node SKILL_DIR/scripts/inkcity.mjs --place "Portofino, Liguria" --size 230 --style ligurian`
(`--skip-fetch` rebuilds offline from an existing extract; `--no-terrain` skips the
elevation download; terrain failure is soft — the plot stays flat). The steps below
are the same pipeline taken apart.

1. **Agree the place and size.** A place name (or `--lat --lon`) and the square's
   side in metres (230 m suits a harbour square; 150–250 m a street). 

2. **Fetch the map.**
   `node SKILL_DIR/scripts/fetch.mjs --place "Portofino, Liguria" --size 230 --out work/osm.json`
   Nominatim geocodes; Overpass downloads buildings, coastline, water, woods, parks,
   trees, streets, POIs with a margin. Retries other mirrors when busy.
   Then elevation (optional but recommended for hillside towns):
   `node SKILL_DIR/scripts/terrain.mjs --osm work/osm.json --out work/elev.json`
   AWS Terrain Tiles (public-domain elevation), decoded to a metre grid.

3. **Prep the scene.**
   `node SKILL_DIR/scripts/prep.mjs --osm work/osm.json --out work/scene.json --size 230 [--place "Name"]`
   Clean geometry pipeline: building footprints + oriented boxes + mapped levels,
   clipped to the plot; **sea derived from the coastline** (closed along the plot
   edge on the side with no buildings); streets by class (pedestrian/footway paved,
   steps get treads); woods/parks clipped to the square; trees (mapped +
   illustrative scatter in woods); illustrative boats moored on the water side of
   the quay. `--place` overrides the title when the fetch used --lat/--lon.

4. **Choose / research the style.** Pick a preset in `styles/` (`ligurian`, `kyoto`,
   `paris`, `amsterdam`, `santorini`, `nyc`, `default`) or write one: `{palette, wall:[colourways], shutters:[…], roof:{type,pitch,colour:[…]},
   awnings:[…], levels, floor, shop, season, sources}`. **This is the research step** — look at photos of
   these streets and set the wall colours, shutter colour, roof form and palette to
   match the place on a clear day. The style is what makes Portofino read as Portofino
   and Kyoto as Kyoto.
   `node SKILL_DIR/scripts/build.mjs --scene work/scene.json --style ligurian --out work/render.json`
   Heights come from mapped levels, else the style's typical storey count.

5. **Publish the page.**
   `node SKILL_DIR/scripts/publish.mjs --data work/render.json --out dist/index.html`
   Bundles three.js + the scene into one self-contained HTML: drag to orbit, wheel to
   zoom, warm paper + dot grid, serif title, OSM credit; toolbar with PNG export,
   auto-rotate, a street/landmark label toggle, dusk mode, a season chip
   (from `style.seasons`, e.g. ☀→🍂→❄), named views and rain (from
   `style.views` / `style.wx`); the camera is stored in the URL hash so a view
   can be shared (`?dusk=1` dusk, `?season=winter`, `?view=harbour`,
   `?wx=rain`, `?still=1` freezes motion for deterministic screenshots).

6. **Check and deliver.**
   `node SKILL_DIR/scripts/check.mjs --page dist/index.html --out work/check.png`
   (headless Chrome; set `CHROME_PATH` if needed, or ask the user to open the page).
   Compare against photos: are the wall colours, roof form, water colour right? Adjust
   the style and re-run build+publish. Deliver `dist/index.html` + a short summary
   (place, plot, what was mapped, the style sources, what is illustrative).

Whole pipeline:
```bash
node SKILL_DIR/scripts/fetch.mjs --place "Portofino, Liguria" --size 230 \
  && node SKILL_DIR/scripts/prep.mjs && node SKILL_DIR/scripts/build.mjs --style ligurian \
  && node SKILL_DIR/scripts/publish.mjs
```

## What is measured vs illustrative

- **Measured (OSM + elevation tiles):** footprints, heights/levels, coastline, water,
  streets, woods, parks, mapped trees, street names, terrain. Credit OSM (ODbL) — the
  page footer does.
- **Illustrative:** scattered wood trees, boats, facade window/shutter pattern,
  wall colourways (researched but not per-building surveyed), water ripples. Say so
  in the summary.

## Licence

Ink City is **MIT** (see LICENSE): the engine, pipeline and page are free for
commercial use. Map data is © OpenStreetMap contributors (**ODbL**) — keep the credit.

## Files

- `scripts/geo.mjs` — pure geometry (centroid, obb, clips, coastline→sea), unit-tested.
- `scripts/fetch.mjs` — Nominatim + Overpass → `work/osm.json`.
- `scripts/terrain.mjs` — AWS elevation tiles → `work/elev.json` metre grid.
- `scripts/prep.mjs` — OSM → scene (footprints, coastline→sea, streets, woods, trees, boats), clipped to the plot.
- `scripts/build.mjs` — scene + style → render description (heights, colourways, roofs).
- `scripts/publish.mjs` — bundle three.js + scene → self-contained `dist/index.html`.
- `scripts/check.mjs` — headless-Chrome screenshot of the page for style comparison.
- `scripts/inkcity.mjs` — the whole pipeline in one command (`npm run demo`).
- `viewer/entry.mjs` — the engine: toon + ink + procedural facade shader, orbit/zoom,
  labels, PNG export, auto-rotate, URL-hash camera.
- `styles/` — researched local-character presets (`ligurian`, `kyoto`, `paris`,
  `amsterdam`, `santorini`, `nyc`, `default`), with `sources` references.

## Known limits (be honest)

- Water carries a stylised planar reflection (70% flat colour), not a mirror.
- Boats bob, ripples drift, gulls circle; no people/traffic yet.
- Facade windows align per face but are a regular grid; landmark massing covers
  churches (campanile), castles (battlements) and lighthouses — cathedrals with
  complex plans still need dedicated geometry.
- Roofs: gabled/hipped prisms on near-rectangular footprints, a low hip fan on
  irregular ones; complex roofs need work.
