# Changelog

## 0.11.0

- Notes & sources dialog: footer “notes & sources” opens a paper card with
  measured-vs-illustrative notes and linked credits (`style.notes/credits`,
  deep-link with `?about=1`).
- Mooring bollards: instanced posts along quay edges that earned boats
  (prep emits ~4.5 m spacing; 51 in Portofino).

## 0.10.0

- Named camera views: `style.views` (t/zoom/dir), a cycling toolbar chip and
  `?view=id`; 900 ms eased fly-to transitions. Portofino ships Harbour,
  From the sea and Quay street.
- Rain weather: slanted streaks that follow the view centre, and half the
  pedestrians raise coloured umbrellas; toggle chip + `?wx=rain`; frozen
  deterministic by `?still=1`.
- `build` passes `wx` and `views` through; ligurian ships both.

## 0.9.0

- Facade rule engine: `style.rules` (first match wins: `if` type/name regex,
  minLevels, nearStreet → `set` facade/wall/shutters/trim/balcony/levels).
- New facade shader branches: `brick` (running-bond mortar shading), `plain`
  (bare chapel/civic walls), `office` (ribbon glazing + mullions) alongside
  `house` and painted Ligurian; ligurian ships demo rules (church→plain,
  ≥6 levels→brick).

## 0.8.0

- Seasons: `style.seasons` config cycles via a toolbar chip (🌸/☀/🍂/❄) or
  `?season=`; four tree-canopy palettes (spring blossom tint, autumn oranges,
  frosted winter greens); winter snow tint applied per-role (paper, grass,
  wood, roofs, caps, pavements) through one unified day/dusk/winter look
  function; ligurian ships summer→autumn→winter.

## 0.7.0

- Water upgrade: per-cell colour wash (bright shallow near shore, deepening
  outward from a distance field) replaces the flat fill; the planar reflection
  is broken into soft horizontal bands (sin-modulated mix) so it reads as
  ripple-broken mirror, not a glass sheet. A bright waterline band was tried
  and removed — jagged on breakwater outlines.
- Famous buildings (named, place_of_worship, historic, church/castle/tower)
  are no longer clipped at the plot edge; they stay whole even when their
  centroid falls outside, as long as ≥ 15% of their area is inside.
- URL-hash camera restore moved next to OrbitControls creation (the `&t=`
  target now sticks); `writeHash` keeps position + target + zoom in sync.

## 0.6.0

- Street life: instanced pedestrians, cyclists and cars moving along road
  polylines (speed by kind, right-hand-lane offset, walking bob, both
  directions; density scaled by road length — Portofino gets 4 cars, 56
  pedestrians, 9 bikes). All frozen by `?still=1`.
- Landmark labels shrunk (40 px, 1.1 m/char) — they no longer overpower the
  diorama at close zoom.

## 0.5.0

- P5 slice 1 — paving patterns on footways/squares (slabs running bond,
  ishidatami, tiles, grid; Portofino piazzetta gets 0.7 m slabs); instanced
  street lamps every ~18 m alternating sides (heads warm at dusk); instanced
  cafe tables + umbrellas + chairs in front of mapped cafes/bars/restaurants.
- URL hash gains a camera target (`&t=x,z`) so views can aim at a street corner
  (prerequisite for P6 named views).
- Degenerate street edges (len < 2 m) no longer produce signs/cafe spots.

## 0.4.0

- P4 slice 1 — painted Ligurian facades: narrow windows with painted surrounds,
  quoins, louvred shutters with an open/closed share, cornice + string course,
  glazing bars; balconies (some/all) with slab + balusters.
- P4 slice 2 — roof vocabulary: OSM roof:shape (mansard/pyramidal/…), ridge
  long/short/street, eaves param, chimneys, flat-roof parapets + rooftop units,
  procedural roof textures (pantile/slate/kawara/tiles/copper).
- P4 slice 3 — POI-driven shopfronts (named shops only) + fascia sign boards
  from OSM names on the street face; cast-shadow decals for buildings/trees;
  ink wobble + two-scale wash mottling/grain on every fill.
- Fixes along the way: mergeGeometries index/uv consistency; sign normals respect
  ring winding; sign height follows the wall base on slopes.

## 0.3.1

- Reflections no longer mirror the label/gull overlay layer (layer 1 excluded
  from the Reflector's cloned camera).
- Dusk lights only a share of windows (per-window hash + per-building seed,
  ~42% lit with varied colour temperature; shopfronts separate) instead of all.
- ROADMAP v2: rendered-detail gap analysis and P4–P7 plan: facade/roof vocabulary, street life & shadows,
  seasons/weather/water/cameras/legend, per-place landmark craft.

## 0.3.0

- **P3 engineering**: geometry extracted to `scripts/geo.mjs` with unit tests
  (`npm test`, 9 cases incl. an end-to-end prep regression on a synthetic
  fixture); GitHub Actions CI (test + offline pipeline + screenshot artifact);
  page chrome i18n (`?lang=zh`).
- **Performance**: all walls merge into one geometry with per-vertex colour
  attributes (one facade draw call + one ink shell); roofs/caps merged by
  colour; roads/ink edges/treads/ripples merged; boats instanced.
  Portofino demo: 2008 → 127 draw calls (incl. the reflection pass).
- **P2 fidelity**: terrain from AWS elevation tiles (draped ground, building
  bases, roads, trees; flat fallback); landmark massing (campanile,
  battlements, lighthouse); stylised planar water reflection; dusk mode
  (`?dusk=1`); micro-motion (boat bob, ripple drift, gulls) with `?still=1`
  for deterministic exports.
- **P1 workflow**: `inkcity.mjs` one command + `npm run demo`; `check.mjs`
  headless screenshot; toolbar (PNG export, spin, labels, dusk); URL-hash
  camera; street-name + landmark label sprites; five researched style presets
  (kyoto, paris, amsterdam, santorini, nyc) with sources; wood-floor palette
  and seasonal tree colour.
- **P0 correctness**: streets rendered (pedestrian/footway/steps); roofs follow
  footprints (true hipped, hip fan on irregular rings); plot clipping;
  per-face aligned facade windows; boats moored on the water side after sea
  derivation; ripples stay in water; inline JSON escaped.

## 0.0.1

- Initial engine + pipeline: OSM fetch, prep, style-driven build, self-contained
  publish; toon + ink + procedural facade renderer; Portofino demo.
