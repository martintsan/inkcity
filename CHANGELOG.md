# Changelog

## 0.16.0

Cars stop driving through each other.

Before this, every car drew its lateral offset at random and that offset was
measured to the right of *its own* heading — which meant roughly half the traffic
was driving in the oncoming lane, and two cars meeting simply passed through one
another. Streets now get actual rules:

- **One lane per direction, driven on the right** of one's own heading, on any
  street wide enough for two cars. The offset is derived from the car's own width
  (the widest body drawn is 1.8 m) so two cars meeting keep a hand's width
  between them and both stay inside the kerb.
- **One-way where the map says so.** `prep.mjs` now passes OSM's `oneway` through
  (signed by the way's own direction, so `oneway=-1` works). In Gion that turns
  out to be 八坂通.
- **One-way where the street is too narrow to be anything else**: below
  2 × car width + a hand's width (~4.2 m) a street carries one direction and
  traffic keeps to the middle. Gion's four 3.5 m service lanes — the alleys
  through a machiya block — are exactly this.
- **Cars sharing a lane keep one pace and even spacing**, so nobody rear-ends or
  gradually drives through the car in front. (A lane's cars had different speeds
  and random starts before.)

Verified by re-shooting the same street under 3× traffic density, old rules vs
new: before, two cars sat on the centreline facing each other; now each keeps its
own side and they pass.

Known limits, stated so they are not mistaken for done: **crossings between two
different street segments can still clip**, since priority at a junction needs an
actual simulation, and **pedestrians and cyclists still walk through one another**
(no crowd simulation yet).

Existing scenes need a re-run of `prep` (not just `publish`) to pick up `oneway`.

## 0.15.2

Fix: small objects no longer turn into black bars at overview zoom.

v0.15.0–0.15.1 gave the pen a lower clamp in pixels (0.6–1.0 px) so it would stay
visible from far off. That was wrong for anything slender: a lamp post is 0.16 m
across, which is well under a pixel at the default framing, so the forced 0.7 px
of ink drew a bar thicker than the post itself and a row of posts read as
scatter along the road; bollards and boat masts did the same in the harbour. The
floor is gone — the pen is purely a fraction of the object, so once the object
is smaller than a pixel its outline fades out instead of taking it over. Close
zoom is unchanged (the caps still hold a walker at 1.9 px, a car at 2.2).

README demo images re-rendered from the current engine.

## 0.15.1

Ink on the rest of the street furniture: lamp posts, cafe parasols, tables,
chairs and their poles, quay bollards, and the umbrellas walkers carry in the
rain. The lit lamp head is deliberately left unlined — a glow should read as
light, not as an outlined object.

Pen sizes follow the same rule as v0.15.0 (a fraction of the thing drawn, then
clamped); slender parts get a finer nib (poles and legs 0.6–1.1 px, parasol
canopy up to 2.0) so a terrace does not clot into black at street zoom.

Trees are still not inked on purpose: overlapping crowns would turn a wood into a
scribble mass. Portofino: 248 draw calls (from 232 — the new outlines, plus
sources that now draw because ink and object must be culled together).

## 0.15.0

The small stuff is inked, and the whole scene now draws with one pen.

- **Ink on street life and boats.** Cars, cyclists, pedestrians and harbour boats
  get the same back-face ink outline the buildings have, so a dark car no longer
  dissolves into a grey street and one walker no longer merges into the next.
  Outlines are drawn by a second instanced mesh that *shares the source's
  `instanceMatrix` attribute* — a moving figure carries its ink without a second
  matrix write, and the pair is culled together so ink can never outlive its
  object.
- **One line-weight rule for everything.** Ink is now pushed in clip space, and
  the pen is a fixed fraction of the thing it draws, clamped to a readable band:
  `clamp(size / visibleWorldHalf * halfViewportPx, min, max)`. Buildings keep the
  old behaviour below the cap (the line thickens as you come in, the way ink on
  paper does) and stop swelling at 2.6 px; a walker's pen runs 0.8–1.9 px; a
  launch's 1.0–2.3. This also fixes a latent bug the new zoom range exposed:
  the old object-space shell put an 8–15 px black band along every roof edge at
  z=14.
- **The hand wobble scales with the line**, not with the paper, so zooming in no
  longer turns a drawn edge into a wobbling ribbon.

Portofino: 232 draw calls (from 206). Tests 9/9.

## 0.14.0

Street life and the harbour stop being blocks and become assembled objects.

- **People are articulated.** One figure is now torso, head, hair cap, two legs
  and two arms — six instanced parts instead of a box and a ball. The legs swing
  about the hip and the arms answer them counter-phase, on a stride cycle that
  turns over every ~1.4 m of ground (a step is ~0.7 m, two steps to a cycle),
  with the bob landing once per step. Each walker owns a height (1.6–1.85 m, and
  the whole figure scales together so the stride stays proportional to the leg),
  a skin tone, a hair colour, trousers and a shirt, and some wear a cap. Winter
  puts coats on the crowd; a share still carry umbrellas in the rain.
- **Cars are built like cars.** Body, glazed greenhouse, painted roof cap, four
  wheels on a real wheelbase, headlamps, tail lamps and a rear plate — and four
  body types (city car, hatchback, estate, panel van) differing in length, body
  height and how much of the length the cabin claims. The greenhouse is narrower
  than the body, so a car seen from an isometric height is mostly painted metal
  with a band of glass down the sides, which is what it actually is.
- **Bicycles** got their two wheels and a rider with a head.
- **Boats have a plan shape.** The hull is drawn in outline — squarish transom,
  widest beam just forward of the stern, a sharp run to the stem — and extruded
  up, with a dark well inside the gunwale and fore-and-aft deck left at each end.
  Freeboard stays a constant in metres (only length and beam scale). Launches get
  a cabin, sailing hulls a mast, and every boat now lies to its nearest bollard
  with a line that hangs.
- **The lens opens further.** `maxZoom` was 6, which capped the viewer out short
  of where all this facade and street detail pays off; it is now 14, roughly
  "stand in the street" on a 230 m plot.

Draw calls: 206 on the Portofino demo (from 188), still one merged facade mesh
for the whole village.

## 0.13.0

Detail layer, first pass: facades and street objects now carry progressive
detail at their own scale — the more you zoom, the more each window has.

- **Window anatomy.** The flat "glass rectangle + ink frame" is now built in
  layers: a dark recessed reveal, a stone sash, glazing whose upper light picks
  up the sky, a glazing bar plus a transom, a stone sill with its own cast
  shade, and a lintel above (some with a keystone). Per-window variation from
  the existing window hash: three glazing tints around the style's glass colour,
  a roller blind, drawn curtains, a shutter-as-window on a quarter, and — upper
  floors only — an occasional flower box or iron window guard.
- **Front doors.** The middle bay of a ground floor now carries a proper door:
  casing, two raised panels with highlights, fanlight, brass knob, stone step,
  and on some a hood mould. Door colour picks from three per building.
- **Shopfronts** got a pane treatment of their own (a lit shelf line low down)
  and the awning became striped with a shadowed valance edge.
- **Distance fade.** The new micro-detail is gated on screen-space derivatives
  (`fwidth`), so louvres, glazing bars, guards, flower boxes and brick mortar
  fade out instead of moiréing into noise at overview zoom. The Kyoto 竪格子/格子 lattices
  were also coarsened (60 → 22 stripes) for the same reason.
- **Contact shadows.** One radial-gradient stamp instanced under every person,
  cyclist, car, cafe table, lamp, bollard and tree trunk (plus a soft darkening
  under hulls on the water). The small moving figures no longer float.

## 0.12.3

- All buildings — famous included — are now cut at the plot wall, 35 cm
  inside the paper edge. Out-of-bounds footprints no longer overhang the
  void, and walls can no longer land coplanar with the section skirt (the
  border flicker / z-fighting the old edge-clipping produced). Landmark
  buildings keep only the relaxed inclusion threshold (>=15 % intersecting).
  Portofino and Gion rebuilt; Gion drops two buildings that straddled the
  edge.

## 0.12.2

- Elevation baseline anchoring: a plateau plot (Gion sits at ~53 m a.s.l.) no
  longer floats 53 m above its slab — when the grid never reaches sea level,
  its lowest point is anchored to 0; coastal plots (Portofino) are untouched.
  This was the same "soil section too tall" bug in its worst form: the raw
  altitude turned the section skirt into a 50+ m wall.
- Gion demo rebuilt with the v0.12.1 zoom-to-cursor and this fix
  (`dist/gion.html` shipped alongside Portofino); demo assets refreshed.

## 0.12.1

- Zoom now anchors under the cursor / pinch point (`OrbitControls.zoomToCursor`,
  native ortho support) — zooming no longer drifts to the plot centre and
  leaves you staring at the soil section.
- Soil section self-adapts: flat plots get a thin 0.9 m card instead of the
  3 m block; hilly plots keep the thick cutaway.

## 0.12.0

Field-tested end to end on Gion, Kyoto — the whole pipeline (fetch → terrain →
prep → build → publish → check) ran there and every gap that showed up is closed.

- New `machiya` facade: 千本格子 lattice over the shop, 虫籠窓 on the low upper
  storey, plastered 塗屋 walls on some houses, dark frame boards at every bay,
  a のれん band, and lattice that glows warm at dusk.
- Japanese landmark massing: a five-storey pagoda (tiers from `building:levels`,
  flared eaves, dark 虹梁 beams, a 高欄 railing under the top eave, bronze 相輪),
  a Buddhist hall with deep eaves and 鬼瓦, and a shrine with 千木 and 鰹木.
  `prep`/`build` read `building=pagoda|temple|shrine` and `religion`.
- `styles/kyoto.json` rewritten from research (京都市『京町家のいろは』, 平入り ridge
  along the street, いぶし銀 kawara, benigara timber, 石畳 lanes) and brought up to
  the current schema: rules, four seasons, tree species, paving, lamps, fascias,
  three named views, `view0`, notes and sourced credits.
- fetch: ways as well as nodes for `amenity|shop|tourism|historic` — in Japan the
  temples, tea shops and sights are mapped as ways, so a node-only query missed
  almost all of them.
- prep: streets carry their mapped `surface` (a sett lane is stone, an asphalt
  back street stays asphalt); sacred buildings stay whole; `building=roof` draws a
  shelter and `building=ruins` a foundation; a plot with almost no buildings now
  prints a warning naming the streets it did find (the geocoder drops "Gion,
  Kyoto" in Maruyama Park).
- build: warns when a mapped `height` and mapped `building:levels` disagree
  (八坂の塔: 46 m and 5 levels, both documented) and trusts the height; style rules
  can `set.height` for one landmark; tree species come from the style's local mix
  where OSM leaves a tree unmapped.
- viewer: species give trees a shape and a seasonal palette (maple red, pine and
  camphor evergreen, cherry pink, cypress columnar); 棟瓦 ridge caps; `roof.chimneys`
  turns brick stacks off where they do not belong; CJK-aware serif for labels and
  shop signs; landmark labels declutter inside one compound; `view0` opens a page
  on its own named camera view.
- tools: `check.mjs --params "dusk=1&season=autumn"` for variant screenshots,
  `inkcity.mjs --work DIR` to keep several places side by side.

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
- ROADMAP v2: rendered-detail gap analysis and P4–P7 plan: facade/roof
  vocabulary, street life & shadows, seasons/weather/water/cameras/legend,
  per-place landmark craft.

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
