# AGENTS.md

Working notes for anyone — human or agent — changing this codebase. The README is
the user-facing introduction; this file is the engineering reference. If you are
about to modify something, read the relevant section here first.

## What this is

Spore Floor is a browser-based house layout editor in the spirit of draw.io: shapes
are dragged from a left palette onto a snap-to grid, and property chips are dragged
onto those shapes to restyle them. Walls are not drawn — they are derived from the
rooms.

**Vanilla HTML/CSS/JS. No build step, no bundler, no framework, no package manager,
no CDN, no backend, no network calls at runtime.** That is a design constraint, not
an accident. Do not introduce a dependency, a build pipeline, or a fetch to a
third-party host.

- License: **Unlicense** (public domain). Anything contributed is dedicated to the
  public domain.
- Repo: `github.com/mushroomhollow/spore-floor`
- Published image: `ghcr.io/mushroomhollow/spore-floor`

## Hard rules

1. **No personally identifying information, ever.** This repo is public. Never commit
   a real address, a real house layout, a LAN IP, an internal hostname, a port from
   someone's dev setup, a personal email, a token, or a screenshot of a real home.
   Sample plans and screenshots must be generic.
2. **No new dependencies.** No npm install, no CDN `<script>`, no vendored library.
   The whole app is four files.
3. **No build step.** `index.html` opened from disk must work. Anything that requires
   a compile step to run is wrong here.
4. **No network calls.** The app must run fully offline. The only external URL in the
   tree should be the SVG namespace (`http://www.w3.org/2000/svg`), which is an
   identifier, not a request.
5. **No tracking, no analytics, no telemetry.**
6. **Real house layouts are test fixtures, not content.** If someone drops a real
   `*.json` plan into the working tree for a screenshot or a bug repro, add it to
   `.git/info/exclude` (never to the committed `.gitignore` — that would leak the
   filename) and delete it when you are done.

## Layout

| Path | Role |
|---|---|
| `index.html` | Markup, toolbar, and the SVG `<defs>` floor patterns |
| `styles.css` | All styling |
| `js/library.js` | `window.FP` — data + drawing: materials, floor patterns, room types, paints, furniture, openings, palettes, SVG helpers |
| `js/app.js` | `window.FPApp` — state, rendering, interaction, panels, save/load/export |
| `Dockerfile` | `nginx:1.27-alpine` plus the four source files. That is the whole image |
| `docker-compose.yml` | One service. `SPORE_FLOOR_PORT` / `SPORE_FLOOR_IMAGE` overrides |
| `deploy/nginx.conf` | Static host config: no listings, no banner, cache headers, `/healthz` |
| `deploy/proxmox-lxc.sh` | Creates a Proxmox LXC, installs Docker, clones and starts the app |
| `deploy/test-proxmox-lxc.sh` | Tests for the installer. Needs no Proxmox host and no root |
| `.github/workflows/build.yml` | Syntax check, then build and publish the image to GHCR |
| `docs/` | Screenshots used by the README. Not shipped in the image |

There is no test suite for the app itself — it is UI, and it is exercised by hand.
There is one for the installer: `deploy/test-proxmox-lxc.sh` (see below). CI runs a
syntax check, a file-existence check, and that installer test.

## Running and checking your work

There is nothing to build. Serve the directory and open it:

```sh
python3 -m http.server 8080     # http://localhost:8080/
```

Opening `index.html` directly works too. All paths are relative, so the app runs at a
domain root or a subdirectory alike.

Before committing:

```sh
node --check js/app.js && node --check js/library.js
docker compose config --quiet
bash -n deploy/proxmox-lxc.sh
nginx -t -c <a wrapper that includes deploy/nginx.conf>   # if you touched it
```

`nginx -t` needs the config inside an `http {}` block and a writable `pid` path; a
`server {}` snippet alone will not validate on its own.

`proxmox-lxc.sh` has its own tests, and they need no Proxmox host and no root:

```sh
./deploy/test-proxmox-lxc.sh
```

