# Spore Floor

A drag-and-drop house layout builder in the style of draw.io: a palette of shapes
on the left that you drag onto a snap-to grid, and a palette of **property chips**
you drag onto those shapes to restyle them.

Plain HTML/CSS/JS — no build step, no framework, no CDN, no backend, no tracking.
Everything runs in the browser and your plan is saved to `localStorage`.

## Running it

There is nothing to build. Pick whichever suits you:

**Open it directly** — open `index.html` in a browser. No server required.

**Any static file server** — the repo is just static files, so anything works:

```sh
python3 -m http.server 8080     # then  http://localhost:8080/
```

**Docker** — one command, see [Deployment](#deployment).

All paths inside the app are relative, so it works served from a domain root or from
a subdirectory alike.

## The two palettes

**Shapes** (top left) — everything is dragged in. Nothing is drawn.

| Group | Contents |
|-------|----------|
| Rooms | Blank Room plus 24 room types (Living Room, Kitchen, Bathroom, Garage, Stairs, Closet, ...), each with a sensible default size |
| Doors & Windows | Door, 30" door, double door, two windows, sliding door, garage door |
| Beds, Seating, Tables, Kitchen, Bath, Storage, Appliances, Decor, Outdoor, Columns & Stairs | 48 furniture and fixture shapes, drawn as top-down plans |

80 shapes total. There is a filter box above the list — type `bed`, `sink`, `sofa`,
`door` and the tree narrows to matches. Walls are **not** in the palette; they are
generated from the rooms (see below).

**Properties** (bottom left) — drag a chip onto a shape on the grid:

| Chip group | Effect on the shape you drop it on |
|------------|-----------------------------------|
| Room type | Sets the label, the flooring and the wall paint in one drop |
| Flooring | Swaps the SVG pattern fill — hardwood, laminate, tile, mosaic, carpet, vinyl, concrete, stone, grass, none |
| Wall paint | Retints the room outline and wall segments |
| Material | Retints a furniture item's wood / fabric / leather / metal / stone / white / dark palette |

A toast confirms each drop (`Living Room - floor set`).

## Live dimensions

Select a shape and two dimension lines appear:

- an **amber** line along the width edge, carrying the width
- a **blue** line along the height edge, carrying the height

Each line has end ticks and a plate with the number in inches and feet-inches
(`216" (18'0")`). Both re-read continuously while you drag a resize handle, so the
number changes as the shape changes.

Placement is pinned to the edge that sits **visually lower** (width) and **visually
left** (height), so a shape rotated 180° still gets its width line below it and its
height line to its left rather than flipping. The right-hand panel shows the same
pair under the X/Y/W/H fields.

Wall segments get a single length plate instead, since a wall has a length and a
thickness rather than a width/height pair.

## Snap to other shapes

Separate from the grid snap, and on by default. While you drag a shape (or a
selection) or pull a resize handle, its edges and centre lines are compared against
the edges and centres of every other shape. If one comes within ~7 px it snaps
flush and a pink dashed **guide** shows what it lined up with. Toggle it from the
toolbar (`◎`) or with `S`.

Dropping a shape from the palette counts as placing, so it snaps the same way rather
than only landing on the grid.

Snapping is checked from the *raw* pointer position, not the grid-snapped one, so a
coarse grid unit can't pull a shape out of reach of its neighbour before the check
runs. If no neighbour is near, the grid snap applies as the fallback — per axis, so
you can be grid-snapped horizontally and neighbour-snapped vertically in one drag.

Matching covers left / centre / right and top / middle / bottom of both shapes, so
you can align centres as well as edges. Resize snapping applies to unrotated shapes
only, since a rotated edge lives in its own frame.

**While the ghost is showing, the floor below joins the snap targets**, so an upper
storey can be laid out squarely over the one beneath it. Those guides are drawn in
violet (`#8b5cf6`) instead of pink, so you can tell at a glance that you are aligning
to another storey rather than to something on this one. Toggling the ghost off — or
the `◎` snap toggle — removes them.

## Auto-generated walls and merged rooms

Walls are **derived, not drawn**. Every room edge is walked and a wall is emitted
wherever the space on the other side is open, or belongs to a different room type.
A wall on a boundary between two rooms of the **same type** is suppressed, so two
attached Sunrooms read as one room — no dividing wall, and one label between them.

Walls are rendered as a layer (`#el-layer .auto-walls`), never as elements: they
cannot be selected, moved or deleted. Each wall is **4 in thick** (`WALL_T`),
centred on the room line so it sits 2 in either side of it. Collinear runs are
merged into single rectangles and each run is extended half a wall thickness past
its ends so corners and T-junctions close up. Toggle the layer with the toolbar
`▤` button or `W`.

**How rooms are identified as "the same".** A palette room carries
`props.roomType`; a Blank Room you label by hand falls back to its label. So a
palette Sunroom and a blank room you typed "Sunroom" into merge correctly. Rooms
merge when they touch (within 0.5") and their type matches — a 2" gap keeps them
separate.

**Room strokes are dropped while auto walls are on.** A per-room outline would
redraw the very edges that must stay open between same-type rooms and defeat the
merge. Turn auto walls off and the per-room outlines come back.

## 45-degree corner cuts

A room is a rectangle until you clip a corner. Room settings has four toggles
(TL / TR / BL / BR) and a cut size; tick one and that corner becomes a 45-degree
face. Tick all four and the room is an octagon.

Almost nothing else needed changing to make the walls follow. `autoWallSegments()`
now walks the edges of `roomPolygon()` instead of four axis-aligned sides, and
`mergeCollinear()` groups runs by the infinite line they lie on rather than by
"horizontal or vertical" — so a chamfer is just another edge, and 45-degree runs
merge like any other. `roomsTouch()` compares outlines too, so a corner that has
been clipped away no longer counts as touching a neighbour.

Merging behaves: two same-type rooms joined along a wall stay open right up to
where one of them is clipped, then a wall appears for the rest.

Openings square up to whatever angle the wall is. A door dropped on a chamfer
latches at 45 or 225 degrees, its band straddles the chamfer centreline, and the
swing still follows the mouse across the diagonal.

The cut is capped at half the room's shorter side, so two cuts on the same side can
never meet in the middle.

Watch the winding when editing `roomPolyLocal()`: each clipped corner emits the
point where it meets the edge being *left* and the point where it meets the edge
being *entered*, in that order. The top-left corner's "entered" point closes the
loop rather than sitting second — put it second and the outline draws a diagonal
straight across the room.

## Openings attach to walls

Drop a door or window anywhere near a wall and it latches onto it: squared to the
wall's direction, its opening band straddling the wall centreline, slid along the
wall to wherever you dropped it but clamped so it never overhangs the wall's ends.
An opening wider than the wall it lands on gets centred on it instead.

Dragging an opening re-latches it the same way; dragging it away from every wall
releases it and leaves it exactly where you dropped it. With auto walls off there is
nothing to attach to, so openings just land where they are dropped.

**The mouse picks which way it swings.** Drop a door above a horizontal wall and it
swings up; drop it below and it flips over. Same left/right on a vertical wall. While
dragging, moving the pointer across the wall flips the door live, so you can see the
swing before letting go. Landed exactly on the wall line, it keeps whichever way it
already faces.

The rotate handle re-latches too: drag it and the door stays on the wall, squaring up
to whichever side you dragged toward, rather than drifting off at an angle that an
axis-aligned wall cannot have.

**The rotate handle never shares a side with the width dimension line.**
`dimEdgePick()` chooses which edges the dimension lines hang off and is shared by
`boxOverlay()`, which puts the handle on the width edge the width line is *not*
using. Without that, a 90°-rotated square ties on which edge is "lowest" and the
handle ends up underneath the dimension plate, ~5 px apart and effectively
ungrabbable.

The magnet radius is ~48 screen pixels, so it feels the same at every zoom.
`band(w, h)` on each entry in `OPENINGS` (`js/library.js`) reports where the wall
band sits inside the symbol — doors draw it along the bottom edge, windows and
sliders span the whole box — which is what lets one attach routine handle every
opening type. Add a new opening type and give it a `band` or it will be treated
as centred.

**Per-neighbour join control.** Select a room and the right panel lists every room
it touches, each with an **Auto / Wall / Open** control:

- **Auto** (default) — same type joins, different type walls. This is the automatic
  rule, and what you get if you never touch it.
- **Wall** — force a wall on that edge even if the types match.
- **Open** — force no wall even if the types differ.

That is what makes an L-shaped room work. Two rectangles of the same type forming
one L join along their shared seam by default, while a *third* same-type room
touching the L can be walled off — type alone cannot express "join this neighbour
but not that one". Overrides are stored per room as `props.joins[neighbourId]`, and
either side of a pair can carry one.

**Walls and labels answer different questions.** Opening a wall does not merge two
rooms — a hallway that opens into a living room is still a hallway and keeps its
name. `pairOpen()` drives the walls; `pairSharesLabel()` drives the labels, ignoring
an explicit "Open" between different types and letting only an explicit "Wall" split
a same-type pair. So:

| Situation | Wall | Names |
|---|---|---|
| Same type, no override | none | one (merged) |
| Same type, forced **Wall** | yes | two |
| Different types, forced **Open** | none | two |
| Different types, no override | yes | two |

Adding a new room type means adding it to `ROOM_TYPES` **and** to `ROOM_SIZES` in
`js/library.js`; a type missing from `ROOM_SIZES` silently falls back to 144x132.

Rotated rooms are excluded from wall generation — their edges are not axis-aligned.

## Controls

| Key | Action |
|-----|--------|
| `V` | Select |
| `H` | Pan (or hold space, or middle-drag) |
| `T` | Text label |
| `M` | Measure two points |
| `X` | Delete tool |
| `G` | Toggle grid |
| `S` | Toggle snap to other shapes |
| `W` | Toggle auto-generated walls |
| `F` | Fit to view |
| `Del` | Delete selection |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `Ctrl+D` | Duplicate |
| `Ctrl+A` | Select all |
| `Ctrl+S` | Save as JSON |
| Arrows | Nudge 1" (`Shift` = one grid step) |

- Drag a shape from the palette onto the canvas; double-click a palette item to drop
  it in the middle of the view.
- Selected shapes get 8 resize handles plus a rotate handle. Rotation snaps to 15°;
  hold `Alt` for free rotation.
- Double-click a shape on the canvas to rename it.
- Scroll to zoom at the cursor; shift-scroll to pan.
- The right panel gives exact X / Y / W / H, rotation, wall thickness, room type,
  flooring, paint and material for the selection.

## Units, grid and snap

Model units are **inches**. One grid square is one **grid unit**, and the snap
increment is that same unit — so a shape's edge always lands exactly on a grid line.
The unit comes from the toolbar selector: **1 in** (default), 3 in, 6 in, 12 in.
The right panel's Snap field sets the same value when nothing is selected.

The grid is drawn at the unit itself, never a coarser substitute, in three line
weights: the unit, a mark every 12 units (a foot, at the default), and a coarse mark
every 120 units. Each weight fades out as it gets too dense to draw honestly, so the
grid never collapses into a solid block.

Zoom is calibrated so **100% = 8 px per inch**, which makes a 1-inch cell a clearly
visible 8 px square. Zoomed out over a whole house a 1-inch cell is well under a
pixel, so the status bar reads `grid 1" (zoom in to see it)` and only the foot lines
draw. Scroll in, or press the `100%` button, and the 1-inch squares appear.

A whole house and a 1-inch grid cannot both fit on screen — a 12 ft room is 144
squares across. Zoom out to see the plan, zoom in to place things to the inch.

## Floors

A plan is one or more storeys. The bar along the bottom lists them with their item
counts: click a tab to switch, **+ Floor** to add an empty one, and the **×** on the
active tab to remove it (it only appears once there is more than one floor, and it
asks before discarding a floor that has anything on it).

Each floor keeps its own element list, so switching is instant and nothing is
shared. The whole document is one file — **Save** writes every floor and **Load**
restores them, including which one was open.

`doc.elements` is a non-enumerable getter/setter onto the active floor rather than
a stored array. Every existing call site — rendering, wall generation, hit testing,
palette drops, the property panel — keeps working untouched, and serialising the
document writes `floors` only, so the active floor's contents are never duplicated.

Files from before floors existed still load: `adoptDoc()` wraps a flat top-level
`elements` array into a single Floor 1. It also accepts `{floors:[...]}` and fills in
any missing ids or names.

Undo snapshots the whole document including `activeFloor`, so undoing past a floor
switch puts you back on the floor you were on. Switching floors deliberately resets
the undo history — stepping back through edits made on another storey would be more
confusing than helpful.

**Ghost of the floor below.** The ⧉ toggle in the toolbar (or `B`) draws the storey
underneath faintly behind the active one, so rooms can be lined up across storeys.
It shows that floor's own rooms, walls and furniture — the walls are derived from
*its* rooms, not the active floor's — and skips text and labels, because doubled
text at low opacity is noise and the outlines are what you actually align to.

The button disables itself on the bottom storey, where there is nothing below. The
ghost is screen-only: `buildSvg()` — used by both SVG and PNG export — builds from
`elementsHtml()`, so a ghost can never end up baked into an exported file.

`roomList()`, `roomEdges()`, `autoWallSegments()` and `autoWallsSvg()` all take an
optional element list so they can derive walls for a floor that is not the active
one. Called with no argument they use the active floor, as before.

Floor ids are `f1`, `f2`, … and the counter is restored to the highest id seen on
load, so adding a floor after deleting one cannot reuse an id and collide.

**Renaming.** Double-click a floor tab and it turns into a text field — Enter or
clicking away commits, Escape cancels. The no-selection panel also carries a
"Floor name" row for the active floor. Names are free text up to 40 characters and
are undoable, and a blank or whitespace-only name is rejected.

A new floor is named by the lowest unused "Floor N" rather than from the id counter,
so deleting Floor 2 and adding another gives Floor 2 back instead of Floor 5. Ids
stay on a monotonic counter and are never reused — joins, the ghost and element
references all key off ids, so a reused id would be silent corruption.

A new floor is *appended*, not inserted by name. The array order is the vertical
stacking order (the ghost shows the floor before the active one), so sorting by name
would break that.

When renaming, apply the new name *before* calling `pushUndo()`. The convention
throughout this file is mutate-then-snapshot (`addElement` does it that way), so the
entry at the top of the undo stack is the state *after* a change and the one below it
is the state before. Snapshotting first leaves the new value out of the history
entirely and makes redo restore the old name.

The per-floor counts are refreshed in place by `updateFloorCounts()` from `render()`
rather than by rebuilding the tab bar: `render()` runs on every pointermove, so
rebuilding would thrash the DOM and drop hover state mid-drag.

## Save / export

- Autosaves to `localStorage` as you work — reload and your plan is still there.
- **Save** downloads a `.json` plan; **Load** reads one back.
- **PNG** rasterises at 3x, **SVG** writes a vector file.
- **Clear** empties the plan.

## Deployment

The app is static files, so a deployment is just "serve this directory". The repo
ships a container and a Proxmox installer for convenience.

### Docker

```sh
docker compose up -d --build        # then open http://localhost:8080/
```

Change the published port with `SPORE_FLOOR_PORT`:

```sh
SPORE_FLOOR_PORT=9000 docker compose up -d --build
```

Without compose:

```sh
docker build -t spore-floor .
docker run -d --name spore-floor -p 8080:80 --restart unless-stopped spore-floor
```

A `.env` file beside `docker-compose.yml` is picked up automatically:

```
SPORE_FLOOR_PORT=8080
SPORE_FLOOR_IMAGE=ghcr.io/mushroomhollow/spore-floor:latest
```

Setting `SPORE_FLOOR_IMAGE` runs a published image instead of a local build —
`docker compose pull && docker compose up -d`.

The image is `nginx:alpine` plus the four source files, listening on port 80 and
answering `/healthz` with `ok`. There is no backend and no server-side storage, so
there is nothing to configure and no data to migrate.

### Proxmox VE

`deploy/proxmox-lxc.sh` creates an unprivileged Debian LXC, installs Docker, clones
the repo and starts the app. Run it on the Proxmox **host** as root:

```sh
bash -c "$(curl -fsSL https://raw.githubusercontent.com/mushroomhollow/spore-floor/main/deploy/proxmox-lxc.sh)"
```

Or from a checkout, with options:

```sh
./deploy/proxmox-lxc.sh --ctid 210 --hostname spore-floor --port 8080
```

`--help` lists them all. The container is created with `nesting=1,keyctl=1`, which is
what Docker needs inside an LXC. Re-running against an existing id stops unless
`--destroy` is passed. `--local-dir PATH` pushes a local checkout instead of cloning,
which is useful before the repo is public.

### Updating

```sh
git pull
docker compose up -d --build
```

### TLS / reverse proxy

Put it behind whatever you already run — Caddy, Traefik, nginx, a Cloudflare tunnel.
Point it at the container port; the app needs no configuration and is happy at a
domain root or a subpath.

### A note on storage

Plans live in the browser's `localStorage` for that origin, not on the server.
Clearing site data clears the plan, and moving from `http://host:8080` to
`https://floor.example.com` gives you a different, empty one. Use **Save** to keep a
`.json` copy of anything you care about.

## Files

| File | What it is |
|------|------------|
| `index.html` | Markup, toolbar, and the SVG `<defs>` floor patterns |
| `styles.css` | All styling |
| `js/library.js` | Data + drawing routines: materials, floors, room types, paints, furniture, openings, shape palettes |
| `js/app.js` | State, rendering, interaction, panels, save/load/export |
| `Dockerfile` | nginx:alpine plus the four source files — that is the whole image |
| `docker-compose.yml` | One-service compose file |
| `deploy/nginx.conf` | Static host config: no listings, no server banner, cache headers, `/healthz` |
| `deploy/proxmox-lxc.sh` | Creates a Proxmox LXC and installs the app into it |
| `.github/workflows/build.yml` | Syntax check, then build and publish the image to GHCR |

### Model

Every canvas item is one object:

    { id, type, x, y, w, h, rot, label, props }

`type` is `room`, `wall`, `furn`, `open` or `text`. Coordinates are inches.
`props` carries the restyleable bits (`floor`, `paint`, `material`, `roomType`,
`thickness`, `cut`, `cutSize`, `joins`, ...). The view is a translate+scale on the
`#el-layer` group, so zooming never touches the model.

The saved JSON is `{ app, version, name, nextId, activeFloor, floors }`, where each
floor is `{ id, name, elements }`. Files from before floors existed, with a flat
top-level `elements` array, still load and are wrapped into a single floor. Inside
the app `doc.elements` is a proxy onto the active floor rather than a stored array.

## Gotchas when editing

**The element layer must carry the view transform.** `render()` sets
`transform="translate(x,y) scale(s)"` on `#el-layer`. Without it, elements render at
1 inch = 1 pixel in the top-left corner while the grid and selection handles are drawn
at the correct zoom — the plan looks like a small minimap stuck in the corner with
nothing on the grid.

**Render order is three passes.** `elementsHtml()` emits all room fills, then walls /
furniture / openings / text, then room labels last (in `#el-layer .el-label` groups
with `pointer-events="none"`). Room labels must come last or furniture dropped in a
room buries the room name.

**Rotated labels are counter-rotated.** `labelBlock()` adds `rotate(180 ...)` to the
text when an element sits between 90° and 270°, so a flipped sofa does not show
upside-down text.

**Keyboard handlers must be registered.** `onKeyDown`/`onKeyUp` are wired up in
`bindCanvas()` with `document.addEventListener`. They were once defined but never
registered, which silently killed every shortcut (Ctrl+Z, Delete, tool keys) with no
error. If you add a shortcut, check it actually fires.

**The grid and the snap must stay the same number.** `renderGrid()` draws lines at
`gridStep` and `snapVal()` rounds to `gridStep`. If the grid ever draws at a coarser
substitute than the snap (as it did when it auto-stepped to 6" or 24" cells), shapes
land between the visible lines and it reads as "not snapping to the grid". Fade a
weight out instead of substituting a coarser one.

**Zoom is relative to `BASE_PPI` (8 px per inch), not 1.** The `100%` button sets
`view.scale = BASE_PPI`. Changing `BASE_PPI` changes what the zoom readout means, so
update it in one place.

**`shapeIcon()` in `app.js`** looks each palette entry up in `FP.FURN_BY_ID` /
`FP.OPEN_BY_ID`. If a shape entry names an id that is not in the catalogue, the lookup
is `undefined` and throws inside `buildShapePalette()` — which aborts `init()` and
leaves the whole page inert (empty palettes, no grid, nothing selectable). Both lookups
are guarded now, but keep them in sync when adding shapes.

## License

[Unlicense](LICENSE) — public domain. Copy it, modify it, sell it, do whatever you
like with it. No attribution required and no warranty given.

