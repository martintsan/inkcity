# Ink City

![Portofino diorama](assets/demo-portofino.png)

Hand-drawn isometric dioramas of real places, from OpenStreetMap. Warm paper, flat
colour, fine ink — rendered with a **real depth buffer**
(three.js toon + ink shader), so no painter's-algorithm sorting artefacts. One
self-contained interactive HTML page (~0.7 MB), orbit + zoom. MIT.

```bash
npm install
node scripts/fetch.mjs --place "Portofino, Liguria" --size 230
node scripts/prep.mjs
node scripts/build.mjs --style ligurian
node scripts/publish.mjs          # → dist/index.html
```

## How it works

| step | script | what |
|---|---|---|
| fetch | `fetch.mjs` | Nominatim + Overpass → `work/osm.json` |
| prep | `prep.mjs` | footprints + oriented boxes + levels; **coastline → sea**; woods/parks clipped to the plot; trees; boats |
| build | `build.mjs` | scene + a researched **style** (colourways, shutters, roof, palette) → render description |
| publish | `publish.mjs` | bundle three.js + scene → self-contained `dist/index.html` |

The engine (`viewer/entry.mjs`) draws buildings with a procedural facade shader
(window grids, shutters, ground-floor shopfronts on every face), 3-band toon walls,
ink outlines, gabled/hipped roofs, turquoise water + ripples + boats, illustrated
woods with seasonal colour, on a warm-paper isometric slab.

## The style is the research

`styles/*.json` holds the local character: wall colourways, shutter colour, roof
form/colour, awnings, palette, typical storeys. Look at photos of the place and set
these to match — that is what makes Portofino read as Portofino. Presets: `ligurian`,
`default`.

## Licence

MIT (engine, pipeline, page). Map data © OpenStreetMap contributors (ODbL); keep
the credit (the page footer does).

See `SKILL.md` for the agent workflow and known limits.
