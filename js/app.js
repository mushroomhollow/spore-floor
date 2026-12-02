/* Floor Planner - draw.io style house layout builder.
   Depends on window.FP from library.js. */
window.FPApp = (function () {
  'use strict';

  var FP = window.FP;

  // ------------------------------------------------------------------
  // Constants
  // ------------------------------------------------------------------
  var MIN_SIZE = 6;
  var HANDLE = 9;
  var ROT_DIST = 30;
  /* How close (in screen px) an edge must come to another shape's edge or
     centre before it snaps to it. */
  var SNAP_PX = 7;
  var GUIDE_COL = '#ff3b8d';
  /* Guides from the ghosted floor below, so you can tell at a glance that you
     are lining up with another storey rather than with something on this one. */
  var GUIDE_GHOST_COL = '#8b5cf6';
  /* Auto-generated walls: thickness in inches, centred on the room line so a
     4 in wall sits 2 in either side of it. */
  var WALL_T = 4;
  var WALL_FILL = '#ada69a';
  var WALL_EDGE = '#7f786c';
  var ZOOM_MIN = 0.1;
  var ZOOM_MAX = 32;
  /* 100% zoom = 8 px per inch, so at 100% a 1 in grid cell is a clearly
     visible 8 px square. Previously 100% meant 1 px per inch, which made a
     1-inch grid impossible to see. */
  var BASE_PPI = 8;
  var STORE_KEY = 'spore-floor.v1';
  var DRAG_TYPE = 'application/x-floorplan';

  // ------------------------------------------------------------------
  // State
  // ------------------------------------------------------------------
  /* Floors. `doc.floors` holds one element list per storey and `doc.activeFloor`
     names the one on screen. */
  var doc = { floors: [], activeFloor: '', nextId: 1 };
  var floorSeq = 0;
  /* Id of the floor whose tab is currently being renamed in place. */
  var renamingFloor = null;
  var view = { x: 90, y: 70, scale: 2 };
  var sel = [];
  var hoverId = null;
  var tool = 'select';
  var snapOn = true;
  var gridOn = true;
  var showTags = true;
  var ghostOn = true;
  var gridStep = 1;
  var objSnapOn = true;
  var snapGuides = [];

  /* A new floor takes the lowest unused "Floor N", so deleting one and adding
     another reuses the gap instead of jumping ahead. Ids still come from a
     monotonic counter - they must never be reused - but names are positional
     and are meant to be renamed anyway. */
  function nextFloorName() {
    var used = {};
    var i;
    for (i = 0; i < doc.floors.length; i++) used[doc.floors[i].name] = true;
    var n = 1;
    while (used['Floor ' + n]) n += 1;
    return 'Floor ' + n;
  }

  function newFloor(name) {
    floorSeq += 1;
    return { id: 'f' + floorSeq, name: name || nextFloorName(), elements: [] };
  }

  function activeFloor() {
    var i;
    for (i = 0; i < doc.floors.length; i++) {
      if (doc.floors[i].id === doc.activeFloor) return doc.floors[i];
    }
    return doc.floors[0] || null;
  }

  function floorIndex(id) {
    var i;
    for (i = 0; i < doc.floors.length; i++) {
      if (doc.floors[i].id === id) return i;
    }
    return -1;
  }

  /* The floor directly below the active one, or null on the bottom storey. */
  function floorBelow() {
    var i = floorIndex(doc.activeFloor);
    return i > 0 ? doc.floors[i - 1] : null;
  }

  /* The whole editor reads and writes doc.elements. Rather than rewrite every
     call site, `elements` is a proxy onto whichever floor is showing. It is
     deliberately non-enumerable, so serialising the doc writes `floors` only
     and never duplicates the active floor's contents. */
  Object.defineProperty(doc, 'elements', {
    configurable: true,
    enumerable: false,
    get: function () {
      var f = activeFloor();
      return f ? f.elements : [];
    },
    set: function (v) {
      var f = activeFloor();
      if (f) f.elements = v;
    }
  });
  var autoWallsOn = true;
  var drag = null;
  var measure = null;
  var undoStack = [];
  var redoStack = [];
  var spaceDown = false;
  var rafId = 0;

  // DOM handles, filled in init()
  var svg = null;
  var stage = null;
  var gridLayer = null;
  var ghostLayer = null;
  var elLayer = null;
  var overlay = null;
  var defsHtml = '';

  // ------------------------------------------------------------------
  // Small helpers
  // ------------------------------------------------------------------
  function $(id) {
    return document.getElementById(id);
  }

  function n2(v) {
    return Math.round(v * 100) / 100;
  }

  /* Kills floating-point noise (e.g. 107.99999999999999 -> 108). */
  function q(v) {
    return Math.round(v * 1000) / 1000;
  }

  function clamp(v, a, b) {
    return v < a ? a : (v > b ? b : v);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function snapVal(v) {
    if (!snapOn) return Math.round(v * 10) / 10;
    return Math.round(v / gridStep) * gridStep;
  }

  function byId(id) {
    var i;
    for (i = 0; i < doc.elements.length; i++) {
      if (doc.elements[i].id === id) return doc.elements[i];
    }
    return null;
  }

  function ftIn(v) {
    var neg = v < 0;
    var a = Math.abs(v);
    var ft = Math.floor(a / 12);
    var inch = Math.round(a - ft * 12);
    if (inch === 12) {
      ft += 1;
      inch = 0;
    }
    return (neg ? '-' : '') + ft + "' " + inch + '"';
  }

  function shade(hex, amt) {
    var c = String(hex).replace('#', '');
    if (c.length === 3) {
      c = c.charAt(0) + c.charAt(0) + c.charAt(1) + c.charAt(1) + c.charAt(2) + c.charAt(2);
    }
    var r = parseInt(c.substr(0, 2), 16);
    var g = parseInt(c.substr(2, 2), 16);
    var b = parseInt(c.substr(4, 2), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return hex;
    if (amt > 0) {
      r = r + (255 - r) * amt;
      g = g + (255 - g) * amt;
      b = b + (255 - b) * amt;
    } else {
      r = r * (1 + amt);
      g = g * (1 + amt);
      b = b * (1 + amt);
    }
    r = Math.round(clamp(r, 0, 255));
    g = Math.round(clamp(g, 0, 255));
    b = Math.round(clamp(b, 0, 255));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  function paintColor(id) {
    var i;
    for (i = 0; i < FP.PAINTS.length; i++) {
      if (FP.PAINTS[i].id === id) return FP.PAINTS[i].color;
    }
    return '#d8d5cf';
  }

  function floorName(id) {
    var i;
    for (i = 0; i < FP.FLOORS.length; i++) {
      if (FP.FLOORS[i].id === id) return FP.FLOORS[i].name;
    }
    return '';
  }

  function roomTypeById(id) {
    var i;
    for (i = 0; i < FP.ROOM_TYPES.length; i++) {
      if (FP.ROOM_TYPES[i].id === id) return FP.ROOM_TYPES[i];
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Shape index
  // ------------------------------------------------------------------
  var SHAPE_BY_ID = {};
  (function () {
    var i, j, cat, it;
    for (i = 0; i < FP.SHAPES.length; i++) {
      cat = FP.SHAPES[i];
      for (j = 0; j < cat.items.length; j++) {
        it = cat.items[j];
        SHAPE_BY_ID[it.id] = it;
      }
    }
  }());

  // ------------------------------------------------------------------
  // View / coordinates
  // ------------------------------------------------------------------
  function toScreen(p) {
    return { x: p.x * view.scale + view.x, y: p.y * view.scale + view.y };
  }

  function toModel(p) {
    return { x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale };
  }

  function localPoint(ev) {
    var r = svg.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  function setZoom(z, anchor) {
    var old = view.scale;
    var next = clamp(z, ZOOM_MIN, ZOOM_MAX);
    if (anchor) {
      var m = toModel(anchor);
      view.scale = next;
      view.x = anchor.x - m.x * next;
      view.y = anchor.y - m.y * next;
    } else {
      var cx = svg.clientWidth / 2;
      var cy = svg.clientHeight / 2;
      var mm = toModel({ x: cx, y: cy });
      view.scale = next;
      view.x = cx - mm.x * next;
      view.y = cy - mm.y * next;
    }
    if (old !== next) {
      render();
    }
  }

  // ------------------------------------------------------------------
  // Rendering - elements
  // ------------------------------------------------------------------
  function elTransform(e) {
    if (!e.rot) {
      return 'translate(' + n2(e.x) + ',' + n2(e.y) + ')';
    }
    var cx = e.x + e.w / 2;
    var cy = e.y + e.h / 2;
    return 'translate(' + n2(cx) + ',' + n2(cy) + ') rotate(' + n2(e.rot) + ') translate(' +
      n2(-e.w / 2) + ',' + n2(-e.h / 2) + ')';
  }

  function labelBlock(e, lines, opt) {
    var i, maxLen = 0;
    for (i = 0; i < lines.length; i++) {
      if (lines[i].length > maxLen) maxLen = lines[i].length;
    }
    if (!maxLen) return '';
    var byW = e.w / (maxLen * 0.60);
    var byH = e.h / (lines.length * 1.7);
    var fs = Math.min(opt.max || 15, byW, byH);
    if (fs < 5) return '';
    var cy = e.h / 2;
    var startY = cy - (lines.length - 1) * fs * 0.78;
    var rot = ((e.rot || 0) % 360 + 360) % 360;
    var flip = rot > 90 && rot < 270;
    var out = '';
    for (i = 0; i < lines.length; i++) {
      var ty = startY + i * fs * 1.55;
      var tr = flip ? ' transform="rotate(180 ' + n2(e.w / 2) + ' ' + n2(ty) + ')"' : '';
      out += '<text x="' + n2(e.w / 2) + '" y="' + n2(ty) + '"' + tr +
        ' text-anchor="middle" dominant-baseline="middle" font-size="' + n2(fs) +
        '" font-family="system-ui,-apple-system,sans-serif" font-weight="' + (i === 0 ? 600 : 400) +
        '" fill="' + (i === 0 ? (opt.color || '#3b3934') : '#7b776e') +
        '" pointer-events="none">' + esc(lines[i]) + '</text>';
    }
    return out;
  }

  function roomSvg(e) {
    var p = e.props || {};
    var floorId = p.floor || 'none';
    var fill = floorId === 'none' ? (p.fill || '#f7f5f0') : 'url(#fl-' + floorId + ')';
    /* With auto walls on, every boundary is drawn by the wall layer - including
       the deliberate gaps between same-type rooms. A per-room stroke would
       redraw those edges and defeat the merge, so it is dropped. */
    var edge = autoWallsOn ? '' :
      ' stroke="' + shade(paintColor(p.paint || 'cream'), -0.38) +
      '" stroke-width="2" vector-effect="non-scaling-stroke"';
    var shape;
    if (hasCut(e)) {
      /* Clipped corners mean the outline is a polygon. Points are local, so the
         group's own translate/rotate still applies. */
      var pts = roomPolyLocal(e);
      var d = '';
      var i;
      for (i = 0; i < pts.length; i++) {
        d += (i ? 'L' : 'M') + n2(pts[i][0]) + ' ' + n2(pts[i][1]);
      }
      shape = '<path d="' + d + 'Z" fill="' + fill + '"' + edge + '/>';
    } else {
      shape = '<rect width="' + n2(e.w) + '" height="' + n2(e.h) +
        '" fill="' + fill + '"' + edge + '/>';
    }
    return '<g class="el el-room" data-id="' + e.id + '" transform="' + elTransform(e) + '">' +
      shape + '</g>';
  }

  /* Room labels render in their own pass, above everything, so furniture
     placed in a room never buries the room name. */
  function roomLabelSvg(e) {
    var p = e.props || {};
    var lines = [];
    if (e.label) lines.push(e.label);
    if (showTags && p.floor && p.floor !== 'none') lines.push(floorName(p.floor));
    if (!lines.length) return '';
    return '<g class="el-label" transform="' + elTransform(e) + '" pointer-events="none">' +
      labelBlock(e, lines, { max: 10 }) + '</g>';
  }

  // ------------------------------------------------------------------
  // Room regions and auto-generated walls
  // ------------------------------------------------------------------
  /* Rooms are the only shapes walls are derived from. Rotated rooms are left
     out - their edges are not axis-aligned. Pass a list to derive walls for a
     floor other than the active one (the ghost layer does this). */
  function roomList(list) {
    var src = list || doc.elements;
    var out = [];
    var i;
    for (i = 0; i < src.length; i++) {
      var e = src[i];
      if (e.type === 'room' && !e.hidden && !e.rot) out.push(e);
    }
    return out;
  }

  /* Two rooms count as the same room when they carry the same type. Palette
     rooms use props.roomType; a hand-labelled blank room falls back to its
     label, so "Sunroom" typed by hand matches a palette Sunroom. */
  function roomKey(e) {
    var t = (e.props && e.props.roomType) || '';
    if (t) return t;
    return String(e.label || '').trim().toLowerCase();
  }

  /* The explicit per-neighbour override for a pair, or '' when there is none.
     Either room of the pair may carry it. */
  function joinOverride(a, b) {
    var ja = a.props && a.props.joins;
    if (ja && ja[b.id]) return ja[b.id];
    var jb = b.props && b.props.joins;
    if (jb && jb[a.id]) return jb[a.id];
    return '';
  }

  /* Should the wall between these two rooms be suppressed?
     An explicit per-neighbour override on either room wins; otherwise rooms of
     the same type join. The override is what lets an L-shaped room stay open
     along its own seam while walling off a same-type neighbour it happens to
     touch - type alone cannot express that. */
  function pairOpen(a, b) {
    var ov = joinOverride(a, b);
    if (ov) return ov === 'open';
    return roomKey(a) === roomKey(b);
  }

  /* Should these two rooms share ONE label?
     Walls and labels answer different questions. Opening the wall between a
     hallway and a living room does not make the hallway part of the living
     room, so an explicit "open" must NOT merge labels across different types.
     Only an explicit wall splits a same-type pair into two named rooms. */
  function pairSharesLabel(a, b) {
    if (joinOverride(a, b) === 'wall') return false;
    return roomKey(a) === roomKey(b);
  }

  /* Rooms sharing an edge with this one - the candidates for a join override. */
  function neighboursOf(room) {
    var rooms = roomList();
    var out = [];
    var i;
    for (i = 0; i < rooms.length; i++) {
      if (rooms[i].id === room.id) continue;
      if (roomsTouch(room, rooms[i], 0.5)) out.push(rooms[i]);
    }
    return out;
  }

  /* Length of the overlap between two collinear segments, 0 when they are not
     collinear or do not meet. Orientation-agnostic, which is what lets a
     clipped 45-degree edge take part in the wall and merge logic. */
  function edgeOverlap(a1, a2, b1, b2, tol) {
    var dx = a2.x - a1.x;
    var dy = a2.y - a1.y;
    var L = Math.sqrt(dx * dx + dy * dy);
    if (L < 1e-9) return 0;
    var ux = dx / L;
    var uy = dy / L;
    /* Both ends of the other segment must sit on this segment's line. */
    if (Math.abs((b1.x - a1.x) * uy - (b1.y - a1.y) * ux) > tol) return 0;
    if (Math.abs((b2.x - a1.x) * uy - (b2.y - a1.y) * ux) > tol) return 0;
    var t1 = (b1.x - a1.x) * ux + (b1.y - a1.y) * uy;
    var t2 = (b2.x - a1.x) * ux + (b2.y - a1.y) * uy;
    var lo = Math.max(Math.min(t1, t2), 0);
    var hi = Math.min(Math.max(t1, t2), L);
    return hi > lo ? hi - lo : 0;
  }

  /* Do these two rooms share a boundary? Compares outlines rather than bounding
     boxes, so a clipped corner that no longer reaches its neighbour is not
     treated as touching. */
  function roomsTouch(a, b, tol) {
    var pa = roomPolygon(a);
    var pb = roomPolygon(b);
    var i, j;
    for (i = 0; i < pa.length; i++) {
      var a1 = pa[i];
      var a2 = pa[(i + 1) % pa.length];
      for (j = 0; j < pb.length; j++) {
        if (edgeOverlap(a1, a2, pb[j], pb[(j + 1) % pb.length], tol) > tol) return true;
      }
    }
    return false;
  }

  /* Connected groups of rooms that share a label. Each group renders as one
     named space. Grouping is by room type, so two attached Sunrooms show one
     name - but an open wall between different types (a hallway running into a
     living room) keeps both names, because an open wall is not a merge. */
  function roomRegions() {
    var rooms = roomList();
    var seen = [];
    var groups = [];
    var i, j;
    for (i = 0; i < rooms.length; i++) seen.push(false);
    for (i = 0; i < rooms.length; i++) {
      if (seen[i]) continue;
      var group = [];
      var stack = [i];
      seen[i] = true;
      while (stack.length) {
        var k = stack.pop();
        group.push(rooms[k]);
        for (j = 0; j < rooms.length; j++) {
          if (seen[j]) continue;
          if (!roomsTouch(rooms[k], rooms[j], 0.5)) continue;
          if (!pairSharesLabel(rooms[k], rooms[j])) continue;
          seen[j] = true;
          stack.push(j);
        }
      }
      groups.push(group);
    }
    return groups;
  }

  var WALL_TOL = 0.5;

  /* Every room boundary as a segment in model space. A plain room contributes
     four; a room with clipped corners contributes one per polygon edge, so the
     45-degree faces are walked exactly like the square ones. */
  function roomEdges(list) {
    var rooms = roomList(list);
    var out = [];
    var i, j;
    for (i = 0; i < rooms.length; i++) {
      var poly = roomPolygon(rooms[i]);
      for (j = 0; j < poly.length; j++) {
        var a = poly[j];
        var b = poly[(j + 1) % poly.length];
        if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) continue;
        out.push({ room: rooms[i], a: a, b: b });
      }
    }
    return out;
  }

  /* Walk every room edge and emit a wall wherever the space on the other side
     is open, or belongs to a different room type. A same-type neighbour hides
     the wall, which is what merges two Sunrooms into one shape.

     Works on outlines rather than axis-aligned sides, so a clipped corner
     produces a 45-degree wall without any special casing. */
  function autoWallSegments(list) {
    var edges = roomEdges(list);
    var raw = [];
    var i, j, k;

    for (i = 0; i < edges.length; i++) {
      var E = edges[i];
      var dx = E.b.x - E.a.x;
      var dy = E.b.y - E.a.y;
      var L = Math.sqrt(dx * dx + dy * dy);
      if (L <= WALL_TOL) continue;
      var ux = dx / L;
      var uy = dy / L;

      /* Which stretches of this edge are shared with a room that joins it? */
      var cov = [];
      for (j = 0; j < edges.length; j++) {
        if (j === i) continue;
        var F = edges[j];
        if (F.room.id === E.room.id) continue;
        if (!pairOpen(E.room, F.room)) continue;
        var ov = edgeOverlap(E.a, E.b, F.a, F.b, WALL_TOL);
        if (ov <= WALL_TOL) continue;
        var t1 = (F.a.x - E.a.x) * ux + (F.a.y - E.a.y) * uy;
        var t2 = (F.b.x - E.a.x) * ux + (F.b.y - E.a.y) * uy;
        cov.push({ lo: Math.max(Math.min(t1, t2), 0), hi: Math.min(Math.max(t1, t2), L) });
      }

      var cuts = [0, L];
      for (j = 0; j < cov.length; j++) cuts.push(cov[j].lo, cov[j].hi);
      cuts.sort(function (a, b) { return a - b; });

      for (j = 0; j < cuts.length - 1; j++) {
        var p0 = cuts[j];
        var p1 = cuts[j + 1];
        if (p1 - p0 <= WALL_TOL) continue;
        var mid = (p0 + p1) / 2;
        var hidden = false;
        for (k = 0; k < cov.length; k++) {
          if (mid > cov[k].lo - WALL_TOL && mid < cov[k].hi + WALL_TOL) {
            hidden = true;
            break;
          }
        }
        if (hidden) continue;
        raw.push({
          ax: E.a.x + ux * p0, ay: E.a.y + uy * p0,
          bx: E.a.x + ux * p1, by: E.a.y + uy * p1
        });
      }
    }
    return mergeCollinear(raw);
  }

  /* Join touching collinear pieces so a long wall is one run, not five.
     Grouped by the infinite line a segment lies on, not by "horizontal or
     vertical", so 45-degree runs merge too. */
  function mergeCollinear(segs) {
    var groups = {};
    var i, k;
    for (i = 0; i < segs.length; i++) {
      var s = segs[i];
      var dx = s.bx - s.ax;
      var dy = s.by - s.ay;
      var L = Math.sqrt(dx * dx + dy * dy);
      if (L < 1e-9) continue;
      var ux = dx / L;
      var uy = dy / L;
      /* Canonical direction, so the two ends of one run land in one group. */
      if (ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uy < 0)) { ux = -ux; uy = -uy; }
      var off = ux * s.ay - uy * s.ax;
      var key = Math.round(ux * 1000) + '|' + Math.round(uy * 1000) + '|' + Math.round(off * 10);
      if (!groups[key]) groups[key] = { ux: ux, uy: uy, off: off, spans: [] };
      groups[key].spans.push({
        lo: Math.min(s.ax * ux + s.ay * uy, s.bx * ux + s.by * uy),
        hi: Math.max(s.ax * ux + s.ay * uy, s.bx * ux + s.by * uy)
      });
    }

    var out = [];
    for (k in groups) {
      if (!groups.hasOwnProperty(k)) continue;
      var grp = groups[k];
      grp.spans.sort(function (a, b) { return a.lo - b.lo; });
      var merged = [];
      var cur = null;
      for (i = 0; i < grp.spans.length; i++) {
        var sp = grp.spans[i];
        if (cur && sp.lo <= cur.hi + WALL_TOL) {
          if (sp.hi > cur.hi) cur.hi = sp.hi;
        } else {
          if (cur) merged.push(cur);
          cur = { lo: sp.lo, hi: sp.hi };
        }
      }
      if (cur) merged.push(cur);

      /* Foot of the perpendicular from the origin - any point on the line will
         do as the origin of this run's parameter. */
      var px = -grp.off * grp.uy;
      var py = grp.off * grp.ux;
      for (i = 0; i < merged.length; i++) {
        out.push({
          ax: px + grp.ux * merged[i].lo, ay: py + grp.uy * merged[i].lo,
          bx: px + grp.ux * merged[i].hi, by: py + grp.uy * merged[i].hi
        });
      }
    }
    return out;
  }

  /* ---- opening attachment --------------------------------------------- */

  /* Local y of an opening's wall-band centre, per its palette definition. */
  function openingBandOffset(e) {
    var def = FP.OPEN_BY_ID[(e.props && e.props.open) || ''];
    if (def && def.band) return def.band(e.w, e.h);
    return e.h / 2;
  }

  /* World position of that band centre - the point that belongs on the wall.
     Rotation-aware, so a flipped door still reports the right spot. */
  function openingBandCentre(e) {
    var rad = (e.rot || 0) * Math.PI / 180;
    var dyl = openingBandOffset(e) - e.h / 2;
    return {
      x: e.x + e.w / 2 - dyl * Math.sin(rad),
      y: e.y + e.h / 2 + dyl * Math.cos(rad)
    };
  }

  /* Smallest absolute angle between two headings, in degrees. */
  function angDiff(a, b) {
    return Math.abs(((a - b) % 360 + 540) % 360 - 180);
  }

  function isOpening(e) {
    return !!e && e.type === 'open';
  }

  /* Latch an opening onto the nearest wall: squared to it, its wall band
     straddling the wall centreline, slid to where it was dropped but never
     past the wall's ends. `refX/refY` is the point being dragged, in inches.
     `sideX/sideY`, when given, is the point that decides which way the door
     swings - normally the mouse, so moving the pointer to the far side of the
     wall flips the door over. Returns true when it caught a wall.

     Works at any wall angle, so a door on a 45-degree corner cut squares up to
     45 or 225 degrees exactly like one on an axis-aligned wall. */
  function attachOpeningToWall(e, refX, refY, sideX, sideY) {
    if (!isOpening(e) || !autoWallsOn) return false;
    var segs = autoWallSegments();
    if (!segs.length) return false;

    var reach = clamp(48 / view.scale, 8, 72);
    var best = null;
    var i;
    for (i = 0; i < segs.length; i++) {
      var g = segs[i];
      var gdx = g.bx - g.ax;
      var gdy = g.by - g.ay;
      var gl = Math.sqrt(gdx * gdx + gdy * gdy);
      if (gl < 1e-9) continue;
      var gux = gdx / gl;
      var guy = gdy / gl;
      var gt = clamp((refX - g.ax) * gux + (refY - g.ay) * guy, 0, gl);
      var gpx = g.ax + gux * gt;
      var gpy = g.ay + guy * gt;
      var ddx = refX - gpx;
      var ddy = refY - gpy;
      var d = Math.sqrt(ddx * ddx + ddy * ddy);
      if (d <= reach && (!best || d < best.d)) {
        best = { g: g, ux: gux, uy: guy, len: gl, t: gt, d: d };
      }
    }
    if (!best) return false;

    /* Slide along the wall, but not past its ends. An opening wider than the
       wall has nowhere to slide, so centre it rather than let it overhang. */
    var half = e.w / 2;
    var along = best.t;
    if (best.len >= e.w) along = clamp(along, half, best.len - half);
    else along = best.len / 2;
    along = snapVal(along);

    var wx = best.g.ax + best.ux * along;
    var wy = best.g.ay + best.uy * along;

    /* Wall heading and the normal pointing to its right-hand side. Because both
       flip together with the segment's direction, the swing rule below holds
       whichever way round the run was built. */
    var base = ((Math.atan2(best.uy, best.ux) * 180 / Math.PI) % 360 + 360) % 360;
    var other = (base + 180) % 360;
    var cur = ((e.rot || 0) % 360 + 360) % 360;
    var nearest = angDiff(cur, base) <= angDiff(cur, other) ? base : other;
    if (typeof sideX === 'number' && typeof sideY === 'number') {
      var off = (sideX - wx) * (-best.uy) + (sideY - wy) * best.ux;
      if (Math.abs(off) < 1) {
        e.rot = nearest;
      } else {
        e.rot = off > 0 ? other : base;
      }
    } else {
      e.rot = nearest;
    }

    /* Place the element so its band centre lands on the wall centreline. */
    var rad = e.rot * Math.PI / 180;
    var dyl = openingBandOffset(e) - e.h / 2;
    e.x = (wx + dyl * Math.sin(rad)) - e.w / 2;
    e.y = (wy - dyl * Math.cos(rad)) - e.h / 2;
    return true;
  }

  function autoWallsSvg(list) {
    if (!autoWallsOn) return '';
    var segs = autoWallSegments(list);
    if (!segs.length) return '';
    var t = WALL_T / 2;
    var s = '<g class="auto-walls" pointer-events="none">';
    var i;
    for (i = 0; i < segs.length; i++) {
      var g = segs[i];
      var dx = g.bx - g.ax;
      var dy = g.by - g.ay;
      var L = Math.sqrt(dx * dx + dy * dy);
      if (L < 1e-9) continue;
      var ux = dx / L;
      var uy = dy / L;
      /* Each run is extended by half a thickness at both ends so corners and
         T-junctions close up instead of showing a notch. */
      var x0 = g.ax - ux * t;
      var y0 = g.ay - uy * t;
      var x1 = g.bx + ux * t;
      var y1 = g.by + uy * t;
      /* Thickness is the perpendicular, so this works at any angle. */
      var nx = -uy * t;
      var ny = ux * t;
      s += '<polygon points="' +
        n2(x0 + nx) + ',' + n2(y0 + ny) + ' ' +
        n2(x1 + nx) + ',' + n2(y1 + ny) + ' ' +
        n2(x1 - nx) + ',' + n2(y1 - ny) + ' ' +
        n2(x0 - nx) + ',' + n2(y0 - ny) +
        '" fill="' + WALL_FILL + '" stroke="' + WALL_EDGE +
        '" stroke-width="1" vector-effect="non-scaling-stroke"/>';
    }
    return s + '</g>';
  }

  /* One label per merged region, anchored on its largest room so the text is
     always inside the shape even when the region is L-shaped. */
  function regionLabelSvg(group) {
    var anchor = group[0];
    var i;
    for (i = 1; i < group.length; i++) {
      if (group[i].w * group[i].h > anchor.w * anchor.h) anchor = group[i];
    }
    return roomLabelSvg(anchor);
  }

  function wallSvg(e) {
    var p = e.props || {};
    var t = p.thickness || 6;
    var x1 = e.x;
    var y1 = e.y;
    var len = Math.sqrt(e.w * e.w + e.h * e.h);
    if (len < 0.5) len = 0.5;
    var ang = Math.atan2(e.h, e.w) * 180 / Math.PI;
    var col = shade(paintColor(p.paint || 'grey'), -0.12);
    return '<g class="el el-wall" data-id="' + e.id + '">' +
      '<rect x="' + n2(x1) + '" y="' + n2(y1 - t / 2) + '" width="' + n2(len) + '" height="' + n2(t) +
      '" transform="rotate(' + n2(ang) + ' ' + n2(x1) + ' ' + n2(y1) + ')" fill="' + col +
      '" stroke="' + shade(col, -0.3) + '" stroke-width="1" vector-effect="non-scaling-stroke"/>' +
      '</g>';
  }

  function furnSvg(e) {
    var p = e.props || {};
    var def = FP.FURN_BY_ID[p.furn];
    var matKey = p.material || (def ? def.mat : 'wood');
    var m = FP.MATERIALS[matKey] || FP.MATERIALS.wood;
    var inner = def ? def.draw(e.w, e.h, m) : FP.helpers.rect(0, 0, e.w, e.h, 2, '#d8d8d4', '#9a9a96', 1);
    var s = '<g class="el el-furn" data-id="' + e.id + '" transform="' + elTransform(e) + '">';
    s += '<rect width="' + n2(e.w) + '" height="' + n2(e.h) + '" fill="none" pointer-events="all"/>';
    s += inner;
    if (showTags && e.label) {
      s += labelBlock(e, [e.label], { max: 7, color: '#4a4741' });
    }
    s += '</g>';
    return s;
  }

  function openSvg(e) {
    var p = e.props || {};
    var def = FP.OPEN_BY_ID[p.open];
    var inner = def ? def.draw(e.w, e.h) : '';
    return '<g class="el el-open" data-id="' + e.id + '" transform="' + elTransform(e) + '">' +
      '<rect width="' + n2(e.w) + '" height="' + n2(e.h) + '" fill="none" pointer-events="all"/>' +
      inner + '</g>';
  }

  function textSvg(e) {
    var p = e.props || {};
    var fs = p.fontSize || 14;
    return '<g class="el el-text" data-id="' + e.id + '" transform="' + elTransform(e) + '">' +
      '<rect width="' + n2(e.w) + '" height="' + n2(e.h) + '" fill="none" pointer-events="all"/>' +
      '<text x="0" y="' + n2(fs) + '" font-size="' + n2(fs) +
      '" font-family="system-ui,-apple-system,sans-serif" fill="' + (p.color || '#33312d') +
      '" pointer-events="none">' + esc(e.label) + '</text></g>';
  }

  function elementSvg(e) {
    if (e.hidden) return '';
    if (e.type === 'wall') return wallSvg(e);
    if (e.type === 'room') return roomSvg(e);
    if (e.type === 'furn') return furnSvg(e);
    if (e.type === 'open') return openSvg(e);
    if (e.type === 'text') return textSvg(e);
    return '';
  }

  function elementsHtml() {
    var fills = '';
    var rest = '';
    var labels = '';
    var i, e;
    for (i = 0; i < doc.elements.length; i++) {
      e = doc.elements[i];
      if (e.hidden) continue;
      if (e.type === 'room') fills += roomSvg(e);
      else rest += elementSvg(e);
    }
    /* Order: floors, derived walls, furniture, then room names on top. Labels
       come from the merged regions, so two attached Sunrooms show one name. */
    var regions = roomRegions();
    for (i = 0; i < regions.length; i++) {
      labels += regionLabelSvg(regions[i]);
    }
    return fills + autoWallsSvg() + rest + labels;
  }

  /* The floor below, drawn faintly underneath the active one so rooms can be
     lined up across storeys. Text and labels are left out: doubled text at low
     opacity is noise, and the outlines are what you actually align to. Walls
     are derived from that floor's own rooms, not the active floor's. */
  function ghostHtml() {
    if (!ghostOn) return '';
    var below = floorBelow();
    if (!below || !below.elements.length) return '';
    var els = below.elements;
    var fills = '';
    var rest = '';
    var i, e;
    for (i = 0; i < els.length; i++) {
      e = els[i];
      if (e.hidden || e.type === 'text') continue;
      if (e.type === 'room') fills += roomSvg(e);
      else rest += elementSvg(e);
    }
    return fills + autoWallsSvg(els) + rest;
  }

  // ------------------------------------------------------------------
  // Rendering - grid
  // ------------------------------------------------------------------
  /* The drawn grid always uses gridStep itself - never a coarser substitute -
     so a shape's edge lands exactly on a grid line every time it snaps. Three
     line weights keep it readable: the unit, a foot mark, and a coarse mark.
     Each fades out as it gets too dense to draw honestly. */
  function gridAlpha(spacingPx, maxA, minA) {
    if (spacingPx < 1.5) return 0;
    var t = Math.min(1, (spacingPx - 1.5) / 7);
    return minA + (maxA - minA) * t;
  }

  function gridPath(step, alpha) {
    if (alpha <= 0.012) return '';
    var s = step * view.scale;
    if (s < 1.5) return '';
    var w = svg.clientWidth;
    var h = svg.clientHeight;
    var x0 = Math.floor((-view.x) / s) * s + view.x;
    var y0 = Math.floor((-view.y) / s) * s + view.y;
    var d = '';
    var x = x0;
    var y = y0;
    var guard = 0;
    while (x <= w && guard++ < 6000) {
      d += 'M' + n2(x) + ' 0V' + n2(h);
      x += s;
    }
    guard = 0;
    while (y <= h && guard++ < 6000) {
      d += 'M0 ' + n2(y) + 'H' + n2(w);
      y += s;
    }
    if (!d) return '';
    return '<path d="' + d + '" fill="none" stroke="rgba(92,116,148,' +
      alpha.toFixed(3) + ')" stroke-width="1" shape-rendering="crispEdges"/>';
  }

  function renderGrid() {
    if (!gridOn) {
      gridLayer.innerHTML = '';
      return;
    }
    var u = gridStep > 0 ? gridStep : 1;
    var s = view.scale;
    gridLayer.innerHTML =
      gridPath(u, gridAlpha(u * s, 0.20, 0)) +
      gridPath(u * 12, gridAlpha(u * 12 * s, 0.30, 0.10)) +
      gridPath(u * 120, gridAlpha(u * 120 * s, 0.42, 0.20));
  }

  // ------------------------------------------------------------------
  // Rendering - selection overlay
  // ------------------------------------------------------------------

  /* 45-degree corner cuts. A room is a rectangle until you clip a corner off,
     at which point it becomes a polygon and the wall engine has to stop
     assuming axis-aligned edges. `props.cut` marks which corners are clipped
     and `props.cutSize` is how much is taken off, in inches. */
  var DEFAULT_CUT = 36;

  function hasCut(e) {
    var c = e.props && e.props.cut;
    return !!(c && (c.tl || c.tr || c.br || c.bl));
  }

  function cutSize(e) {
    var w = e.w;
    var h = e.h;
    var c = +((e.props && e.props.cutSize) || DEFAULT_CUT);
    if (!isFinite(c) || c <= 0) c = DEFAULT_CUT;
    /* Half the shorter side is the most that can be taken off before two cuts
       on the same side would meet in the middle. */
    return clamp(c, 2, Math.min(w, h) / 2);
  }

  /* Outline in the element's own local space, origin at the top-left, before
     the group's translate/rotate is applied. Points run clockwise: along the
     top edge, down the right, back along the bottom, up the left.

     Each clipped corner contributes the point where it meets the edge being
     LEFT and the point where it meets the edge being ENTERED, in that order.
     The top-left corner's "entered" point therefore closes the loop rather
     than sitting second - putting it second would draw a diagonal straight
     across the room. */
  function roomPolyLocal(e) {
    var w = e.w;
    var h = e.h;
    var c = (e.props && e.props.cut) || {};
    var k = cutSize(e);
    var pts = [];
    pts.push(c.tl ? [k, 0] : [0, 0]);
    if (c.tr) { pts.push([w - k, 0], [w, k]); } else { pts.push([w, 0]); }
    if (c.br) { pts.push([w, h - k], [w - k, h]); } else { pts.push([w, h]); }
    if (c.bl) { pts.push([k, h], [0, h - k]); } else { pts.push([0, h]); }
    if (c.tl) pts.push([0, k]);
    return pts;
  }

  /* The same outline in model space, rotated about the element's centre. */
  function roomPolygon(e) {
    var pts = roomPolyLocal(e);
    var cx = e.x + e.w / 2;
    var cy = e.y + e.h / 2;
    var a = (e.rot || 0) * Math.PI / 180;
    var cos = Math.cos(a);
    var sin = Math.sin(a);
    var lx = e.w / 2;
    var ly = e.h / 2;
    var out = [];
    var i;
    for (i = 0; i < pts.length; i++) {
      var dx = pts[i][0] - lx;
      var dy = pts[i][1] - ly;
      out.push({ x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos });
    }
    return out;
  }

  function corners(e) {
    var cx = e.x + e.w / 2;
    var cy = e.y + e.h / 2;
    var a = (e.rot || 0) * Math.PI / 180;
    var cos = Math.cos(a);
    var sin = Math.sin(a);
    var pts = [[e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]];
    var out = [];
    var i;
    for (i = 0; i < 4; i++) {
      var dx = pts[i][0] - cx;
      var dy = pts[i][1] - cy;
      out.push(toScreen({ x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }));
    }
    return out;
  }

  // ------------------------------------------------------------------
  // Snap to other shapes (alignment guides)
  // ------------------------------------------------------------------
  /* Axis-aligned model-space bounds of an element. */
  function elBounds(e) {
    if (e.type === 'wall') {
      var wx1 = Math.min(e.x, e.x + e.w);
      var wx2 = Math.max(e.x, e.x + e.w);
      var wy1 = Math.min(e.y, e.y + e.h);
      var wy2 = Math.max(e.y, e.y + e.h);
      return { x: wx1, y: wy1, w: wx2 - wx1, h: wy2 - wy1 };
    }
    if (!e.rot) return { x: e.x, y: e.y, w: e.w, h: e.h };
    var cx = e.x + e.w / 2;
    var cy = e.y + e.h / 2;
    var a = e.rot * Math.PI / 180;
    var cos = Math.cos(a);
    var sin = Math.sin(a);
    var pts = [[e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]];
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;
    var i;
    for (i = 0; i < 4; i++) {
      var dx = pts[i][0] - cx;
      var dy = pts[i][1] - cy;
      var mx = cx + dx * cos - dy * sin;
      var my = cy + dx * sin + dy * cos;
      if (mx < minX) minX = mx;
      if (my < minY) minY = my;
      if (mx > maxX) maxX = mx;
      if (my > maxY) maxY = my;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  /* Every left/right/centre edge (x) and top/bottom/middle edge (y) of the
     shapes we are not dragging, with the perpendicular extent so a guide can
     be drawn spanning both.

     While the ghost is up, the floor below is a snap target too, so an upper
     storey can be laid out exactly over the one beneath it. Those targets are
     tagged so their guides can be drawn in a different colour - you are
     aligning to another storey, not to something on this one. */
  function snapTargets(excludeIds) {
    var xs = [];
    var ys = [];
    var groups = [{ list: doc.elements, ghost: false }];
    if (objSnapOn && ghostOn) {
      var below = floorBelow();
      if (below && below.elements.length) groups.push({ list: below.elements, ghost: true });
    }
    var g, i;
    for (g = 0; g < groups.length; g++) {
      var list = groups[g].list;
      var isGhost = groups[g].ghost;
      for (i = 0; i < list.length; i++) {
        var e = list[i];
        if (e.hidden || e.type === 'text') continue;
        /* Only the active floor's own shapes can be the ones being dragged. */
        if (!isGhost && excludeIds.indexOf(e.id) >= 0) continue;
        var b = elBounds(e);
        /* Round off floating-point noise - a shape rotated exactly 180 degrees
           otherwise yields edges like 107.99999999999999 as snap targets. */
        var bx = q(b.x);
        var by = q(b.y);
        var br = q(b.x + b.w);
        var bb2 = q(b.y + b.h);
        xs.push({ v: bx, lo: by, hi: bb2, ghost: isGhost });
        xs.push({ v: q(b.x + b.w / 2), lo: by, hi: bb2, ghost: isGhost });
        xs.push({ v: br, lo: by, hi: bb2, ghost: isGhost });
        ys.push({ v: by, lo: bx, hi: br, ghost: isGhost });
        ys.push({ v: q(b.y + b.h / 2), lo: bx, hi: br, ghost: isGhost });
        ys.push({ v: bb2, lo: bx, hi: br, ghost: isGhost });
      }
    }
    return { xs: xs, ys: ys };
  }

  function snapThreshold() {
    return clamp(SNAP_PX / view.scale, 0.5, 12);
  }

  function nearestSnap(values, targets, thresh) {
    var best = null;
    var i, j;
    for (i = 0; i < values.length; i++) {
      for (j = 0; j < targets.length; j++) {
        var d = targets[j].v - values[i];
        if (Math.abs(d) <= thresh && (!best || Math.abs(d) < Math.abs(best.delta))) {
          best = { delta: d, target: targets[j], from: values[i] };
        }
      }
    }
    return best;
  }

  function pushGuide(axis, r, b) {
    var ghost = !!r.target.ghost;
    if (axis === 'x') {
      snapGuides.push({
        axis: 'x',
        v: r.target.v,
        lo: Math.min(b.y, r.target.lo),
        hi: Math.max(b.y + b.h, r.target.hi),
        ghost: ghost
      });
    } else {
      snapGuides.push({
        axis: 'y',
        v: r.target.v,
        lo: Math.min(b.x, r.target.lo),
        hi: Math.max(b.x + b.w, r.target.hi),
        ghost: ghost
      });
    }
  }

  function handleSquare(x, y, id, sx, sy) {
    var h = HANDLE;
    return '<rect data-handle="resize" data-id="' + id + '" data-sx="' + sx + '" data-sy="' + sy +
      '" x="' + n2(x - h / 2) + '" y="' + n2(y - h / 2) + '" width="' + h + '" height="' + h +
      '" fill="#ffffff" stroke="#1d7fd0" stroke-width="1.3" style="cursor:pointer"/>';
  }

  function boxOverlay(e) {
    var pick = dimEdgePick(e);
    var c = pick.c;
    var d = 'M' + n2(c[0].x) + ' ' + n2(c[0].y) + 'L' + n2(c[1].x) + ' ' + n2(c[1].y) +
      'L' + n2(c[2].x) + ' ' + n2(c[2].y) + 'L' + n2(c[3].x) + ' ' + n2(c[3].y) + 'Z';
    var s = '<path d="' + d + '" fill="none" stroke="#1d7fd0" stroke-width="1.4" ' +
      'stroke-dasharray="5 3" pointer-events="none"/>';

    /* The rotate handle hangs off whichever width edge the width dimension line
       is NOT using, so the two can never land on top of each other. */
    var free = pick.wFree;
    var topMid = { x: (free[0].x + free[1].x) / 2, y: (free[0].y + free[1].y) / 2 };
    var ctr = pick.ctr;
    var vx = topMid.x - ctr.x;
    var vy = topMid.y - ctr.y;
    var vl = Math.sqrt(vx * vx + vy * vy) || 1;
    var rx = topMid.x + (vx / vl) * ROT_DIST;
    var ry = topMid.y + (vy / vl) * ROT_DIST;
    s += '<line x1="' + n2(topMid.x) + '" y1="' + n2(topMid.y) + '" x2="' + n2(rx) + '" y2="' + n2(ry) +
      '" stroke="#1d7fd0" stroke-width="1.2" pointer-events="none"/>';
    s += '<circle data-handle="rot" data-id="' + e.id + '" cx="' + n2(rx) + '" cy="' + n2(ry) +
      '" r="5.5" fill="#ffffff" stroke="#1d7fd0" stroke-width="1.3" style="cursor:grab"/>';

    var hs = [
      [c[0], -1, -1],
      [c[1], 1, -1],
      [c[2], 1, 1],
      [c[3], -1, 1],
      [{ x: (c[0].x + c[1].x) / 2, y: (c[0].y + c[1].y) / 2 }, 0, -1],
      [{ x: (c[1].x + c[2].x) / 2, y: (c[1].y + c[2].y) / 2 }, 1, 0],
      [{ x: (c[2].x + c[3].x) / 2, y: (c[2].y + c[3].y) / 2 }, 0, 1],
      [{ x: (c[3].x + c[0].x) / 2, y: (c[3].y + c[0].y) / 2 }, -1, 0]
    ];
    var i;
    for (i = 0; i < hs.length; i++) {
      s += handleSquare(hs[i][0].x, hs[i][0].y, e.id, hs[i][1], hs[i][2]);
    }
    return s;
  }

  function wallOverlay(e) {
    var a = toScreen({ x: e.x, y: e.y });
    var b = toScreen({ x: e.x + e.w, y: e.y + e.h });
    var s = '<line x1="' + n2(a.x) + '" y1="' + n2(a.y) + '" x2="' + n2(b.x) + '" y2="' + n2(b.y) +
      '" stroke="#1d7fd0" stroke-width="1.4" stroke-dasharray="5 3" pointer-events="none"/>';
    s += '<rect data-handle="wallend" data-id="' + e.id + '" data-end="a" x="' + n2(a.x - 5.5) +
      '" y="' + n2(a.y - 5.5) + '" width="11" height="11" fill="#ffffff" stroke="#1d7fd0" ' +
      'stroke-width="1.3" style="cursor:move"/>';
    s += '<rect data-handle="wallend" data-id="' + e.id + '" data-end="b" x="' + n2(b.x - 5.5) +
      '" y="' + n2(b.y - 5.5) + '" width="11" height="11" fill="#ffffff" stroke="#1d7fd0" ' +
      'stroke-width="1.3" style="cursor:move"/>';
    return s;
  }

  /* Live dimensions. A width dimension line runs along the width edge and a
     height dimension line along the height edge; each carries its own number
     and both re-read continuously while you drag a handle. */
  function fmtIn(v) {
    return Math.round(v) + '"';
  }

  function ftInShort(v) {
    var a = Math.abs(v);
    var ft = Math.floor(a / 12);
    var inch = Math.round(a - ft * 12);
    if (inch === 12) {
      ft += 1;
      inch = 0;
    }
    return (v < 0 ? '-' : '') + ft + "'" + inch + '"';
  }

  /* Keeps rotated text the right way up. */
  function readAngle(dx, dy) {
    var a = Math.atan2(dy, dx) * 180 / Math.PI;
    if (a > 90) a -= 180;
    if (a < -90) a += 180;
    return a;
  }

  function dimPlate(cx, cy, ang, text, col) {
    var fs = 11.5;
    var cw = fs * 0.602; /* monospace advance, so the plate always fits the text */
    var padX = 6;
    var padY = 3.5;
    var w = Math.round(text.length * cw + padX * 2);
    var h = Math.round(fs + padY * 2);
    return '<g pointer-events="none" transform="translate(' + n2(cx) + ',' + n2(cy) +
      ') rotate(' + n2(ang) + ')">' +
      '<rect x="' + n2(-w / 2) + '" y="' + n2(-h / 2) + '" width="' + w + '" height="' + h +
      '" rx="3" fill="rgba(31,29,27,0.94)" stroke="' + col + '" stroke-width="1"/>' +
      '<text x="0" y="0" text-anchor="middle" dominant-baseline="middle" ' +
      'font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="' + fs +
      '" fill="' + col + '">' + esc(text) + '</text></g>';
  }

  /* Pushes an edge outward, away from the element centre. */
  function offsetEdge(p1, p2, ctr, off) {
    var dx = p2.x - p1.x;
    var dy = p2.y - p1.y;
    var L = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = -dy / L;
    var ny = dx / L;
    var mx = (p1.x + p2.x) / 2;
    var my = (p1.y + p2.y) / 2;
    if ((mx - ctr.x) * nx + (my - ctr.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    return {
      a: { x: p1.x + nx * off, y: p1.y + ny * off },
      b: { x: p2.x + nx * off, y: p2.y + ny * off }
    };
  }

  function dimLine(p1, p2, text, col) {
    var dx = p2.x - p1.x;
    var dy = p2.y - p1.y;
    var L = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = -dy / L;
    var ny = dx / L;
    var t = 5;
    var s = '<line x1="' + n2(p1.x) + '" y1="' + n2(p1.y) + '" x2="' + n2(p2.x) +
      '" y2="' + n2(p2.y) + '" stroke="' + col + '" stroke-width="1" pointer-events="none"/>';
    s += '<line x1="' + n2(p1.x - nx * t) + '" y1="' + n2(p1.y - ny * t) + '" x2="' +
      n2(p1.x + nx * t) + '" y2="' + n2(p1.y + ny * t) + '" stroke="' + col +
      '" stroke-width="1" pointer-events="none"/>';
    s += '<line x1="' + n2(p2.x - nx * t) + '" y1="' + n2(p2.y - ny * t) + '" x2="' +
      n2(p2.x + nx * t) + '" y2="' + n2(p2.y + ny * t) + '" stroke="' + col +
      '" stroke-width="1" pointer-events="none"/>';
    s += dimPlate((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, readAngle(dx, dy), text, col);
    return s;
  }

  var DIM_OFF = 26;
  var COL_W = '#ffd479';
  var COL_H = '#8ecbff';

  /* Which edges the width and height dimension lines hang off.
     Shared with the rotate handle so the handle can take the width edge the
     width line is NOT using. Otherwise, on a 90-degree-rotated shape the two
     land on top of each other and the handle becomes impossible to grab. */
  function dimEdgePick(e) {
    var c = corners(e);
    var wTop = [c[0], c[1]];
    var wBot = [c[3], c[2]];
    var hLft = [c[0], c[3]];
    var hRgt = [c[1], c[2]];
    var wPick = (wTop[0].y + wTop[1].y) >= (wBot[0].y + wBot[1].y) ? wTop : wBot;
    var hPick = (hLft[0].x + hLft[1].x) <= (hRgt[0].x + hRgt[1].x) ? hLft : hRgt;
    return {
      c: c,
      ctr: { x: (c[0].x + c[2].x) / 2, y: (c[0].y + c[2].y) / 2 },
      wPair: wPick,
      wFree: wPick === wTop ? wBot : wTop,
      hPair: hPick
    };
  }

  function dimBadge(e) {
    if (e.type === 'wall') {
      var len = Math.sqrt(e.w * e.w + e.h * e.h);
      var a = toScreen({ x: e.x, y: e.y });
      var b = toScreen({ x: e.x + e.w, y: e.y + e.h });
      var dx = b.x - a.x;
      var dy = b.y - a.y;
      var L = Math.sqrt(dx * dx + dy * dy) || 1;
      return dimPlate(
        (a.x + b.x) / 2 - (dy / L) * 22,
        (a.y + b.y) / 2 + (dx / L) * 22,
        readAngle(dx, dy),
        fmtIn(len) + ' (' + ftInShort(len) + ')',
        COL_W
      );
    }

    var pick = dimEdgePick(e);
    var c = pick.c;
    var ctr = pick.ctr;

    /* Width line below the shape, height line to its left, so a rotated shape
       still reads the same way. Then force a readable text direction. */
    var wPair = pick.wPair;
    var wEdge = wPair[1].x > wPair[0].x ? { a: wPair[0], b: wPair[1] } : { a: wPair[1], b: wPair[0] };

    var hPair = pick.hPair;
    var hEdge = hPair[1].y < hPair[0].y ? { a: hPair[0], b: hPair[1] } : { a: hPair[1], b: hPair[0] };

    var wl = offsetEdge(wEdge.a, wEdge.b, ctr, DIM_OFF); /* along the width edge  */
    var hl = offsetEdge(hEdge.a, hEdge.b, ctr, DIM_OFF); /* along the height edge */
    return dimLine(wl.a, wl.b, fmtIn(e.w) + ' (' + ftInShort(e.w) + ')', COL_W) +
      dimLine(hl.a, hl.b, fmtIn(e.h) + ' (' + ftInShort(e.h) + ')', COL_H);
  }

  function renderOverlay() {
    var s = '';
    var i;

    if (hoverId && sel.indexOf(hoverId) < 0) {
      var he = byId(hoverId);
      if (he) {
        var hc = corners(he);
        s += '<path d="M' + n2(hc[0].x) + ' ' + n2(hc[0].y) + 'L' + n2(hc[1].x) + ' ' + n2(hc[1].y) +
          'L' + n2(hc[2].x) + ' ' + n2(hc[2].y) + 'L' + n2(hc[3].x) + ' ' + n2(hc[3].y) + 'Z" ' +
          'fill="rgba(29,127,208,0.10)" stroke="#1d7fd0" stroke-width="1.4" pointer-events="none"/>';
      }
    }

    for (i = 0; i < sel.length; i++) {
      var e = byId(sel[i]);
      if (!e) continue;
      s += (e.type === 'wall') ? wallOverlay(e) : boxOverlay(e);
    }

    if (drag && drag.mode === 'marquee') {
      var a = drag.start;
      var b = drag.cur;
      s += '<rect x="' + n2(Math.min(a.x, b.x)) + '" y="' + n2(Math.min(a.y, b.y)) +
        '" width="' + n2(Math.abs(b.x - a.x)) + '" height="' + n2(Math.abs(b.y - a.y)) +
        '" fill="rgba(29,127,208,0.10)" stroke="#1d7fd0" stroke-width="1" ' +
        'stroke-dasharray="4 3" pointer-events="none"/>';
    }

    if (measure) {
      var ma = toScreen(measure.a);
      var s3 = '<circle cx="' + n2(ma.x) + '" cy="' + n2(ma.y) + '" r="3.5" fill="#d64550" pointer-events="none"/>';
      if (measure.b) {
        var mb = toScreen(measure.b);
        var dx = measure.b.x - measure.a.x;
        var dy = measure.b.y - measure.a.y;
        var dist = Math.sqrt(dx * dx + dy * dy);
        s3 += '<line x1="' + n2(ma.x) + '" y1="' + n2(ma.y) + '" x2="' + n2(mb.x) + '" y2="' + n2(mb.y) +
          '" stroke="#d64550" stroke-width="2" pointer-events="none"/>';
        s3 += '<circle cx="' + n2(mb.x) + '" cy="' + n2(mb.y) + '" r="3.5" fill="#d64550" pointer-events="none"/>';
        var mx = (ma.x + mb.x) / 2;
        var my = (ma.y + mb.y) / 2;
        s3 += '<rect x="' + n2(mx - 34) + '" y="' + n2(my - 22) + '" width="68" height="18" rx="3" ' +
          'fill="#ffffff" stroke="#d64550" stroke-width="1" pointer-events="none"/>';
        s3 += '<text x="' + n2(mx) + '" y="' + n2(my - 13) + '" text-anchor="middle" ' +
          'dominant-baseline="middle" font-size="11" font-family="system-ui,sans-serif" ' +
          'fill="#a8303a" pointer-events="none">' + esc(ftIn(dist)) + '</text>';
      }
      s += s3;
    }

    for (i = 0; i < snapGuides.length; i++) {
      var gd = snapGuides[i];
      var gp1, gp2;
      if (gd.axis === 'x') {
        gp1 = toScreen({ x: gd.v, y: gd.lo });
        gp2 = toScreen({ x: gd.v, y: gd.hi });
      } else {
        gp1 = toScreen({ x: gd.lo, y: gd.v });
        gp2 = toScreen({ x: gd.hi, y: gd.v });
      }
      s += '<line x1="' + n2(gp1.x) + '" y1="' + n2(gp1.y) + '" x2="' + n2(gp2.x) +
        '" y2="' + n2(gp2.y) + '" stroke="' + (gd.ghost ? GUIDE_GHOST_COL : GUIDE_COL) +
        '" stroke-width="1.5" stroke-dasharray="6 4" pointer-events="none"/>';
    }

    if (sel.length === 1) {
      var dsel = byId(sel[0]);
      if (dsel) s += dimBadge(dsel);
    }

    overlay.innerHTML = s;
  }

  function render() {
    elLayer.setAttribute('transform',
      'translate(' + n2(view.x) + ',' + n2(view.y) + ') scale(' + n2(view.scale) + ')');
    if (ghostLayer) {
      ghostLayer.setAttribute('transform',
        'translate(' + n2(view.x) + ',' + n2(view.y) + ') scale(' + n2(view.scale) + ')');
      ghostLayer.innerHTML = ghostHtml();
    }
    elLayer.innerHTML = elementsHtml();
    renderGrid();
    renderOverlay();
    updateStatus();
    updatePanelReadout();
    updateFloorCounts();
    updateGhostButton();
  }

  /* The ghost toggle only means something when there is a storey underneath. */
  function updateGhostButton() {
    var b = $('btn-ghost');
    if (!b) return;
    var below = floorBelow();
    b.disabled = !below;
    b.classList.toggle('active', !!below && ghostOn);
    b.title = below
      ? 'Show ' + below.name + ' as a ghost underneath (B)'
      : 'No floor below this one';
  }

  function toggleGhost() {
    var below = floorBelow();
    if (!below) {
      flash('Nothing below ' + (activeFloor() ? activeFloor().name : 'this floor'));
      return;
    }
    ghostOn = !ghostOn;
    render();
    flash(ghostOn ? 'Showing ' + below.name + ' underneath' : 'Ghost hidden');
  }

  /* Refresh the per-floor item counts in place. Rebuilding the tabs here would
     be wrong: render() runs on every pointermove, so it would thrash the DOM
     and drop hover state mid-drag. */
  function updateFloorCounts() {
    var host = $('floors');
    if (!host) return;
    var tabs = host.querySelectorAll('.floor-tab');
    var i, j;
    for (i = 0; i < tabs.length; i++) {
      var id = tabs[i].getAttribute('data-floor');
      var n = null;
      for (j = 0; j < doc.floors.length; j++) {
        if (doc.floors[j].id === id) n = doc.floors[j].elements.length;
      }
      var el = tabs[i].querySelector('.floor-count');
      if (n !== null && el && el.textContent !== String(n)) el.textContent = n;
    }
  }

  function scheduleRender() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () {
      rafId = 0;
      render();
    });
  }

  function updateStatus() {
    var pos = $('st-pos');
    if (pos && lastPointer) {
      pos.textContent = Math.round(lastPointer.x) + ', ' + Math.round(lastPointer.y) + ' in  (' +
        ftIn(lastPointer.x) + ' x ' + ftIn(lastPointer.y) + ')';
    }
    $('st-count').textContent = doc.elements.length + ' items';
    $('st-sel').textContent = sel.length ? sel.length + ' selected' : '';
    var unitPx = gridStep * view.scale;
    $('st-grid').textContent = unitPx < 1.5
      ? 'grid ' + gridStep + '"  (zoom in to see it)'
      : 'grid ' + gridStep + '"';
    $('st-zoom').textContent = Math.round(view.scale / BASE_PPI * 100) + '%';
  }

  var lastPointer = null;

  // ------------------------------------------------------------------
  // Element creation
  // ------------------------------------------------------------------
  function uid() {
    return 'e' + (doc.nextId++);
  }

  function makeRoom(x, y, w, h) {
    return {
      id: uid(),
      type: 'room',
      x: x,
      y: y,
      w: w,
      h: h,
      rot: 0,
      label: 'Room',
      props: { roomType: '', floor: 'wood', paint: 'cream' }
    };
  }

  function makeWall(x, y, w, h) {
    return {
      id: uid(),
      type: 'wall',
      x: x,
      y: y,
      w: w,
      h: h,
      rot: 0,
      label: '',
      props: { thickness: 6, paint: 'grey' }
    };
  }

  function makeFurn(id, x, y, w, h) {
    var def = FP.FURN_BY_ID[id];
    return {
      id: uid(),
      type: 'furn',
      x: x,
      y: y,
      w: w,
      h: h,
      rot: 0,
      label: def ? def.name : '',
      props: { furn: id, material: def ? def.mat : 'wood' }
    };
  }

  function makeOpening(id, x, y, w, h) {
    var def = FP.OPEN_BY_ID[id];
    return {
      id: uid(),
      type: 'open',
      x: x,
      y: y,
      w: w,
      h: h,
      rot: 0,
      label: def ? def.name : '',
      props: { open: id }
    };
  }

  function makeText(x, y, text) {
    return {
      id: uid(),
      type: 'text',
      x: x,
      y: y,
      w: Math.max(40, String(text).length * 9),
      h: 18,
      rot: 0,
      label: text,
      props: { fontSize: 14, color: '#33312d' }
    };
  }

  function shapeToElement(shape, x, y) {
    if (shape.type === 'room') {
      var r = makeRoom(x, y, shape.w, shape.d);
      if (shape.room) applyChip(r, 'room', shape.room);
      return r;
    }
    if (shape.type === 'wall') {
      var w = makeWall(x, y, shape.w, 0);
      w.props.thickness = shape.d || 6;
      return w;
    }
    if (shape.type === 'furn') return makeFurn(shape.furn, x, y, shape.w, shape.d);
    if (shape.type === 'open') return makeOpening(shape.open, x, y, shape.w, shape.d);
    return null;
  }

  // ------------------------------------------------------------------
  // Mutation helpers
  // ------------------------------------------------------------------
  function addElement(e, selectIt) {
    doc.elements.push(e);
    if (selectIt !== false) {
      sel = [e.id];
    }
    pushUndo();
    render();
    renderPanel();
  }

  function removeElements(ids) {
    var next = [];
    var i;
    for (i = 0; i < doc.elements.length; i++) {
      if (ids.indexOf(doc.elements[i].id) < 0) next.push(doc.elements[i]);
    }
    doc.elements = next;
    sel = [];
    pushUndo();
    render();
    renderPanel();
  }

  function duplicateSelection() {
    if (!sel.length) return;
    var added = [];
    var i;
    for (i = 0; i < sel.length; i++) {
      var e = byId(sel[i]);
      if (!e) continue;
      var copy = JSON.parse(JSON.stringify(e));
      copy.id = uid();
      copy.x = e.x + gridStep * 2;
      copy.y = e.y + gridStep * 2;
      doc.elements.push(copy);
      added.push(copy.id);
    }
    if (added.length) {
      sel = added;
      pushUndo();
      render();
      renderPanel();
    }
  }

  function bringToFront() {
    if (!sel.length) return;
    var picked = [];
    var rest = [];
    var i;
    for (i = 0; i < doc.elements.length; i++) {
      if (sel.indexOf(doc.elements[i].id) >= 0) picked.push(doc.elements[i]);
      else rest.push(doc.elements[i]);
    }
    doc.elements = rest.concat(picked);
    pushUndo();
    render();
  }

  function sendToBack() {
    if (!sel.length) return;
    var picked = [];
    var rest = [];
    var i;
    for (i = 0; i < doc.elements.length; i++) {
      if (sel.indexOf(doc.elements[i].id) >= 0) picked.push(doc.elements[i]);
      else rest.push(doc.elements[i]);
    }
    doc.elements = picked.concat(rest);
    pushUndo();
    render();
  }

  // ------------------------------------------------------------------
  // Property chips
  // ------------------------------------------------------------------
  function applyChip(e, group, value) {
    if (!e.props) e.props = {};
    if (group === 'room') {
      var t = roomTypeById(value);
      if (!t) return;
      e.label = t.name;
      e.props.roomType = t.id;
      if (t.floor) e.props.floor = t.floor;
      if (t.paint) e.props.paint = t.paint;
    } else if (group === 'floor') {
      e.props.floor = value;
    } else if (group === 'paint') {
      e.props.paint = value;
    } else if (group === 'material') {
      e.props.material = value;
    }
  }

  // ------------------------------------------------------------------
  // Interaction
  // ------------------------------------------------------------------
  function capture(ev) {
    try {
      svg.setPointerCapture(ev.pointerId);
    } catch (err) {
      /* ignore */
    }
  }

  function nodeFromEvent(ev) {
    var t = ev.target;
    while (t && t !== svg) {
      if (t.classList && t.classList.contains('el')) {
        return t.getAttribute('data-id');
      }
      t = t.parentNode;
    }
    return null;
  }

  function handleFromEvent(ev) {
    var t = ev.target;
    while (t && t !== svg) {
      if (t.getAttribute && t.getAttribute('data-handle')) return t;
      t = t.parentNode;
    }
    return null;
  }

  function onDown(ev) {
    if (ev.button === 1 || tool === 'pan' || (ev.button === 0 && spaceDown)) {
      startPan(ev);
      return;
    }
    if (ev.button !== 0) return;

    var hn = handleFromEvent(ev);
    if (hn) {
      startHandle(ev, hn);
      return;
    }

    var id = nodeFromEvent(ev);

    if (tool === 'select') {
      if (id) {
        if (ev.shiftKey) {
          toggleSel(id);
        } else if (sel.indexOf(id) < 0) {
          sel = [id];
        }
        renderOverlay();
        renderPanel();
        startMove(ev);
      } else {
        if (!ev.shiftKey) {
          sel = [];
          renderOverlay();
          renderPanel();
        }
        startMarquee(ev);
      }
      return;
    }

    if (tool === 'delete') {
      if (id) removeElements([id]);
      return;
    }

    if (tool === 'text') {
      var p = toModel(localPoint(ev));
      addElement(makeText(snapVal(p.x), snapVal(p.y), 'Label'));
      setTool('select');
      return;
    }

    if (tool === 'measure') {
      measureClick(ev);
      return;
    }
  }

  function startPan(ev) {
    drag = { mode: 'pan', start: localPoint(ev), vx: view.x, vy: view.y };
    capture(ev);
    svg.style.cursor = 'grabbing';
  }

  function startMove(ev) {
    var p = toModel(localPoint(ev));
    var list = [];
    var ids = [];
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;
    var i;
    for (i = 0; i < sel.length; i++) {
      var e = byId(sel[i]);
      if (!e) continue;
      list.push({ id: e.id, x: e.x, y: e.y });
      ids.push(e.id);
      var b = elBounds(e);
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    }
    drag = {
      mode: 'move',
      startModel: p,
      items: list,
      ids: ids,
      bbox: { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
    };
    capture(ev);
  }

  function startMarquee(ev) {
    var p = localPoint(ev);
    drag = { mode: 'marquee', start: p, cur: p };
    capture(ev);
  }

  function startHandle(ev, node) {
    var kind = node.getAttribute('data-handle');
    var id = node.getAttribute('data-id');
    var e = byId(id);
    if (!e) return;
    if (sel.indexOf(id) < 0) {
      sel = [id];
      renderPanel();
    }
    if (kind === 'wallend') {
      drag = { mode: 'wallend', id: id, end: node.getAttribute('data-end') };
    } else if (kind === 'rot') {
      drag = {
        mode: 'rotate',
        id: id,
        startRot: e.rot || 0,
        startAngle: angleTo(e, localPoint(ev))
      };
    } else {
      drag = {
        mode: 'resize',
        id: id,
        sx: parseInt(node.getAttribute('data-sx'), 10),
        sy: parseInt(node.getAttribute('data-sy'), 10)
      };
    }
    capture(ev);
  }

  function angleTo(e, screenPt) {
    var c = toScreen({ x: e.x + e.w / 2, y: e.y + e.h / 2 });
    return Math.atan2(screenPt.y - c.y, screenPt.x - c.x) * 180 / Math.PI;
  }

  function applyResize(e, sx, sy, p) {
    var x0 = e.x;
    var y0 = e.y;
    var w0 = e.w;
    var h0 = e.h;
    var hw = w0 / 2;
    var hh = h0 / 2;
    var cx = x0 + hw;
    var cy = y0 + hh;
    var a = (e.rot || 0) * Math.PI / 180;
    var cos = Math.cos(a);
    var sin = Math.sin(a);

    var alx = -sx * hw;
    var aly = -sy * hh;
    var ax = cx + alx * cos - aly * sin;
    var ay = cy + alx * sin + aly * cos;

    var dx = p.x - ax;
    var dy = p.y - ay;
    var lx = dx * cos + dy * sin;
    var ly = -dx * sin + dy * cos;

    var nw = sx !== 0 ? Math.max(MIN_SIZE, Math.abs(lx)) : w0;
    var nh = sy !== 0 ? Math.max(MIN_SIZE, Math.abs(ly)) : h0;

    snapGuides = [];

    /* Object snap works from the raw (unsnapped) edge, so a coarse grid unit
       cannot pull the shape out of reach of its neighbour before we look. The
       grid snap is the per-axis fallback. Unrotated shapes only - a rotated
       edge lives in its own frame. */
    var useObj = objSnapOn && !e.rot;
    var tg = useObj ? snapTargets([e.id]) : null;
    var th = useObj ? snapThreshold() : 0;
    var r;
    var doneW = false;
    var doneH = false;

    if (useObj && sx === 1) {
      r = nearestSnap([x0 + nw], tg.xs, th);
      if (r) {
        nw = Math.max(MIN_SIZE, r.target.v - x0);
        doneW = true;
        pushGuide('x', r, { x: x0, y: y0, w: nw, h: h0 });
      }
    } else if (useObj && sx === -1) {
      r = nearestSnap([x0 + w0 - nw], tg.xs, th);
      if (r) {
        nw = Math.max(MIN_SIZE, x0 + w0 - r.target.v);
        doneW = true;
        pushGuide('x', r, { x: x0 + w0 - nw, y: y0, w: nw, h: h0 });
      }
    }
    if (useObj && sy === 1) {
      r = nearestSnap([y0 + nh], tg.ys, th);
      if (r) {
        nh = Math.max(MIN_SIZE, r.target.v - y0);
        doneH = true;
        pushGuide('y', r, { x: x0, y: y0, w: w0, h: nh });
      }
    } else if (useObj && sy === -1) {
      r = nearestSnap([y0 + h0 - nh], tg.ys, th);
      if (r) {
        nh = Math.max(MIN_SIZE, y0 + h0 - r.target.v);
        doneH = true;
        pushGuide('y', r, { x: x0, y: y0 + h0 - nh, w: w0, h: nh });
      }
    }

    if (!doneW) nw = Math.max(MIN_SIZE, snapVal(nw));
    if (!doneH) nh = Math.max(MIN_SIZE, snapVal(nh));

    var gx = sx !== 0 ? (lx < 0 ? -1 : 1) : 0;
    var gy = sy !== 0 ? (ly < 0 ? -1 : 1) : 0;
    var ox = gx * nw / 2;
    var oy = gy * nh / 2;

    var ncx = ax + ox * cos - oy * sin;
    var ncy = ay + ox * sin + oy * cos;

    e.w = nw;
    e.h = nh;
    e.x = ncx - nw / 2;
    e.y = ncy - nh / 2;
  }

  function onMove(ev) {
    var sp = localPoint(ev);
    lastPointer = toModel(sp);

    if (!drag) {
      updateStatus();
      return;
    }

    var i;

    if (drag.mode === 'pan') {
      view.x = drag.vx + (sp.x - drag.start.x);
      view.y = drag.vy + (sp.y - drag.start.y);
      render();
      return;
    }

    if (drag.mode === 'move') {
      var p = toModel(sp);
      var dxm = p.x - drag.startModel.x;
      var dym = p.y - drag.startModel.y;
      var bb = drag.bbox;
      var rawX = bb.x + dxm;
      var rawY = bb.y + dym;
      var fx;
      var fy;
      var doneX = false;
      var doneY = false;

      snapGuides = [];
      if (objSnapOn) {
        var tg = snapTargets(drag.ids);
        var th = snapThreshold();
        var sxr = nearestSnap([rawX, rawX + bb.w / 2, rawX + bb.w], tg.xs, th);
        if (sxr) {
          fx = rawX + sxr.delta - bb.x;
          doneX = true;
          pushGuide('x', sxr, { x: rawX + sxr.delta, y: rawY, w: bb.w, h: bb.h });
        }
        var syr = nearestSnap([rawY, rawY + bb.h / 2, rawY + bb.h], tg.ys, th);
        if (syr) {
          fy = rawY + syr.delta - bb.y;
          doneY = true;
          pushGuide('y', syr, { x: rawX, y: rawY + syr.delta, w: bb.w, h: bb.h });
        }
      }
      if (!doneX) fx = snapVal(rawX) - bb.x;
      if (!doneY) fy = snapVal(rawY) - bb.y;

      for (i = 0; i < drag.items.length; i++) {
        var it = drag.items[i];
        var e = byId(it.id);
        if (!e) continue;
        e.x = it.x + fx;
        e.y = it.y + fy;
      }

      /* A lone opening re-latches to whatever wall it is dragged near, and the
         mouse decides which way it swings. This supersedes the edge/centre
         guides, which are meaningless once the opening is pinned to a wall. */
      if (drag.items.length === 1) {
        var eo2 = byId(drag.items[0].id);
        if (isOpening(eo2)) {
          var bc = openingBandCentre(eo2);
          if (attachOpeningToWall(eo2, bc.x, bc.y, p.x, p.y)) snapGuides = [];
        }
      }
      scheduleRender();
      return;
    }

    if (drag.mode === 'resize') {
      var er = byId(drag.id);
      if (er) applyResize(er, drag.sx, drag.sy, toModel(sp));
      scheduleRender();
      return;
    }

    if (drag.mode === 'rotate') {
      var eo = byId(drag.id);
      if (eo) {
        /* Remember where the opening's band is before rotating, so it can be
           re-latched to the same wall afterwards. */
        var wasBand = isOpening(eo) ? openingBandCentre(eo) : null;
        var ang = angleTo(eo, sp);
        var rot = drag.startRot + (ang - drag.startAngle);
        if (!ev.altKey) rot = Math.round(rot / 15) * 15;
        rot = ((rot % 360) + 360) % 360;
        eo.rot = Math.round(rot * 10) / 10;
        /* An opening cannot sit at an arbitrary angle on an axis-aligned wall,
           so re-latch it: whichever way it was dragged decides the side it
           faces, and it stays on the wall instead of drifting off it. */
        if (wasBand) attachOpeningToWall(eo, wasBand.x, wasBand.y);
      }
      scheduleRender();
      return;
    }

    if (drag.mode === 'wallend') {
      var ew = byId(drag.id);
      if (ew) {
        var pm = toModel(sp);
        var px = snapVal(pm.x);
        var py = snapVal(pm.y);
        if (drag.end === 'a') {
          var ex = ew.x + ew.w;
          var ey = ew.y + ew.h;
          ew.x = px;
          ew.y = py;
          ew.w = ex - px;
          ew.h = ey - py;
        } else {
          ew.w = px - ew.x;
          ew.h = py - ew.y;
        }
      }
      scheduleRender();
      return;
    }

    if (drag.mode === 'marquee') {
      drag.cur = sp;
      renderOverlay();
      return;
    }
  }

  function onUp(ev) {
    if (!drag) return;
    var d = drag;
    drag = null;
    snapGuides = [];

    if (d.mode === 'pan') {
      svg.style.cursor = cursorForTool();
      return;
    }

    if (d.mode === 'move' || d.mode === 'resize' || d.mode === 'rotate' || d.mode === 'wallend') {
      pushUndo();
      render();
      renderPanel();
      return;
    }

    if (d.mode === 'marquee') {
      var a = d.start;
      var b = d.cur;
      var x1 = Math.min(a.x, b.x);
      var y1 = Math.min(a.y, b.y);
      var x2 = Math.max(a.x, b.x);
      var y2 = Math.max(a.y, b.y);
      var m1 = toModel({ x: x1, y: y1 });
      var m2 = toModel({ x: x2, y: y2 });
      var picked = [];
      var i;
      for (i = 0; i < doc.elements.length; i++) {
        var e = doc.elements[i];
        if (e.x >= m1.x && e.y >= m1.y && e.x + e.w <= m2.x && e.y + e.h <= m2.y) {
          picked.push(e.id);
        }
      }
      sel = picked;
      render();
      renderPanel();
      return;
    }
  }

  function measureClick(ev) {
    var p = toModel(localPoint(ev));
    var pt = { x: snapVal(p.x), y: snapVal(p.y) };
    if (!measure || measure.b) {
      measure = { a: pt, b: null };
    } else {
      measure.b = pt;
    }
    renderOverlay();
  }

  // ------------------------------------------------------------------
  // Selection helpers
  // ------------------------------------------------------------------
  function toggleSel(id) {
    var i = sel.indexOf(id);
    if (i >= 0) sel.splice(i, 1);
    else sel.push(id);
  }

  function cursorForTool() {
    if (tool === 'select') return 'default';
    if (tool === 'pan') return 'grab';
    return 'crosshair';
  }

  /* One control drives both the snap increment and the drawn grid cell. */
  function setGridUnit(v) {
    gridStep = Math.max(0.5, parseFloat(v) || 1);
    var sel = $('grid-unit');
    if (sel) sel.value = String(gridStep);
    var snapIn = $('d-snap');
    if (snapIn) snapIn.value = gridStep;
    render();
  }

  function setTool(t) {
    tool = t;
    var btns = document.querySelectorAll('[data-tool]');
    var i;
    for (i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-tool') === t);
    }
    svg.style.cursor = cursorForTool();
    if (t !== 'measure') measure = null;
    renderOverlay();
    updateToolHint();
  }

  function updateToolHint() {
    var hints = {
      select: 'Select - click a shape to pick it up, drag to move, handles to resize and rotate',
      pan: 'Pan - drag to move the canvas',
      text: 'Text - click to place a label',
      measure: 'Measure - click two points to read the distance',
      delete: 'Delete - click a shape to remove it'
    };
    $('st-hint').textContent = hints[tool] || '';
  }

  // ------------------------------------------------------------------
  // Undo / redo
  // ------------------------------------------------------------------
  /* Snapshot the whole document rather than just the active floor, so undoing
     across a floor switch puts you back on the floor you were on. */
  function snapshot() {
    return JSON.stringify({
      floors: doc.floors,
      activeFloor: doc.activeFloor,
      nextId: doc.nextId
    });
  }

  function pushUndo() {
    undoStack.push(snapshot());
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
    saveLocal();
  }

  function restore(json) {
    var d = JSON.parse(json);
    if (d.floors) {
      doc.floors = d.floors;
      doc.activeFloor = d.activeFloor || (d.floors[0] && d.floors[0].id) || '';
    } else if (d.elements) {
      doc.elements = d.elements;
    }
    doc.nextId = d.nextId;
    sel = [];
    render();
    renderPanel();
    renderFloors();
  }

  function undo() {
    if (undoStack.length < 2) return;
    redoStack.push(undoStack.pop());
    restore(undoStack[undoStack.length - 1]);
  }

  function redo() {
    if (!redoStack.length) return;
    var s = redoStack.pop();
    undoStack.push(s);
    restore(s);
  }

  // ------------------------------------------------------------------
  // Local storage
  // ------------------------------------------------------------------
  /* Accept both shapes: the current {floors:[...]} and the older flat
     {elements:[...]} written by earlier versions, which becomes Floor 1. */
  function adoptDoc(d) {
    var floors = [];
    var i;
    if (d && d.floors && d.floors.length) {
      for (i = 0; i < d.floors.length; i++) {
        var f = d.floors[i] || {};
        floors.push({ id: f.id || '', name: f.name || '', elements: f.elements || [] });
      }
    } else if (d && d.elements && d.elements.length) {
      floors.push({ id: 'f1', name: 'Floor 1', elements: d.elements });
    }
    if (!floors.length) floors.push({ id: 'f1', name: 'Floor 1', elements: [] });

    /* Fill in anything missing an id, and remember the high-water mark so a
       newly added floor can never collide with an existing one. */
    floorSeq = 0;
    for (i = 0; i < floors.length; i++) {
      if (!floors[i].id) floors[i].id = 'f' + (i + 1);
      if (!floors[i].name) floors[i].name = 'Floor ' + (i + 1);
      var n = parseInt(String(floors[i].id).replace(/^f/, ''), 10);
      if (isFinite(n) && n > floorSeq) floorSeq = n;
    }

    var want = (d && d.activeFloor) ? d.activeFloor : '';
    var ok = false;
    for (i = 0; i < floors.length; i++) {
      if (floors[i].id === want) ok = true;
    }

    doc.floors = floors;
    doc.activeFloor = ok ? want : floors[0].id;
    doc.nextId = (d && d.nextId) || 1;
  }

  var saveTimer = 0;
  function saveLocal() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify({
          floors: doc.floors,
          activeFloor: doc.activeFloor,
          nextId: doc.nextId,
          view: view
        }));
      } catch (err) {
        /* storage full or blocked */
      }
    }, 400);
  }

  function loadLocal() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return false;
      var d = JSON.parse(raw);
      if (!d) return false;
      var hasAny = (d.floors && d.floors.length) || (d.elements && d.elements.length);
      if (!hasAny) return false;
      adoptDoc(d);
      if (d.view) view = d.view;
      return true;
    } catch (err) {
      return false;
    }
  }

  // ------------------------------------------------------------------
  // Panel
  // ------------------------------------------------------------------
  function row(label, inner) {
    return '<div class="row"><label>' + esc(label) + '</label><div class="ctl">' + inner + '</div></div>';
  }

  function numInput(id, value, step) {
    return '<input type="number" id="' + id + '" value="' + n2(value) + '" step="' + (step || 1) + '">';
  }

  function selectInput(id, options, value) {
    var s = '<select id="' + id + '">';
    var i;
    for (i = 0; i < options.length; i++) {
      var o = options[i];
      s += '<option value="' + esc(o.value) + '"' + (o.value === value ? ' selected' : '') + '>' +
        esc(o.label) + '</option>';
    }
    return s + '</select>';
  }

  function swatchRow(group, items, current) {
    var s = '<div class="swatches" data-chipgroup="' + group + '">';
    var i;
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      s += '<button class="swatch' + (it.value === current ? ' on' : '') +
        '" data-group="' + group + '" data-value="' + esc(it.value) + '" title="' + esc(it.label) +
        '" style="background:' + esc(it.swatch || it.color || '#ffffff') + '"></button>';
    }
    return s + '</div>';
  }

  /* One toggle per corner. Layout mirrors the room so TL/TR sit on the top row
     and BL/BR below, matching where the cut actually appears. */
  function cutButton(id, label, on) {
    return '<button class="cutbtn' + (on ? ' on' : '') + '" data-cut="' + id +
      '" title="Clip the ' + label + ' corner at 45 degrees">' + label + '</button>';
  }

  function typeLabel(e) {
    if (e.type === 'room') return 'Room';
    if (e.type === 'wall') return 'Wall';
    if (e.type === 'furn') return 'Furniture';
    if (e.type === 'open') return 'Opening';
    if (e.type === 'text') return 'Text';
    return 'Item';
  }

  function renderPanel() {
    var host = $('panel');

    if (!sel.length) {
      var af = activeFloor();
      host.innerHTML =
        '<h3>Floor plan</h3>' +
        row('Name', '<input type="text" id="d-name" value="' + esc(docName) + '">') +
        row('Floor name',
          '<input type="text" id="d-floor" maxlength="40" spellcheck="false" value="' +
          esc(af ? af.name : '') + '">') +
        row('Snap', '<input type="number" id="d-snap" value="' + gridStep + '" step="1" min="0.5">') +
        row('Items', '<span class="val">' + doc.elements.length + '</span>') +
        '<div class="hint">Drag a shape from the left palette onto the canvas. ' +
        'Drop a property chip onto a room to change how it looks.</div>';
      bindPanel();
      return;
    }

    if (sel.length > 1) {
      host.innerHTML = '<h3>' + sel.length + ' items selected</h3>' +
        '<div class="btnrow"><button data-act="front">Bring to front</button>' +
        '<button data-act="back">Send to back</button></div>' +
        '<div class="btnrow"><button data-act="dup">Duplicate</button>' +
        '<button data-act="del" class="danger">Delete</button></div>';
      bindPanel();
      return;
    }

    var e = byId(sel[0]);
    if (!e) {
      host.innerHTML = '';
      return;
    }

    var p = e.props || {};
    var h = '<h3>' + typeLabel(e) + '<span class="tid">' + esc(e.id) + '</span></h3>';

    h += row('Label', '<input type="text" id="f-label" value="' + esc(e.label) + '">');

    h += row('X', numInput('f-x', e.x) + '<span class="unit">in</span>');
    h += row('Y', numInput('f-y', e.y) + '<span class="unit">in</span>');
    h += row('Width', numInput('f-w', e.w) + '<span class="unit">in</span>');
    h += row('Height', numInput('f-h', e.h) + '<span class="unit">in</span>');
    h += row('Rotate', numInput('f-rot', e.rot || 0, 5) + '<span class="unit">deg</span>');
    h += '<div class="readout"></div>';

    if (e.type === 'wall') {
      h += row('Thickness', numInput('f-thick', p.thickness || 6) + '<span class="unit">in</span>');
    }

    if (e.type === 'room') {
      var rtOpts = [{ value: '', label: '(none)' }];
      var i;
      for (i = 0; i < FP.ROOM_TYPES.length; i++) {
        rtOpts.push({ value: FP.ROOM_TYPES[i].id, label: FP.ROOM_TYPES[i].name });
      }
      h += row('Room type', selectInput('f-roomtype', rtOpts, p.roomType || ''));
      var flOpts = [];
      for (i = 0; i < FP.FLOORS.length; i++) {
        flOpts.push({ value: FP.FLOORS[i].id, label: FP.FLOORS[i].name });
      }
      h += row('Flooring', selectInput('f-floor', flOpts, p.floor || 'none'));
      h += '<div class="lbl">Wall paint</div>' + swatchRow('paint', paintOptions(), p.paint || 'cream');

      /* 45-degree corner cuts. Clipping a corner turns the room into a polygon
         and the walls follow the new face automatically. */
      h += '<div class="lbl">45&deg; corner cuts</div>';
      h += '<div class="cuts">' +
        cutButton('tl', 'TL', p.cut && p.cut.tl) +
        cutButton('tr', 'TR', p.cut && p.cut.tr) +
        cutButton('bl', 'BL', p.cut && p.cut.bl) +
        cutButton('br', 'BR', p.cut && p.cut.br) + '</div>';
      if (hasCut(e)) {
        h += row('Cut size', numInput('f-cutsize', p.cutSize || DEFAULT_CUT) + '<span class="unit">in</span>');
      }

      /* Per-neighbour join control. This is what makes an L-shaped room work:
         keep the seam to its own other half open while walling off a
         same-type neighbour it also touches. */
      var nbs = neighboursOf(e);
      if (nbs.length) {
        h += '<div class="lbl">Neighbours</div>';
        for (i = 0; i < nbs.length; i++) {
          var nb = nbs[i];
          var ov = (p.joins && p.joins[nb.id]) || '';
          var eff = ov || (pairOpen(e, nb) ? 'open' : 'wall');
          h += '<div class="nb">' +
            '<span class="nb-name">' + esc(nb.label || 'Room') +
            ' <em>' + Math.round(nb.w) + 'x' + Math.round(nb.h) + '</em></span>' +
            '<span class="seg" data-nb="' + esc(nb.id) + '">' +
            '<button data-v="auto"' + (ov ? '' : ' class="on"') + '>Auto</button>' +
            '<button data-v="wall"' + (eff === 'wall' ? ' class="on"' : '') + '>Wall</button>' +
            '<button data-v="open"' + (eff === 'open' ? ' class="on"' : '') + '>Open</button>' +
            '</span></div>';
        }
      }
    }

    if (e.type === 'furn') {
      var matOpts = [];
      var k;
      for (k in FP.MATERIALS) {
        if (FP.MATERIALS.hasOwnProperty(k)) {
          matOpts.push({ value: k, label: FP.MATERIALS[k].name });
        }
      }
      h += row('Material', selectInput('f-material', matOpts, p.material || 'wood'));
      h += '<div class="lbl">Swatches</div>' + swatchRow('material', materialOptions(), p.material || 'wood');
    }

    if (e.type === 'text') {
      h += row('Size', numInput('f-font', p.fontSize || 14) + '<span class="unit">px</span>');
      h += row('Colour', '<input type="color" id="f-color" value="' + esc(p.color || '#33312d') + '">');
    }

    h += '<div class="lbl">Arrange</div>';
    h += '<div class="btnrow"><button data-act="front">Bring to front</button>' +
      '<button data-act="back">Send to back</button></div>';
    h += '<div class="btnrow"><button data-act="dup">Duplicate</button>' +
      '<button data-act="del" class="danger">Delete</button></div>';

    host.innerHTML = h;
    bindPanel();
    updatePanelReadout();
  }

  var docName = 'My House';

  function paintOptions() {
    var out = [];
    var i;
    for (i = 0; i < FP.PAINTS.length; i++) {
      out.push({ value: FP.PAINTS[i].id, label: FP.PAINTS[i].name, swatch: FP.PAINTS[i].color });
    }
    return out;
  }

  function materialOptions() {
    var out = [];
    var k;
    for (k in FP.MATERIALS) {
      if (FP.MATERIALS.hasOwnProperty(k)) {
        out.push({ value: k, label: FP.MATERIALS[k].name, swatch: FP.MATERIALS[k].swatch });
      }
    }
    return out;
  }

  function bindPanel() {
    var e = sel.length === 1 ? byId(sel[0]) : null;

    var nameIn = $('d-name');
    if (nameIn) {
      nameIn.addEventListener('input', function () {
        docName = this.value;
        saveLocal();
      });
    }

    var floorIn = $('d-floor');
    if (floorIn) {
      /* Remember what the name was when the field was focused. The input handler
         updates the model live so the tab tracks what you type, which means by
         the time `change` fires the model already holds the new value - so undo
         has to be handed a snapshot of the ORIGINAL name, not the current one. */
      var startName = floorIn.value;
      floorIn.addEventListener('input', function () {
        var f = activeFloor();
        if (f) {
          f.name = this.value;
          renderFloors();
          updateGhostButton();
        }
      });
      floorIn.addEventListener('change', function () {
        var f = activeFloor();
        if (!f) return;
        var v = String(this.value || '').trim().slice(0, 40) || startName;
        if (v === startName) {
          /* Nothing really changed, or it was blanked - put the name back. */
          f.name = startName;
          renderFloors();
          updateGhostButton();
          return;
        }
        /* Apply first, then snapshot: pushUndo records the state AFTER a change,
           so this entry holds the new name and the entry below it still holds
           the old one. Snapshotting before the change would make redo restore
           the wrong name. */
        f.name = v;
        pushUndo();
        render();
        renderFloors();
        renderPanel();
        saveLocal();
        flash('Renamed to ' + v);
      });
    }

    var snapIn = $('d-snap');
    if (snapIn) {
      snapIn.addEventListener('change', function () {
        setGridUnit(this.value);
      });
    }

    if (!e) {
      bindButtons();
      return;
    }

    function commit() {
      pushUndo();
      render();
      updatePanelReadout();
    }

    bindNum('f-x', function (v) {
      e.x = v;
      commit();
    });
    bindNum('f-y', function (v) {
      e.y = v;
      commit();
    });
    bindNum('f-w', function (v) {
      e.w = Math.max(MIN_SIZE, v);
      commit();
    });
    bindNum('f-h', function (v) {
      e.h = Math.max(MIN_SIZE, v);
      commit();
    });
    bindNum('f-rot', function (v) {
      e.rot = v;
      commit();
    });
    bindNum('f-thick', function (v) {
      e.props.thickness = Math.max(2, v);
      commit();
    });
    bindNum('f-font', function (v) {
      e.props.fontSize = Math.max(6, v);
      commit();
    });

    var lab = $('f-label');
    if (lab) {
      lab.addEventListener('input', function () {
        e.label = this.value;
        render();
        saveLocal();
      });
      lab.addEventListener('change', function () {
        pushUndo();
      });
    }

    var rt = $('f-roomtype');
    if (rt) {
      rt.addEventListener('change', function () {
        if (this.value) applyChip(e, 'room', this.value);
        else e.props.roomType = '';
        pushUndo();
        render();
        renderPanel();
      });
    }

    var fl = $('f-floor');
    if (fl) {
      fl.addEventListener('change', function () {
        e.props.floor = this.value;
        pushUndo();
        render();
      });
    }

    var mt = $('f-material');
    if (mt) {
      mt.addEventListener('change', function () {
        e.props.material = this.value;
        pushUndo();
        render();
        renderPanel();
      });
    }

    var col = $('f-color');
    if (col) {
      col.addEventListener('input', function () {
        e.props.color = this.value;
        render();
      });
      col.addEventListener('change', function () {
        pushUndo();
      });
    }

    var swatches = document.querySelectorAll('#panel .swatch');
    var i;
    for (i = 0; i < swatches.length; i++) {
      swatches[i].addEventListener('click', function () {
        applyChip(e, this.getAttribute('data-group'), this.getAttribute('data-value'));
        pushUndo();
        render();
        renderPanel();
      });
    }

    var segs = document.querySelectorAll('#panel .seg');
    var s;
    for (s = 0; s < segs.length; s++) {
      (function (seg) {
        var nbid = seg.getAttribute('data-nb');
        var bs = seg.querySelectorAll('button');
        var b;
        for (b = 0; b < bs.length; b++) {
          bs[b].addEventListener('click', function () {
            var v = this.getAttribute('data-v');
            if (!e.props) e.props = {};
            if (!e.props.joins) e.props.joins = {};
            if (v === 'auto') delete e.props.joins[nbid];
            else e.props.joins[nbid] = v;
            pushUndo();
            render();
            renderPanel();
          });
        }
      }(segs[s]));
    }

    var cuts = document.querySelectorAll('#panel .cutbtn');
    var ci;
    for (ci = 0; ci < cuts.length; ci++) {
      cuts[ci].addEventListener('click', function () {
        var key = this.getAttribute('data-cut');
        if (!e.props.cut) e.props.cut = {};
        if (e.props.cut[key]) delete e.props.cut[key];
        else e.props.cut[key] = true;
        pushUndo();
        render();
        renderPanel();
      });
    }

    var cs = $('f-cutsize');
    if (cs) {
      cs.addEventListener('input', function () {
        e.props.cutSize = +this.value || 0;
        render();
      });
      cs.addEventListener('change', function () {
        e.props.cutSize = clamp(+this.value || DEFAULT_CUT, 2, Math.min(e.w, e.h) / 2);
        pushUndo();
        render();
        renderPanel();
      });
    }

    bindButtons();
  }

  function bindNum(id, fn) {
    var el = $(id);
    if (!el) return;
    el.addEventListener('change', function () {
      var v = parseFloat(this.value);
      if (!isNaN(v)) fn(v);
    });
  }

  function updatePanelReadout() {
    var e = sel.length === 1 ? byId(sel[0]) : null;
    var out = document.querySelector('#panel .readout');
    if (!e || !out) return;
    if (e.type === 'wall') {
      var len = Math.sqrt(e.w * e.w + e.h * e.h);
      out.textContent = fmtIn(len) + ' long   ' + ftIn(len);
      return;
    }
    out.textContent = fmtIn(e.w) + ' x ' + fmtIn(e.h) + '   ' + ftIn(e.w) + ' x ' + ftIn(e.h);
  }

  function bindButtons() {
    var btns = document.querySelectorAll('#panel [data-act]');
    var i;
    for (i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function () {
        var act = this.getAttribute('data-act');
        if (act === 'front') bringToFront();
        else if (act === 'back') sendToBack();
        else if (act === 'dup') duplicateSelection();
        else if (act === 'del') removeElements(sel.slice());
        renderPanel();
      });
    }
  }

  // ------------------------------------------------------------------
  // Palettes
  // ------------------------------------------------------------------
  function shapeIcon(it) {
    if (it.type === 'room') {
      return '<svg viewBox="0 0 22 22" width="22" height="22">' +
        '<rect x="2" y="2" width="18" height="18" fill="#f7f5f0" stroke="#8a8378" stroke-width="1.6"/></svg>';
    }
    if (it.type === 'wall') {
      return '<svg viewBox="0 0 22 22" width="22" height="22">' +
        '<rect x="1" y="8" width="20" height="6" fill="#d8d5cf" stroke="#8a8378" stroke-width="1"/></svg>';
    }
    if (it.type === 'open') {
      var od = FP.OPEN_BY_ID[it.open];
      if (!od) return '';
      return '<svg viewBox="-1 -1 22 22" width="22" height="22">' + od.draw(20, 20) + '</svg>';
    }
    if (it.type === 'furn') {
      var fd = FP.FURN_BY_ID[it.furn];
      if (!fd) return '';
      var m = FP.MATERIALS[fd.mat] || FP.MATERIALS.wood;
      return '<svg viewBox="-1 -1 22 22" width="22" height="22">' + fd.draw(20, 20, m) + '</svg>';
    }
    return '';
  }

  function buildShapePalette() {
    var host = $('shape-list');
    var html = '';
    var i, j, cat, it;
    for (i = 0; i < FP.SHAPES.length; i++) {
      cat = FP.SHAPES[i];
      var cls = cat.collapsed ? ' closed' : '';
      html += '<div class="pal-group" data-cat="' + i + '">';
      html += '<div class="pal-head' + cls + '" data-group="' + i + '">' + esc(cat.name) + '</div>';
      html += '<div class="pal-body' + cls + '">';
      for (j = 0; j < cat.items.length; j++) {
        it = cat.items[j];
        html += '<div class="pal-item" draggable="true" data-shape="' + esc(it.id) + '" data-name="' +
          esc((it.name + ' ' + cat.name).toLowerCase()) + '" title="' + esc(it.name) + '">';
        html += '<span class="pal-icon">' + shapeIcon(it) + '</span>';
        html += '<span class="pal-name">' + esc(it.name) + '</span>';
        html += '<span class="pal-size">' + it.w + 'x' + it.d + '</span>';
        html += '</div>';
      }
      html += '</div></div>';
    }
    host.innerHTML = html;

    var items = host.querySelectorAll('.pal-item');
    for (i = 0; i < items.length; i++) {
      items[i].addEventListener('dragstart', function (ev) {
        ev.dataTransfer.setData(DRAG_TYPE, 'shape:' + this.getAttribute('data-shape'));
        ev.dataTransfer.setData('text/plain', 'shape:' + this.getAttribute('data-shape'));
        ev.dataTransfer.effectAllowed = 'copy';
      });
      items[i].addEventListener('dblclick', function () {
        var sh = SHAPE_BY_ID[this.getAttribute('data-shape')];
        if (sh) addShapeAtCenter(sh);
      });
    }

    var heads = host.querySelectorAll('.pal-head');
    for (i = 0; i < heads.length; i++) {
      heads[i].addEventListener('click', function () {
        var body = this.nextElementSibling;
        if (body) body.classList.toggle('closed');
        this.classList.toggle('closed');
      });
    }
  }

  function addShapeAtCenter(sh) {
    var c = toModel({ x: svg.clientWidth / 2, y: svg.clientHeight / 2 });
    var x = snapVal(c.x - sh.w / 2);
    var y = snapVal(c.y - sh.d / 2);
    var e = shapeToElement(sh, x, y);
    if (e) {
      attachOpeningToWall(e, c.x, c.y, c.x, c.y);
      addElement(e);
    }
  }

  function filterShapes(term) {
    var q = String(term || '').trim().toLowerCase();
    var groups = document.querySelectorAll('#shape-list .pal-group');
    var i, j;
    for (i = 0; i < groups.length; i++) {
      var cat = FP.SHAPES[parseInt(groups[i].getAttribute('data-cat'), 10)];
      var items = groups[i].querySelectorAll('.pal-item');
      var hits = 0;
      for (j = 0; j < items.length; j++) {
        var name = items[j].getAttribute('data-name') || '';
        var match = !q || name.indexOf(q) >= 0;
        items[j].style.display = match ? '' : 'none';
        if (match) hits++;
      }
      groups[i].style.display = hits ? '' : 'none';
      var body = groups[i].querySelector('.pal-body');
      var head = groups[i].querySelector('.pal-head');
      var closed = q ? false : !!(cat && cat.collapsed);
      if (body) body.classList.toggle('closed', closed);
      if (head) head.classList.toggle('closed', closed);
    }
  }

  function chipGroup(title, group, items) {
    var s = '<div class="chip-group">';
    s += '<div class="chip-head" data-group="' + esc(group) + '">' + esc(title) + '</div>';
    s += '<div class="chip-body">';
    var i;
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      s += '<div class="chip" draggable="true" data-chip="' + esc(group + '|' + it.value) +
        '" title="Drag onto a shape">';
      if (it.swatch) {
        s += '<span class="chip-dot" style="background:' + esc(it.swatch) + '"></span>';
      }
      s += '<span>' + esc(it.label) + '</span></div>';
    }
    return s + '</div></div>';
  }

  function buildChips() {
    var host = $('chip-list');
    var html = '';
    var i;
    html += chipGroup('Room type', 'room', (function () {
      var out = [];
      for (i = 0; i < FP.ROOM_TYPES.length; i++) {
        out.push({ value: FP.ROOM_TYPES[i].id, label: FP.ROOM_TYPES[i].name });
      }
      return out;
    }()));
    html += chipGroup('Flooring', 'floor', (function () {
      var out = [];
      for (i = 0; i < FP.FLOORS.length; i++) {
        out.push({ value: FP.FLOORS[i].id, label: FP.FLOORS[i].name, swatch: FP.FLOORS[i].swatch });
      }
      return out;
    }()));
    html += chipGroup('Wall paint', 'paint', paintOptions());
    html += chipGroup('Material', 'material', materialOptions());
    host.innerHTML = html;

    var chips = host.querySelectorAll('.chip');
    for (i = 0; i < chips.length; i++) {
      chips[i].addEventListener('dragstart', function (ev) {
        var v = this.getAttribute('data-chip');
        ev.dataTransfer.setData(DRAG_TYPE, 'chip:' + v);
        ev.dataTransfer.setData('text/plain', 'chip:' + v);
        ev.dataTransfer.effectAllowed = 'copy';
      });
    }

    var heads = host.querySelectorAll('.chip-head');
    for (i = 0; i < heads.length; i++) {
      heads[i].addEventListener('click', function () {
        var body = this.nextElementSibling;
        if (body) body.classList.toggle('closed');
        this.classList.toggle('closed');
      });
    }
  }

  // ------------------------------------------------------------------
  // Drag and drop onto the canvas
  // ------------------------------------------------------------------
  function elementAtClient(cx, cy) {
    overlay.style.pointerEvents = 'none';
    var node = document.elementFromPoint(cx, cy);
    overlay.style.pointerEvents = '';
    var id = null;
    while (node && node !== svg) {
      if (node.classList && node.classList.contains('el')) {
        id = node.getAttribute('data-id');
        break;
      }
      node = node.parentNode;
    }
    if (!id) return null;
    return byId(id);
  }

  function onDragOver(ev) {
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
    var el = elementAtClient(ev.clientX, ev.clientY);
    var nid = el ? el.id : null;
    if (nid !== hoverId) {
      hoverId = nid;
      renderOverlay();
    }
  }

  function onDragLeave(ev) {
    if (ev.target === stage || ev.target === svg) {
      hoverId = null;
      renderOverlay();
    }
  }

  function onDrop(ev) {
    ev.preventDefault();
    hoverId = null;
    var payload = ev.dataTransfer.getData(DRAG_TYPE) || ev.dataTransfer.getData('text/plain');
    if (!payload) return;

    var r = svg.getBoundingClientRect();
    var p = toModel({ x: ev.clientX - r.left, y: ev.clientY - r.top });
    var kind = payload.slice(0, payload.indexOf(':'));
    var rest = payload.slice(payload.indexOf(':') + 1);

    if (kind === 'shape') {
      var sh = SHAPE_BY_ID[rest];
      if (!sh) return;
      var x = snapVal(p.x - sh.w / 2);
      var y = snapVal(p.y - sh.d / 2);
      /* Dropping counts as placing, so nudge onto a nearby edge or centre.
         snapTargets() includes the ghosted floor below while it is showing,
         which is what lets an upper storey land squarely over the one beneath. */
      if (objSnapOn) {
        var tg = snapTargets([]);
        var th = snapThreshold();
        var sxr = nearestSnap([x, x + sh.w / 2, x + sh.w], tg.xs, th);
        if (sxr) x += sxr.delta;
        var syr = nearestSnap([y, y + sh.d / 2, y + sh.d], tg.ys, th);
        if (syr) y += syr.delta;
      }
      var e = shapeToElement(sh, x, y);
      if (e) {
        attachOpeningToWall(e, p.x, p.y, p.x, p.y);
        addElement(e);
      }
      return;
    }

    if (kind === 'chip') {
      var bar = rest.indexOf('|');
      var group = rest.slice(0, bar);
      var value = rest.slice(bar + 1);
      var target = elementAtClient(ev.clientX, ev.clientY);
      if (!target) {
        flash('Drop a property chip onto a shape');
        renderOverlay();
        return;
      }
      applyChip(target, group, value);
      sel = [target.id];
      pushUndo();
      render();
      renderPanel();
      flash(target.label ? target.label + ' - ' + group + ' set' : group + ' set');
    }
  }

  // ------------------------------------------------------------------
  // Export / import
  // ------------------------------------------------------------------
  function bounds() {
    if (!doc.elements.length) return null;
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;
    var i;
    for (i = 0; i < doc.elements.length; i++) {
      var e = doc.elements[i];
      var c = corners(e);
      var j;
      for (j = 0; j < c.length; j++) {
        var m = toModel(c[j]);
        if (m.x < minX) minX = m.x;
        if (m.y < minY) minY = m.y;
        if (m.x > maxX) maxX = m.x;
        if (m.y > maxY) maxY = m.y;
      }
    }
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
  }

  function buildSvg(pad) {
    var b = bounds();
    if (!b) return null;
    var w = (b.maxX - b.minX) + pad * 2;
    var h = (b.maxY - b.minY) + pad * 2;
    var vx = b.minX - pad;
    var vy = b.minY - pad;
    var out = '<svg xmlns="http://www.w3.org/2000/svg" width="' + n2(w) + '" height="' + n2(h) +
      '" viewBox="' + n2(vx) + ' ' + n2(vy) + ' ' + n2(w) + ' ' + n2(h) + '">';
    out += '<defs>' + defsHtml + '</defs>';
    out += '<rect x="' + n2(vx) + '" y="' + n2(vy) + '" width="' + n2(w) + '" height="' + n2(h) +
      '" fill="#ffffff"/>';
    out += elementsHtml();
    out += '</svg>';
    return out;
  }

  function download(name, mime, data) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 2000);
  }

  function exportSvg() {
    var s = buildSvg(12);
    if (!s) {
      flash('Nothing to export yet');
      return;
    }
    download('floorplan.svg', 'image/svg+xml', s);
  }

  function exportPng() {
    var s = buildSvg(12);
    if (!s) {
      flash('Nothing to export yet');
      return;
    }
    var scale = 3;
    var blob = new Blob([s], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var img = new Image();
    img.onload = function () {
      var cv = document.createElement('canvas');
      cv.width = Math.round(img.width * scale);
      cv.height = Math.round(img.height * scale);
      var ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      cv.toBlob(function (b) {
        download('floorplan.png', 'image/png', b);
      }, 'image/png');
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      flash('PNG export failed - try SVG export');
    };
    img.src = url;
  }

  function exportJson() {
    download('floorplan.json', 'application/json', JSON.stringify({
      app: 'spore-floor',
      version: 2,
      name: docName,
      nextId: doc.nextId,
      activeFloor: doc.activeFloor,
      floors: doc.floors
    }, null, 2));
  }

  function importJson(text) {
    var d = JSON.parse(text);
    if (!d || (!d.elements && !d.floors)) throw new Error('Not a floor plan file');
    adoptDoc(d);
    if (d.name) docName = d.name;
    sel = [];
    undoStack = [snapshot()];
    redoStack = [];
    render();
    renderPanel();
    renderFloors();
    fitView();
  }

  function fitView() {
    var b = bounds();
    if (!b) {
      view = { x: 90, y: 70, scale: 2 };
      render();
      return;
    }
    var w = b.maxX - b.minX;
    var h = b.maxY - b.minY;
    if (w < 1) w = 1;
    if (h < 1) h = 1;
    var pad = 60;
    var sx = (svg.clientWidth - pad * 2) / w;
    var sy = (svg.clientHeight - pad * 2) / h;
    var sc = clamp(Math.min(sx, sy), ZOOM_MIN, ZOOM_MAX);
    view.scale = sc;
    view.x = pad - b.minX * sc + Math.max(0, (svg.clientWidth - pad * 2 - w * sc) / 2);
    view.y = pad - b.minY * sc + Math.max(0, (svg.clientHeight - pad * 2 - h * sc) / 2);
    render();
  }

  function clearAll() {
    if (!doc.elements.length) return;
    var f = activeFloor();
    if (!window.confirm('Clear everything on ' + (f ? f.name : 'this floor') + '?')) return;
    doc.elements = [];
    sel = [];
    pushUndo();
    render();
    renderPanel();
    renderFloors();
  }

  // ------------------------------------------------------------------
  // Floors
  // ------------------------------------------------------------------
  /* One tab per storey. The active floor is the one whose grid is on screen;
     every other floor keeps its own elements untouched. */
  function renderFloors() {
    var host = $('floors');
    if (!host) return;
    var s = '<span class="floors-label">Floors</span>';
    var i;
    for (i = 0; i < doc.floors.length; i++) {
      var f = doc.floors[i];
      var on = f.id === doc.activeFloor;
      if (renamingFloor === f.id) {
        /* Renaming in place: the tab becomes an input until Enter or blur. */
        s += '<div class="floor-tab on editing">' +
          '<input type="text" class="floor-rename" data-rename="' + esc(f.id) +
          '" value="' + esc(f.name) + '" maxlength="40" spellcheck="false">' +
          '</div>';
        continue;
      }
      var n = f.elements.length;
      s += '<div class="floor-tab' + (on ? ' on' : '') + '" data-floor="' + esc(f.id) +
        '" title="' + esc(f.name) + ' - ' + n + ' item' + (n === 1 ? '' : 's') +
        ' (double click to rename)">' +
        '<span class="floor-name">' + esc(f.name) + '</span>' +
        '<span class="floor-count">' + n + '</span>' +
        (on && doc.floors.length > 1
          ? '<button class="floor-del" data-del="' + esc(f.id) +
            '" title="Remove ' + esc(f.name) + '">&#10005;</button>'
          : '') +
        '</div>';
    }
    s += '<button id="floor-add" class="floor-add" title="Add an empty floor">+ Floor</button>';
    host.innerHTML = s;
    bindFloors();
  }

  function startRename(id) {
    if (!id) return;
    renamingFloor = id;
    renderFloors();
  }

  function commitRename(id, value) {
    if (renamingFloor !== id) return;   /* Enter then blur must not double-apply */
    renamingFloor = null;
    var f = null;
    var i;
    for (i = 0; i < doc.floors.length; i++) {
      if (doc.floors[i].id === id) f = doc.floors[i];
    }
    var v = String(value == null ? '' : value).trim().slice(0, 40);
    if (f && v && v !== f.name) {
      /* Apply first, then snapshot - see the note in the panel's floor field. */
      f.name = v;
      pushUndo();
      render();
      renderPanel();
      saveLocal();
      flash('Renamed to ' + v);
    }
    renderFloors();
  }

  function cancelRename() {
    renamingFloor = null;
    renderFloors();
  }

  function bindFloors() {
    var i;
    var tabs = document.querySelectorAll('#floors .floor-tab');
    for (i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function (ev) {
        var t = ev.target;
        if (t && t.getAttribute && (t.getAttribute('data-del') || t.getAttribute('data-rename'))) return;
        if (t && t.classList && t.classList.contains('floor-rename')) return;
        switchFloor(this.getAttribute('data-floor'));
      });
      tabs[i].addEventListener('dblclick', function (ev) {
        var t = ev.target;
        if (t && t.getAttribute && t.getAttribute('data-del')) return;
        if (t && t.classList && t.classList.contains('floor-rename')) return;
        startRename(this.getAttribute('data-floor'));
      });
    }
    var dels = document.querySelectorAll('#floors .floor-del');
    for (i = 0; i < dels.length; i++) {
      dels[i].addEventListener('click', function (ev) {
        ev.stopPropagation();
        removeFloor(this.getAttribute('data-del'));
      });
    }
    var add = $('floor-add');
    if (add) add.addEventListener('click', addFloor);

    var inp = document.querySelector('#floors .floor-rename');
    if (inp) {
      inp.focus();
      inp.select();
      inp.addEventListener('click', function (ev) { ev.stopPropagation(); });
      inp.addEventListener('dblclick', function (ev) { ev.stopPropagation(); });
      inp.addEventListener('keydown', function (ev) {
        ev.stopPropagation();          /* keep shortcuts out of the field */
        if (ev.key === 'Enter') {
          ev.preventDefault();
          commitRename(this.getAttribute('data-rename'), this.value);
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          cancelRename();
        }
      });
      inp.addEventListener('blur', function () {
        commitRename(this.getAttribute('data-rename'), this.value);
      });
    }
  }

  function switchFloor(id) {
    if (!id || id === doc.activeFloor) return;
    var found = false;
    var i;
    for (i = 0; i < doc.floors.length; i++) {
      if (doc.floors[i].id === id) found = true;
    }
    if (!found) return;
    doc.activeFloor = id;
    /* Each floor gets a clean undo history - stepping back through edits made
       on a different storey would be more confusing than helpful. */
    sel = [];
    hoverId = null;
    snapGuides = [];
    measure = null;
    undoStack = [snapshot()];
    redoStack = [];
    render();
    renderPanel();
    renderFloors();
    saveLocal();
    var f = activeFloor();
    if (f) flash(f.name + (f.elements.length ? '' : ' - empty, drag shapes in'));
  }

  function addFloor() {
    var f = newFloor();
    doc.floors.push(f);
    renderFloors();
    switchFloor(f.id);
  }

  function removeFloor(id) {
    if (doc.floors.length <= 1) {
      flash('A plan needs at least one floor');
      return;
    }
    var i;
    for (i = 0; i < doc.floors.length; i++) {
      if (doc.floors[i].id !== id) continue;
      var f = doc.floors[i];
      if (f.elements.length &&
          !window.confirm('Delete ' + f.name + ' and its ' + f.elements.length + ' items?')) {
        return;
      }
      doc.floors.splice(i, 1);
      if (doc.activeFloor === id) doc.activeFloor = doc.floors[0].id;
      sel = [];
      undoStack = [snapshot()];
      redoStack = [];
      render();
      renderPanel();
      renderFloors();
      saveLocal();
      flash('Removed ' + f.name);
      return;
    }
  }

  // ------------------------------------------------------------------
  // Toast
  // ------------------------------------------------------------------
  var flashTimer = 0;
  function flash(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(function () {
      t.classList.remove('show');
    }, 1800);
  }

  // ------------------------------------------------------------------
  // Keyboard
  // ------------------------------------------------------------------
  function onKeyDown(ev) {
    var tag = (ev.target && ev.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (ev.key === 'Escape') ev.target.blur();
      return;
    }

    if (ev.code === 'Space') {
      spaceDown = true;
      svg.style.cursor = 'grab';
      ev.preventDefault();
      return;
    }

    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) redo();
      else undo();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') {
      ev.preventDefault();
      redo();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd') {
      ev.preventDefault();
      duplicateSelection();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'a') {
      ev.preventDefault();
      sel = [];
      var i;
      for (i = 0; i < doc.elements.length; i++) sel.push(doc.elements[i].id);
      render();
      renderPanel();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      exportJson();
      return;
    }

    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      if (sel.length) removeElements(sel.slice());
      return;
    }

    if (ev.key === 'Escape') {
      sel = [];
      measure = null;
      drag = null;
      render();
      renderPanel();
      return;
    }

    if (ev.key.indexOf('Arrow') === 0) {
      if (!sel.length) return;
      ev.preventDefault();
      var step = ev.shiftKey ? gridStep : 1;
      var dx = 0;
      var dy = 0;
      if (ev.key === 'ArrowLeft') dx = -step;
      if (ev.key === 'ArrowRight') dx = step;
      if (ev.key === 'ArrowUp') dy = -step;
      if (ev.key === 'ArrowDown') dy = step;
      var j;
      for (j = 0; j < sel.length; j++) {
        var e = byId(sel[j]);
        if (e) {
          e.x += dx;
          e.y += dy;
        }
      }
      scheduleRender();
      pushUndo();
      return;
    }

    var k = ev.key.toLowerCase();
    if (k === 'v') setTool('select');
    else if (k === 'h') setTool('pan');
    else if (k === 't') setTool('text');
    else if (k === 'm') setTool('measure');
    else if (k === 'x') setTool('delete');
    else if (k === 's') {
      objSnapOn = !objSnapOn;
      var ob = $('btn-osnap');
      if (ob) ob.classList.toggle('active', objSnapOn);
      flash(objSnapOn ? 'Snap to shapes on' : 'Snap to shapes off');
    }
    else if (k === 'w') {
      autoWallsOn = !autoWallsOn;
      var wbtn = $('btn-walls');
      if (wbtn) wbtn.classList.toggle('active', autoWallsOn);
      render();
      flash(autoWallsOn ? 'Auto walls on' : 'Auto walls off');
    }
    else if (k === 'b') toggleGhost();
    else if (k === 'g') {
      gridOn = !gridOn;
      $('btn-grid').classList.toggle('active', gridOn);
      renderGrid();
    } else if (k === 'f') fitView();
  }

  function onKeyUp(ev) {
    if (ev.code === 'Space') {
      spaceDown = false;
      svg.style.cursor = cursorForTool();
    }
  }

  // ------------------------------------------------------------------
  // Wiring
  // ------------------------------------------------------------------
  function bindToolbar() {
    var btns = document.querySelectorAll('[data-tool]');
    var i;
    for (i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function () {
        setTool(this.getAttribute('data-tool'));
      });
    }

    var filt = $('shape-filter');
    if (filt) {
      filt.addEventListener('input', function () {
        filterShapes(this.value);
      });
      filt.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape') {
          this.value = '';
          filterShapes('');
          this.blur();
        }
      });
    }

    var gu = $('grid-unit');
    if (gu) {
      gu.value = String(gridStep);
      gu.addEventListener('change', function () {
        setGridUnit(this.value);
        flash('Grid and snap: ' + gridStep + ' in');
      });
    }

    $('btn-undo').addEventListener('click', undo);
    $('btn-redo').addEventListener('click', redo);
    $('btn-zin').addEventListener('click', function () {
      setZoom(view.scale * 1.25);
    });
    $('btn-zout').addEventListener('click', function () {
      setZoom(view.scale / 1.25);
    });
    $('btn-z100').addEventListener('click', function () {
      setZoom(BASE_PPI);
    });
    $('btn-fit').addEventListener('click', fitView);

    $('btn-grid').addEventListener('click', function () {
      gridOn = !gridOn;
      this.classList.toggle('active', gridOn);
      renderGrid();
    });
    $('btn-snap').addEventListener('click', function () {
      snapOn = !snapOn;
      this.classList.toggle('active', snapOn);
      flash(snapOn ? 'Snap on (' + gridStep + ' in)' : 'Snap off');
    });
    var osn = $('btn-osnap');
    if (osn) {
      osn.classList.toggle('active', objSnapOn);
      osn.addEventListener('click', function () {
        objSnapOn = !objSnapOn;
        this.classList.toggle('active', objSnapOn);
        flash(objSnapOn ? 'Snap to shapes on - edges and centres' : 'Snap to shapes off');
      });
    }

    var wb = $('btn-walls');
    if (wb) {
      wb.classList.toggle('active', autoWallsOn);
      wb.addEventListener('click', function () {
        autoWallsOn = !autoWallsOn;
        this.classList.toggle('active', autoWallsOn);
        render();
        flash(autoWallsOn ? 'Auto walls on' : 'Auto walls off');
      });
    }

    $('btn-tags').addEventListener('click', function () {
      showTags = !showTags;
      this.classList.toggle('active', showTags);
      render();
    });

    $('btn-png').addEventListener('click', exportPng);
    $('btn-svg').addEventListener('click', exportSvg);
    $('btn-json').addEventListener('click', exportJson);
    $('btn-clear').addEventListener('click', clearAll);

    var gb = $('btn-ghost');
    if (gb) gb.addEventListener('click', toggleGhost);

    $('file-input').addEventListener('change', function () {
      var f = this.files && this.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          importJson(String(reader.result));
          flash('Loaded ' + f.name);
        } catch (err) {
          flash('Could not read that file');
        }
      };
      reader.readAsText(f);
      this.value = '';
    });
  }

  function bindCanvas() {
    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onUp);

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);

    svg.addEventListener('contextmenu', function (ev) {
      ev.preventDefault();
    });

    svg.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      if (ev.ctrlKey || ev.metaKey || !ev.shiftKey) {
        var factor = Math.pow(0.999, ev.deltaY);
        setZoom(view.scale * factor, localPoint(ev));
      } else {
        view.x -= ev.deltaX;
        view.y -= ev.deltaY;
        render();
      }
    }, { passive: false });

    svg.addEventListener('dblclick', function (ev) {
      var id = nodeFromEvent(ev);
      if (!id) return;
      var e = byId(id);
      if (!e) return;
      var v = window.prompt('Label', e.label || '');
      if (v === null) return;
      e.label = v;
      pushUndo();
      render();
      renderPanel();
    });

    stage.addEventListener('dragover', onDragOver);
    stage.addEventListener('dragleave', onDragLeave);
    stage.addEventListener('drop', onDrop);

    window.addEventListener('resize', function () {
      render();
    });
  }

  // ------------------------------------------------------------------
  // Demo plan
  // ------------------------------------------------------------------
  function demoPlan() {
    var out = [];
    var id = 1;

    function push(e) {
      e.id = 'e' + (id++);
      out.push(e);
      return e;
    }

    function room(x, y, w, h, label, floor, paint) {
      return push({
        id: '', type: 'room', x: x, y: y, w: w, h: h, rot: 0, label: label,
        props: { roomType: '', floor: floor, paint: paint }
      });
    }

    function furn(key, x, y, w, h, rot) {
      var def = FP.FURN_BY_ID[key];
      return push({
        id: '', type: 'furn', x: x, y: y, w: w, h: h, rot: rot || 0,
        label: def ? def.name : '',
        props: { furn: key, material: def ? def.mat : 'wood' }
      });
    }

    // rooms - laid out so nothing overlaps a wall
    room(0, 0, 216, 168, 'Living Room', 'wood', 'cream');
    room(216, 0, 168, 144, 'Kitchen', 'tile', 'white');
    room(216, 144, 168, 96, 'Dining Room', 'wood', 'cream');
    room(0, 168, 156, 168, 'Primary Bedroom', 'carpet', 'white');
    room(156, 168, 120, 168, 'Bathroom', 'tile-small', 'white');
    room(276, 240, 108, 96, 'Laundry', 'vinyl', 'white');

    // living room
    furn('sofa-3', 24, 20, 84, 36, 180);
    furn('coffee-table', 42, 84, 48, 24, 0);
    furn('tv-stand', 60, 138, 60, 18, 0);

    // primary bedroom
    furn('bed-queen', 48, 196, 60, 80, 0);
    furn('nightstand', 20, 200, 20, 18, 0);
    furn('nightstand', 116, 200, 20, 18, 0);

    // kitchen
    furn('island', 240, 30, 72, 36, 0);
    furn('fridge', 336, 12, 36, 30, 0);
    furn('range', 240, 96, 30, 26, 0);

    // dining
    furn('dining-rect', 264, 164, 72, 40, 0);

    // bathroom
    furn('toilet', 180, 190, 20, 28, 0);
    furn('vanity', 240, 190, 36, 22, 0);
    furn('tub', 180, 280, 60, 32, 0);

    // laundry - kept in the top half so the furniture labels clear the room
    // label, which is centred on the room
    furn('washer', 288, 248, 27, 27, 0);
    furn('dryer', 324, 248, 27, 27, 0);

    doc.elements = out;
    doc.nextId = id;
  }

  // ------------------------------------------------------------------
  // Init
  // ------------------------------------------------------------------
  function init() {
    svg = $('plan');
    stage = $('stage');
    gridLayer = $('grid-layer');
    elLayer = $('el-layer');
    ghostLayer = $('ghost-layer');
    overlay = $('overlay');

    var defs = svg.querySelector('defs');
    defsHtml = defs ? defs.innerHTML : '';

    buildShapePalette();
    buildChips();
    bindToolbar();
    bindCanvas();
    setTool('select');

    /* A document always has at least one floor, so the elements proxy has
       somewhere to point before anything is loaded or drawn. */
    doc.floors = [newFloor('Floor 1')];
    doc.activeFloor = doc.floors[0].id;

    if (!loadLocal()) {
      demoPlan();
    }

    undoStack = [snapshot()];
    render();
    renderPanel();
    renderFloors();
    fitView();
    flash('Grid is 1 inch square. Scroll to zoom in and the squares appear.');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    doc: doc,
    view: view,
    render: render,
    fitView: fitView,
    exportPng: exportPng,
    exportSvg: exportSvg,
    exportJson: exportJson,
    importJson: importJson,
    addShapeAtCenter: addShapeAtCenter
  };
}());