It stubs `pct`, `pveam`, `pvesh` and `id` on `PATH` so the installer runs end to end
and does nothing real, then asserts on the commands it built — the net0 spec, the
feature flags, whether it builds or pulls, that `--update` resets *and* pulls, and that
an unmanaged app dir is refused rather than deleted. `STUB_EXISTS=1` makes `pct status`
succeed, `STUB_CHECKOUT=1` makes the app dir a git clone, and `STUB_FOREIGN=1` makes it
non-empty and unmanaged; between them the create, existing, update and refuse branches
are all covered. CI runs it. Extend it when you add a flag: it is the only thing
standing between a deploy regression and someone's Proxmox host.

## Data model

Every canvas item is one flat object:

```js
{ id, type, x, y, w, h, rot, label, props }
```

- `type` is `room`, `wall`, `furn`, `open` or `text`.
- Coordinates and sizes are **inches**, always. There is no unit conversion layer.
- `props` carries the restyleable bits: `roomType`, `floor`, `paint`, `material`,
  `furn`, `open`, `thickness`, `cut`, `cutSize`, `joins`.
- `props.joins` is `{ [neighbourId]: 'open' | 'wall' }` — the per-neighbour override.
- `rot` is degrees. Rotated rooms are excluded from wall generation.

The document is:

```js
{ app, version, name, nextId, activeFloor, floors: [ { id, name, elements } ] }
```

`version` is 2. `doc.elements` is a **non-enumerable getter/setter onto the active
floor**, not a stored array — every call site keeps working untouched, and serialising
writes `floors` only so the active floor is never duplicated.

`adoptDoc()` accepts the older flat `{elements: [...]}` shape and wraps it into a
single Floor 1, and fills in missing floor ids/names. Keep that path working; it is
the only upgrade route for plans saved before floors existed.

Note the **two different persisted shapes**, which is deliberate:

- `localStorage` (`STORE_KEY = 'spore-floor.v1'`) stores `{floors, activeFloor,
  nextId, view}` — the view is kept so a reload restores your zoom.
- **Save** writes the export JSON, which carries `app`/`version`/`name` and no view.

## How the app is put together

`init()` grabs the SVG layers, wires `bindCanvas()`, `bindPalette()`, `bindPanel()`,
`bindFloors()` and `bindToolbar()`, then loads `localStorage` or falls back to
`demoPlan()`, and finally calls `render()`, `renderPanel()`, `renderFloors()` and
`fitView()`.

`render()` is the single render entry point and runs on every pointermove during a
drag, so **keep it cheap**. Anything expensive must be hoisted out or cached.

`FPApp` exposes only: `doc`, `view`, `render`, `fitView`, `exportPng`, `exportSvg`,
`exportJson`, `importJson`, `addShapeAtCenter`. The selection is not exposed — drive
it through real pointer events.

### The view

The view is `{ x, y, scale }`, applied as a `translate(x,y) scale(s)` on the
`#el-layer` group. Zooming never touches the model. Screen = `view.x + planX * scale`.

`BASE_PPI = 8` px per inch, and the `100%` button sets `view.scale = BASE_PPI`.
Changing `BASE_PPI` changes what the zoom readout means.

### Constants

| Constant | Value | Meaning |
|---|---|---|
| `BASE_PPI` | 8 | px per inch at 100% zoom |
| `WALL_T` | 4 | wall thickness, inches, centred on the room line |
| `WALL_TOL` | 0.5 | how close rooms must be to count as touching |
| `SNAP_PX` | 7 | neighbour-snap threshold, screen px |
| `HANDLE` | 9 | resize handle size, px |
| magnet radius | ~48 | screen px, for latching an opening to a wall |

Magnet and snap thresholds are in **screen** pixels, so they feel identical at every
zoom.

## Features, and how they actually work

### Grid, snap and zoom

The grid is drawn at the grid unit itself, never a coarser substitute, in three
weights: the unit, every 12 units, every 120 units. Each weight fades out when it
gets too dense to draw honestly. The status bar reads `grid 1" (zoom in to see it)`
when a cell is under 1.5 px.

Snapping is per axis, so you can be grid-snapped horizontally and neighbour-snapped
vertically in one drag. Neighbour snapping is checked from the **raw** pointer
position, not the grid-snapped one — otherwise a coarse grid unit can pull a shape
out of reach of its neighbour before the check runs.

### Walls are derived

`roomEdges()` → `autoWallSegments()` → `mergeCollinear()` → `autoWallsSvg()`.

Walls are emitted wherever the space on the other side of a room edge is open or
belongs to a different room type. Same-type neighbours within `WALL_TOL` suppress the
wall and merge into one room with one label. Collinear runs merge into single
rectangles, and each run is extended half a wall thickness past its ends so corners
and T-junctions close up.

Walls live in `#el-layer .auto-walls` and are never elements: they cannot be
selected, moved or deleted. That is intentional — the user asked for walls to be
purely visual.

`mergeCollinear()` groups by the **infinite line** a run lies on, not by "horizontal
or vertical", which is what lets 45° chamfers merge like any other edge.

Room outlines are drawn from `roomPolygon()`, not from four axis-aligned sides, so
clipped corners need no special casing anywhere.

### Joins and labels

Two separate predicates, and conflating them is a bug:

- `pairOpen(a, b)` drives **walls**. Auto rule: same type → open, different → wall. An
  explicit `props.joins[otherId]` on either side wins.
- `pairSharesLabel(a, b)` drives **names**. It ignores an explicit "Open" between
  different types and only lets an explicit "Wall" split a same-type pair.

| Situation | Wall | Names |
|---|---|---|
| Same type, no override | none | one (merged) |
| Same type, forced **Wall** | yes | two |
| Different types, forced **Open** | none | two |
| Different types, no override | yes | two |

That table is the specification. An open wall does **not** merge two rooms — a hallway
opening into a living room is still a hallway and keeps its name.

`roomKey(e)` decides what "same type" means: a palette room uses `props.roomType`, a
blank room you typed a label into falls back to its label. Both must keep working so a
palette Sunroom merges with a hand-labelled "Sunroom".

### 45° corner cuts

Room settings has four toggles (TL/TR/BL/BR) and a cut size, stored as `props.cut` and
`props.cutSize`. The cut is capped at half the room's shorter side so two cuts on the
same side can never meet.

**Watch the winding in `roomPolyLocal()`.** Each clipped corner emits the point where
it meets the edge being *left*, then the point where it meets the edge being
*entered*, in that order. The top-left corner's "entered" point closes the loop rather
than sitting second; put it second and the outline draws a diagonal straight across
the room.

### Openings

`attachOpeningToWall(e, refX, refY, sideX, sideY)` latches a door or window to the
nearest wall: squared to the wall direction, its band straddling the wall centreline,
slid along the wall but clamped so it never overhangs the ends. An opening wider than
its wall gets centred instead. Dragging re-latches; dragging away from every wall
releases it.

**The mouse picks the swing side.** Drop above a horizontal wall and the door swings
up; below and it flips. Landed exactly on the wall line it keeps its current facing.

`band(w, h)` on each `FP.OPENINGS` entry reports where the wall band sits inside the
symbol — doors put it along the bottom edge, windows and sliders span the whole box.
That is what lets one attach routine handle every opening type. **A new opening type
without a `band` is treated as centred.**

The rotate handle re-latches too, and is placed on the width edge the width dimension
line is *not* using (`dimEdgePick()` is shared with `boxOverlay()`) — without that, a
90°-rotated square ties on "lowest edge" and the handle hides under the dimension
plate, ~5 px away and effectively ungrabbable.

### Dimensions

Selecting a shape shows an amber width line and a blue height line, each with end
ticks and a plate reading inches plus feet-inches (`216" (18'0")`). Both re-read
continuously while dragging a resize handle.

Lines are pinned to the edge that sits **visually lower** (width) and **visually left**
(height), so a shape rotated 180° does not flip its annotations.

### Floors

`doc.floors` is an ordered array; the array order **is** the vertical stacking order
(the ghost shows the floor before the active one). A new floor is appended, never
sorted into place.

Floor ids are `f1`, `f2`, … on a monotonic counter restored to the high-water mark on
load. **Ids are never reused** — joins, the ghost and element references all key off
them, so a reused id is silent corruption. The *display name*, by contrast, is the
lowest unused "Floor N", so deleting Floor 2 and adding another gives Floor 2 back.

Undo snapshots the whole document including `activeFloor`. Switching floors
deliberately clears the undo history.

Per-floor item counts are refreshed in place by `updateFloorCounts()` from `render()`
rather than by rebuilding the tab bar — `render()` runs on every pointermove, so
rebuilding would thrash the DOM and drop hover state mid-drag.

**Ghost of the floor below** (toolbar ⧉, or `B`) draws the storey underneath at
`opacity .22`, grayscale, `pointer-events: none`. Its walls are derived from *its own*
rooms, and it skips text and labels — doubled text at low opacity is noise. The ghost
joins the snap targets, with violet (`#8b5cf6`) guides instead of pink (`#ff3b8d`).

The ghost is screen-only: `buildSvg()` (used by both SVG and PNG export) builds from
`elementsHtml()`, so a ghost can never be baked into an export. Keep it that way.

`roomList()`, `roomEdges()`, `autoWallSegments()` and `autoWallsSvg()` all take an
optional element list so they can derive walls for a non-active floor. Called with no
argument they use the active floor.

### Save, load, export

- Autosave to `localStorage`, debounced through `saveTimer`.
- **Save** downloads the plan JSON; **Load** reads one back via `importJson()` →
  `adoptDoc()`.
- **PNG** rasterises at 3x; **SVG** writes a vector file.

## Recipes

**Add a room type** — add it to `ROOM_TYPES` **and** to `ROOM_SIZES` in
`js/library.js`. A type missing from `ROOM_SIZES` silently falls back to 144×132.

**Add furniture** — add to `FURNITURE` (grouped by category, which also sets the
palette group) and make sure it lands in `FURN_BY_ID`.

**Add an opening** — add to `OPENINGS` with a `draw` **and** a `band`.

**Add a palette entry** — it must name a real `FURN_BY_ID` / `OPEN_BY_ID` id. See the
gotcha below; a bad id takes the whole page down.

**Add a keyboard shortcut** — add it in `onKeyDown` and confirm it actually fires (see
the gotcha below).

## Gotchas

**The element layer must carry the view transform.** `render()` sets
`transform="translate(x,y) scale(s)"` on `#el-layer`. Without it, elements draw at
1 inch = 1 px in the top-left corner while the grid and handles render correctly — the
plan looks like a tiny minimap stuck in the corner.

**Render order is three passes.** `elementsHtml()` emits all room fills, then walls /
furniture / openings / text, then room labels last (in `#el-layer .el-label` groups
with `pointer-events="none"`). Room labels must come last or furniture dropped in a
room buries the room name.

**Rotated labels are counter-rotated.** `labelBlock()` adds `rotate(180 ...)` when an
element sits between 90° and 270°, so a flipped sofa does not show upside-down text.

**Keyboard handlers must be registered.** `onKeyDown`/`onKeyUp` are wired up in
`bindCanvas()` via `document.addEventListener`. They were once defined but never
registered, which silently killed every shortcut with no error. If you add one, check
it fires.

**The grid and the snap must stay the same number.** `renderGrid()` draws at
`gridStep` and `snapVal()` rounds to `gridStep`. If the grid ever draws at a coarser
substitute, shapes land between the visible lines and it reads as "not snapping". Fade
a weight out instead of substituting a coarser one.

**`shapeIcon()` looks palette entries up in `FP.FURN_BY_ID` / `FP.OPEN_BY_ID`.** An
entry naming an id that is not in the catalogue throws inside `buildShapePalette()`,
which aborts `init()` and leaves the entire page inert — empty palettes, no grid,
nothing selectable. Both lookups are guarded now; keep the catalogues in sync.

**Mutate, then `pushUndo()`.** The convention throughout `app.js` is that the entry at
the top of the undo stack is the state *after* a change. Snapshotting first leaves the
new value out of the history and makes redo restore the old one.

**Room strokes are dropped while auto walls are on.** A per-room outline would redraw
the very edges that must stay open between same-type rooms and defeat the merge. With
auto walls off, per-room outlines come back.

**A whole house and a 1-inch grid cannot both fit on screen.** A 12 ft room is 144
squares across. Zoom out to see the plan, zoom in to place things to the inch. This is
why the status bar has the `(zoom in to see it)` note rather than the app pretending.

## Deployment

The app is static files, so a deployment is "serve this directory".

**Docker** — `docker compose up -d --build`, published on `SPORE_FLOOR_PORT`
(default 8080 → container 80). A `.env` beside the compose file is picked up
automatically; setting `SPORE_FLOOR_IMAGE` runs a published image instead of a local
build.

**Proxmox VE** — `deploy/proxmox-lxc.sh` has three modes, and one provisioning path
serves all of them:

| Invocation | What it does |
|---|---|
| (no target flag) | on a Proxmox host: creates a container, then provisions it |
| `--existing ID` | provisions a container that already exists (API-created, GUI, by hand) |
| `--local` | provisions the machine the script is running on |

Only container creation needs `pct`/`pveam` and root on the host; everything after it
is ordinary Debian provisioning, which is why `--existing` and `--local` exist at all.
`run()` / `run_sh()` / `put_tree()` route through either `pct exec` or a local shell,
so there is a single code path rather than three.

Five things here are easy to get wrong:

- **`keyctl=1` is opt-in (`--keyctl`), not a default.** Docker runs inside an LXC with
  `nesting=1` alone. Proxmox refuses to set any feature flag other than `nesting`
  unless the caller is `root@pam`, so including `keyctl` unconditionally makes the
  script fail at container creation for anyone driving Proxmox through the API — with
  an error about feature flags that has nothing to do with what they asked for.
- **`--ip` requires both `--gw` and `--nameserver`, and both are errors, not
  warnings.** DHCP is what normally supplies DNS, so a static address without a
  nameserver leaves the container resolving nothing — and the create path waits on a
  DNS lookup, so warning and continuing would mean a guaranteed failure 60 seconds
  later, reported as a DNS problem rather than as the missing flag. Fail immediately
  instead. The container and network flags are create-only and labelled that way.
- **It runs the published image by default; `--build` is opt-in.** CI already built and
  validated that artifact — building on every install is slower and ships something CI
  never checked. `--local-dir` implies `--build`, since the checkout is the point.
- **`--update` resets *and* pulls.** The repo reset alone would only change the compose
  file, because the app ships **inside the image** — compose's default `pull_policy` is
  `missing`, so `up -d` would happily relaunch the same old build while reporting
  success. The repo is synced with `git fetch --depth 1` + `git reset --hard
  FETCH_HEAD`, never `git pull`: a `--depth 1` clone cannot pull once upstream history
  has been rewritten, and the error gives no hint that reset is the fix.
- **The app dir is never deleted silently.** `$APP_DIR` existing and not being a git
  checkout means somebody put something there — a `--local-dir` install, or an
  operator's own `.env` or compose override. Cloning over it would be data loss, so the
  script refuses and requires `--force`. The first version `rm -rf`'d it.

**CI** — `.github/workflows/build.yml` runs a `validate` job (JS syntax, referenced
files exist, compose config) and then a `publish` job that builds and pushes to GHCR.
The image name comes from `github.repository`, lowercased, so a fork publishes to its
own namespace without edits.

**Storage** — plans live in the browser's `localStorage` for that origin. Nothing is
stored server-side, which is why there is no backend and no data to migrate. Changing
origin (or the `STORE_KEY`) gives you a different, empty plan.

## Style

- `js/app.js` is one IIFE with section banners. Match the surrounding style.
- `var`, not `let`/`const`, in both JS files — it is the existing convention.
- Prefer extending an existing function over adding a parallel one.
- Comments explain *why*, not *what*. Several in this tree encode a bug that was
  actually hit; leave those alone.
- Commit messages: a short imperative subject, then a body that says what changed and
  why. The history is the changelog.
