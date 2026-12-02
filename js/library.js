/* Floor Planner - shape, floor and furniture library.
   Loaded before app.js. Exposes window.FP. */
window.FP = (function () {
  'use strict';

  // ------------------------------------------------------------------
  // SVG string helpers
  // ------------------------------------------------------------------
  function n(v) {
    return Math.round(v * 100) / 100;
  }

  function rect(x, y, w, h, r, fill, stroke, sw) {
    var s = '<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) +
      '" rx="' + n(r || 0) + '" fill="' + (fill || 'none') + '"';
    if (stroke) {
      s += ' stroke="' + stroke + '" stroke-width="' + (sw == null ? 1 : sw) + '" vector-effect="non-scaling-stroke"';
    }
    return s + '/>';
  }

  function circle(cx, cy, r, fill, stroke, sw) {
    var s = '<circle cx="' + n(cx) + '" cy="' + n(cy) + '" r="' + n(r) + '" fill="' + (fill || 'none') + '"';
    if (stroke) {
      s += ' stroke="' + stroke + '" stroke-width="' + (sw == null ? 1 : sw) + '" vector-effect="non-scaling-stroke"';
    }
    return s + '/>';
  }

  function ellipse(cx, cy, rx, ry, fill, stroke, sw) {
    var s = '<ellipse cx="' + n(cx) + '" cy="' + n(cy) + '" rx="' + n(rx) + '" ry="' + n(ry) +
      '" fill="' + (fill || 'none') + '"';
    if (stroke) {
      s += ' stroke="' + stroke + '" stroke-width="' + (sw == null ? 1 : sw) + '" vector-effect="non-scaling-stroke"';
    }
    return s + '/>';
  }

  function line(x1, y1, x2, y2, stroke, sw) {
    return '<line x1="' + n(x1) + '" y1="' + n(y1) + '" x2="' + n(x2) + '" y2="' + n(y2) +
      '" stroke="' + stroke + '" stroke-width="' + (sw == null ? 1 : sw) +
      '" vector-effect="non-scaling-stroke"/>';
  }

  function path(d, fill, stroke, sw) {
    var s = '<path d="' + d + '" fill="' + (fill || 'none') + '"';
    if (stroke) {
      s += ' stroke="' + stroke + '" stroke-width="' + (sw == null ? 1 : sw) + '" vector-effect="non-scaling-stroke"';
    }
    return s + '/>';
  }

  function minOf(w, h) {
    return Math.min(w, h);
  }

  // ------------------------------------------------------------------
  // Materials - drive the colour of furniture
  // ------------------------------------------------------------------
  var MATERIALS = {
    wood: { name: 'Wood', frame: '#b98a5e', seat: '#cda772', accent: '#8d6540', swatch: '#cda772' },
    fabric: { name: 'Fabric', frame: '#94a3b3', seat: '#b9c6d3', accent: '#7a8899', swatch: '#b9c6d3' },
    leather: { name: 'Leather', frame: '#8a6a58', seat: '#a88a76', accent: '#6b5042', swatch: '#a88a76' },
    metal: { name: 'Metal', frame: '#9aa0a6', seat: '#c3c8cd', accent: '#7a8085', swatch: '#c3c8cd' },
    white: { name: 'White', frame: '#e4e4e0', seat: '#f4f4f1', accent: '#c6c6c1', swatch: '#f4f4f1' },
    stone: { name: 'Stone', frame: '#cbc6ba', seat: '#e0dbd0', accent: '#aca597', swatch: '#e0dbd0' },
    dark: { name: 'Dark', frame: '#5d5d5a', seat: '#78786f', accent: '#464643', swatch: '#78786f' }
  };

  // ------------------------------------------------------------------
  // Floor coverings - the pattern ids live in index.html <defs>
  // ------------------------------------------------------------------
  var FLOORS = [
    { id: 'wood', name: 'Hardwood', swatch: '#e0c193' },
    { id: 'laminate', name: 'Laminate', swatch: '#d9c3a4' },
    { id: 'tile', name: 'Tile', swatch: '#eceeeb' },
    { id: 'tile-small', name: 'Mosaic Tile', swatch: '#e6ecef' },
    { id: 'carpet', name: 'Carpet', swatch: '#d5cec0' },
    { id: 'vinyl', name: 'Vinyl', swatch: '#dfe3e0' },
    { id: 'concrete', name: 'Concrete', swatch: '#c9c9c5' },
    { id: 'stone', name: 'Stone', swatch: '#d6d2c8' },
    { id: 'grass', name: 'Grass', swatch: '#c3d6a8' },
    { id: 'none', name: 'None', swatch: '#ffffff' }
  ];

  // ------------------------------------------------------------------
  // Room types - dropping one sets the label plus sensible defaults
  // ------------------------------------------------------------------
  var ROOM_TYPES = [
    { id: 'living', name: 'Living Room', floor: 'wood', paint: 'cream' },
    { id: 'family', name: 'Family Room', floor: 'wood', paint: 'cream' },
    { id: 'bedroom', name: 'Bedroom', floor: 'carpet', paint: 'white' },
    { id: 'primary', name: 'Primary Bedroom', floor: 'carpet', paint: 'white' },
    { id: 'kitchen', name: 'Kitchen', floor: 'tile', paint: 'white' },
    { id: 'dining', name: 'Dining Room', floor: 'wood', paint: 'cream' },
    { id: 'bath', name: 'Bathroom', floor: 'tile-small', paint: 'white' },
    { id: 'halfbath', name: 'Half Bath', floor: 'tile-small', paint: 'white' },
    { id: 'office', name: 'Office', floor: 'wood', paint: 'slate' },
    { id: 'garage', name: 'Garage', floor: 'concrete', paint: 'grey' },
    { id: 'hall', name: 'Hallway', floor: 'wood', paint: 'cream' },
    { id: 'foyer', name: 'Foyer', floor: 'tile', paint: 'cream' },
    { id: 'stairs', name: 'Stairs', floor: 'wood', paint: 'cream' },
    { id: 'laundry', name: 'Laundry', floor: 'vinyl', paint: 'white' },
    { id: 'closet', name: 'Closet', floor: 'carpet', paint: 'white' },
    { id: 'pantry', name: 'Pantry', floor: 'vinyl', paint: 'white' },
    { id: 'mudroom', name: 'Mudroom', floor: 'tile', paint: 'grey' },
    { id: 'basement', name: 'Basement', floor: 'concrete', paint: 'grey' },
    { id: 'utility', name: 'Utility', floor: 'concrete', paint: 'grey' },
    { id: 'storage', name: 'Storage', floor: 'concrete', paint: 'grey' },
    { id: 'sunroom', name: 'Sunroom', floor: 'tile', paint: 'sage' },
    { id: 'porch', name: 'Porch', floor: 'concrete', paint: 'grey' },
    { id: 'deck', name: 'Deck', floor: 'wood', paint: 'grey' },
    { id: 'gym', name: 'Gym', floor: 'vinyl', paint: 'slate' }
  ];

  // ------------------------------------------------------------------
  // Wall paints
  // ------------------------------------------------------------------
  var PAINTS = [
    { id: 'white', name: 'White', color: '#ffffff' },
    { id: 'cream', name: 'Cream', color: '#f3ead9' },
    { id: 'grey', name: 'Warm Gray', color: '#d8d5cf' },
    { id: 'sage', name: 'Sage', color: '#cfd9c8' },
    { id: 'slate', name: 'Slate Blue', color: '#c3cdda' },
    { id: 'clay', name: 'Terracotta', color: '#e2c4b0' },
    { id: 'charcoal', name: 'Charcoal', color: '#8d8d8a' }
  ];

  // ------------------------------------------------------------------
  // Furniture drawing routines. Each receives (w, h, material).
  // ------------------------------------------------------------------
  function bed(w, h, m) {
    var pw = w * 0.40, ph = h * 0.15;
    return rect(0, 0, w, h, 2, m.frame, m.accent, 1) +
      rect(w * 0.04, h * 0.04, w * 0.92, h * 0.92, 2, '#f7f4ee') +
      rect(w * 0.07, h * 0.07, pw, ph, 3, '#ffffff', m.accent, 0.7) +
      rect(w * 0.53, h * 0.07, pw, ph, 3, '#ffffff', m.accent, 0.7) +
      rect(w * 0.04, h * 0.44, w * 0.92, h * 0.52, 2, m.seat, m.accent, 0.7);
  }

  function sofa(w, h, m) {
    return rect(0, 0, w, h, 3, m.frame, m.accent, 1) +
      rect(w * 0.06, h * 0.24, w * 0.88, h * 0.70, 2, m.seat, m.accent, 0.7) +
      rect(w * 0.06, h * 0.04, w * 0.88, h * 0.20, 2, m.seat, m.accent, 0.7) +
      rect(0, 0, w * 0.06, h, 2, m.frame, m.accent, 0.7) +
      rect(w * 0.94, 0, w * 0.06, h, 2, m.frame, m.accent, 0.7) +
      line(w * 0.5, h * 0.26, w * 0.5, h * 0.94, m.accent, 0.6);
  }

  function armchair(w, h, m) {
    return rect(0, 0, w, h, 3, m.frame, m.accent, 1) +
      rect(w * 0.16, h * 0.26, w * 0.68, h * 0.68, 2, m.seat, m.accent, 0.7) +
      rect(w * 0.16, h * 0.05, w * 0.68, h * 0.20, 2, m.seat, m.accent, 0.7) +
      rect(0, 0, w * 0.15, h, 2, m.frame, m.accent, 0.7) +
      rect(w * 0.85, 0, w * 0.15, h, 2, m.frame, m.accent, 0.7);
  }

  function diningChair(w, h, m) {
    return rect(w * 0.12, h * 0.20, w * 0.76, h * 0.74, 2, m.seat, m.accent, 1) +
      rect(w * 0.12, h * 0.03, w * 0.76, h * 0.15, 2, m.frame, m.accent, 1);
  }

  function tableRect(w, h, m) {
    return rect(0, 0, w, h, 2, m.seat, m.accent, 1) +
      rect(w * 0.04, h * 0.06, w * 0.92, h * 0.88, 2, 'none', m.accent, 0.5);
  }

  function tableRound(w, h, m) {
    var r = minOf(w, h) / 2;
    return ellipse(w / 2, h / 2, r, r, m.seat, m.accent, 1) +
      ellipse(w / 2, h / 2, r * 0.84, r * 0.84, 'none', m.accent, 0.5);
  }

  function desk(w, h, m) {
    return rect(0, 0, w, h, 2, m.seat, m.accent, 1) +
      rect(w * 0.66, h * 0.16, w * 0.30, h * 0.68, 1, m.frame, m.accent, 0.8) +
      line(w * 0.66, h * 0.16, w * 0.66, h * 0.84, m.accent, 0.8);
  }

  function nightstand(w, h, m) {
    return rect(0, 0, w, h, 2, m.seat, m.accent, 1) +
      circle(w * 0.5, h * 0.5, minOf(w, h) * 0.10, m.accent);
  }

  function fridge(w, h, m) {
    return rect(0, 0, w, h, 2, '#e8eaea', m.accent, 1) +
      line(0, h * 0.34, w, h * 0.34, m.accent, 0.8) +
      line(w * 0.80, h * 0.06, w * 0.80, h * 0.28, m.accent, 1.4) +
      line(w * 0.80, h * 0.42, w * 0.80, h * 0.66, m.accent, 1.4);
  }

  function range(w, h, m) {
    var r = minOf(w, h) * 0.13;
    return rect(0, 0, w, h, 2, '#dcdcd8', m.accent, 1) +
      circle(w * 0.28, h * 0.30, r, '#4a4a48') +
      circle(w * 0.72, h * 0.30, r, '#4a4a48') +
      circle(w * 0.28, h * 0.72, r, '#4a4a48') +
      circle(w * 0.72, h * 0.72, r, '#4a4a48');
  }

  function dishwasher(w, h, m) {
    return rect(0, 0, w, h, 2, '#e8eaea', m.accent, 1) +
      rect(w * 0.08, h * 0.10, w * 0.84, h * 0.80, 2, 'none', m.accent, 0.6) +
      line(w * 0.14, h * 0.50, w * 0.86, h * 0.50, m.accent, 0.8);
  }

  function sinkKitchen(w, h, m) {
    return rect(0, 0, w, h, 2, m.seat, m.accent, 1) +
      rect(w * 0.08, h * 0.18, w * 0.38, h * 0.66, 2, '#ffffff', m.accent, 0.9) +
      rect(w * 0.54, h * 0.18, w * 0.38, h * 0.66, 2, '#ffffff', m.accent, 0.9) +
      circle(w * 0.50, h * 0.09, minOf(w, h) * 0.05, m.accent);
  }

  function counter(w, h, m) {
    return rect(0, 0, w, h, 1, m.seat, m.accent, 1) +
      line(0, h * 0.74, w, h * 0.74, m.accent, 0.6);
  }

  function island(w, h, m) {
    return rect(0, 0, w, h, 2, m.seat, m.accent, 1) +
      rect(w * 0.05, h * 0.10, w * 0.90, h * 0.80, 2, 'none', m.accent, 0.6);
  }

  function microwave(w, h, m) {
    return rect(0, 0, w, h, 1, '#dcdcd8', m.accent, 1) +
      rect(w * 0.06, h * 0.18, w * 0.68, h * 0.64, 1, '#3a3a3c') +
      circle(w * 0.86, h * 0.5, minOf(w, h) * 0.10, m.accent);
  }

  function toilet(w, h, m) {
    return rect(w * 0.14, 0, w * 0.72, h * 0.26, 2, '#f2f2f0', m.accent, 1) +
      ellipse(w * 0.5, h * 0.62, w * 0.34, h * 0.34, '#fbfbf9', m.accent, 1) +
      ellipse(w * 0.5, h * 0.62, w * 0.22, h * 0.22, 'none', m.accent, 0.6);
  }

  function vanity(w, h, m) {
    return rect(0, 0, w, h, 2, m.seat, m.accent, 1) +
      ellipse(w * 0.5, h * 0.55, w * 0.28, h * 0.28, '#ffffff', m.accent, 1) +
      circle(w * 0.5, h * 0.16, minOf(w, h) * 0.07, m.accent);
  }

  function doubleVanity(w, h, m) {
    return rect(0, 0, w, h, 2, m.seat, m.accent, 1) +
      ellipse(w * 0.27, h * 0.55, w * 0.17, h * 0.28, '#ffffff', m.accent, 1) +
      ellipse(w * 0.73, h * 0.55, w * 0.17, h * 0.28, '#ffffff', m.accent, 1) +
      circle(w * 0.27, h * 0.16, minOf(w, h) * 0.07, m.accent) +
      circle(w * 0.73, h * 0.16, minOf(w, h) * 0.07, m.accent);
  }

  function tub(w, h, m) {
    return rect(0, 0, w, h, 3, '#f2f2f0', m.accent, 1) +
      rect(w * 0.05, h * 0.12, w * 0.90, h * 0.76, 3, '#ffffff', m.accent, 0.8) +
      circle(w * 0.93, h * 0.5, minOf(w, h) * 0.06, m.accent);
  }

  function shower(w, h, m) {
    return rect(0, 0, w, h, 2, '#eef3f5', m.accent, 1) +
      line(0, 0, w, h, m.accent, 0.6) +
      line(w, 0, 0, h, m.accent, 0.6) +
      circle(w * 0.5, h * 0.5, minOf(w, h) * 0.09, '#ffffff', m.accent, 0.8);
  }

  function bookshelf(w, h, m) {
    var s = rect(0, 0, w, h, 1, m.frame, m.accent, 1);
    s += line(0, h / 3, w, h / 3, m.accent, 0.7);
    s += line(0, h * 2 / 3, w, h * 2 / 3, m.accent, 0.7);
    return s;
  }

  function dresser(w, h, m) {
    return rect(0, 0, w, h, 2, m.seat, m.accent, 1) +
      line(0, h / 2, w, h / 2, m.accent, 0.7) +
      line(w / 3, 0, w / 3, h, m.accent, 0.7) +
      line(w * 2 / 3, 0, w * 2 / 3, h, m.accent, 0.7);
  }

  function wardrobe(w, h, m) {
    return rect(0, 0, w, h, 2, m.frame, m.accent, 1) +
      line(w * 0.5, 0, w * 0.5, h, m.accent, 1) +
      line(w * 0.44, h * 0.35, w * 0.44, h * 0.65, m.accent, 1.6) +
      line(w * 0.56, h * 0.35, w * 0.56, h * 0.65, m.accent, 1.6);
  }

  function cabinet(w, h, m) {
    return rect(0, 0, w, h, 2, m.seat, m.accent, 1) +
      line(w * 0.5, 0, w * 0.5, h, m.accent, 0.7);
  }

  function washer(w, h, m) {
    return rect(0, 0, w, h, 2, '#e8eaea', m.accent, 1) +
      circle(w * 0.5, h * 0.56, minOf(w, h) * 0.30, '#ffffff', m.accent, 1) +
      circle(w * 0.5, h * 0.56, minOf(w, h) * 0.17, 'none', m.accent, 0.7);
  }

  function tank(w, h, m) {
    return circle(w * 0.5, h * 0.5, minOf(w, h) * 0.46, '#dcdcd8', m.accent, 1) +
      circle(w * 0.5, h * 0.5, minOf(w, h) * 0.18, 'none', m.accent, 0.8);
  }

  function furnace(w, h, m) {
    return rect(0, 0, w, h, 2, '#cfcfcb', m.accent, 1) +
      rect(w * 0.16, h * 0.16, w * 0.68, h * 0.68, 2, 'none', m.accent, 0.8) +
      circle(w * 0.5, h * 0.5, minOf(w, h) * 0.12, m.accent);
  }

  function tv(w, h, m) {
    return rect(0, h * 0.05, w, h * 0.90, 1, '#3a3a3c', m.accent, 0.8);
  }

  function tvStand(w, h, m) {
    return rect(0, 0, w, h, 2, m.seat, m.accent, 1) +
      line(w * 0.5, 0, w * 0.5, h, m.accent, 0.6);
  }

  function rug(w, h, m) {
    return rect(0, 0, w, h, 4, m.seat, m.accent, 1) +
      rect(w * 0.05, h * 0.08, w * 0.90, h * 0.84, 3, 'none', m.accent, 0.6);
  }

  function plant(w, h, m) {
    var r = minOf(w, h) * 0.44;
    return circle(w * 0.5, h * 0.5, r, '#7fa86a', '#5f8a4d', 1) +
      circle(w * 0.5, h * 0.5, r * 0.38, '#b7d3a4');
  }

  function fireplace(w, h, m) {
    return rect(0, 0, w, h, 2, '#b9b2a6', '#8d867a', 1) +
      rect(w * 0.18, h * 0.28, w * 0.64, h * 0.64, 2, '#4a4340') +
      rect(w * 0.26, h * 0.42, w * 0.48, h * 0.42, 2, '#e0a35a');
  }

  function stairs(w, h, m) {
    var s = rect(0, 0, w, h, 1, '#e6e4de', m.accent, 1);
    var steps = Math.max(3, Math.round(h / 12));
    var i;
    for (i = 1; i < steps; i++) {
      s += line(0, h * i / steps, w, h * i / steps, m.accent, 0.7);
    }
    return s;
  }

  function column(w, h, m) {
    return rect(0, 0, w, h, 1, m.frame, m.accent, 1) +
      rect(w * 0.26, h * 0.26, w * 0.48, h * 0.48, 0, m.accent);
  }

  function grill(w, h, m) {
    return rect(0, 0, w, h, 3, '#4a4a48', '#333331', 1) +
      circle(w * 0.5, h * 0.5, minOf(w, h) * 0.32, 'none', '#8a8a86', 1);
  }

  function patioTable(w, h, m) {
    var r = minOf(w, h) / 2;
    return ellipse(w / 2, h / 2, r, r, m.seat, m.accent, 1) +
      ellipse(w / 2, h / 2, r * 0.55, r * 0.55, 'none', m.accent, 0.7);
  }

  function car(w, h, m) {
    return rect(0, 0, w, h, 12, '#9aa7b5', '#6c7a88', 1) +
      rect(w * 0.20, h * 0.12, w * 0.60, h * 0.28, 8, '#cfe0ec', '#6c7a88', 0.7) +
      rect(w * 0.14, h * 0.54, w * 0.72, h * 0.34, 8, '#cfe0ec', '#6c7a88', 0.7);
  }

  // ------------------------------------------------------------------
  // Openings. OPENING_T is the wall band thickness; the door symbols draw
  // that band along one edge, and `band(w,h)` reports where its centre sits
  // in local coordinates so an opening can be attached onto a wall.
  // ------------------------------------------------------------------
  var OPENING_T = 6;

  function door(w, h) {
    var t = OPENING_T;
    var y0 = h - t;
    return rect(0, y0, w, t, 0, '#ffffff', '#8d867a', 1) +
      path('M 0 ' + n(y0 - w) + ' A ' + n(w) + ' ' + n(w) + ' 0 0 1 ' + n(w) + ' ' + n(y0), 'none', '#8d867a', 1) +
      line(0, y0, 0, y0 - w, '#8d867a', 1.6);
  }

  function doorDouble(w, h) {
    var t = OPENING_T;
    var y0 = h - t;
    var hw = w / 2;
    return rect(0, y0, w, t, 0, '#ffffff', '#8d867a', 1) +
      path('M 0 ' + n(y0 - hw) + ' A ' + n(hw) + ' ' + n(hw) + ' 0 0 1 ' + n(hw) + ' ' + n(y0), 'none', '#8d867a', 1) +
      path('M ' + n(w) + ' ' + n(y0 - hw) + ' A ' + n(hw) + ' ' + n(hw) + ' 0 0 0 ' + n(hw) + ' ' + n(y0), 'none', '#8d867a', 1) +
      line(0, y0, 0, y0 - hw, '#8d867a', 1.6) +
      line(w, y0, w, y0 - hw, '#8d867a', 1.6);
  }

  /* The band spans the whole box for these, so its centre is the box centre. */
  function bandCentred(w, h) {
    return h / 2;
  }

  function bandBottom(w, h) {
    return h - OPENING_T / 2;
  }

  function windowShape(w, h) {
    return rect(0, 0, w, h, 0, '#dbe9f2', '#7d9db5', 1) +
      line(0, h * 0.33, w, h * 0.33, '#7d9db5', 0.8) +
      line(0, h * 0.67, w, h * 0.67, '#7d9db5', 0.8);
  }

  function slider(w, h) {
    var half = w / 2;
    return rect(0, 0, w, h, 0, '#dbe9f2', '#7d9db5', 1) +
      rect(0, h * 0.12, half, h * 0.38, 0, '#ffffff', '#7d9db5', 0.8) +
      rect(half, h * 0.50, half, h * 0.38, 0, '#ffffff', '#7d9db5', 0.8);
  }

  function garageDoor(w, h) {
    var s = rect(0, 0, w, h, 0, '#e2ded6', '#9a948a', 1);
    var i;
    for (i = 1; i < 4; i++) {
      s += line(0, h * i / 4, w, h * i / 4, '#9a948a', 0.7);
    }
    return s;
  }

  // ------------------------------------------------------------------
  // Furniture catalogue
  // ------------------------------------------------------------------
  var FURNITURE = [
    {
      name: 'Beds', items: [
        { id: 'bed-twin', name: 'Twin Bed', w: 39, d: 75, mat: 'wood', draw: bed },
        { id: 'bed-full', name: 'Full Bed', w: 54, d: 75, mat: 'wood', draw: bed },
        { id: 'bed-queen', name: 'Queen Bed', w: 60, d: 80, mat: 'wood', draw: bed },
        { id: 'bed-king', name: 'King Bed', w: 76, d: 80, mat: 'wood', draw: bed },
        { id: 'crib', name: 'Crib', w: 28, d: 52, mat: 'wood', draw: bed }
      ]
    },
    {
      name: 'Seating', items: [
        { id: 'sofa-3', name: 'Sofa 3 Seat', w: 84, d: 36, mat: 'fabric', draw: sofa },
        { id: 'sofa-2', name: 'Loveseat', w: 64, d: 36, mat: 'fabric', draw: sofa },
        { id: 'armchair', name: 'Armchair', w: 34, d: 34, mat: 'fabric', draw: armchair },
        { id: 'recliner', name: 'Recliner', w: 36, d: 38, mat: 'leather', draw: armchair },
        { id: 'ottoman', name: 'Ottoman', w: 24, d: 24, mat: 'fabric', draw: tableRect },
        { id: 'bench', name: 'Bench', w: 48, d: 16, mat: 'wood', draw: tableRect },
        { id: 'dining-chair', name: 'Dining Chair', w: 18, d: 20, mat: 'wood', draw: diningChair }
      ]
    },
    {
      name: 'Tables', items: [
        { id: 'coffee-table', name: 'Coffee Table', w: 48, d: 24, mat: 'wood', draw: tableRect },
        { id: 'dining-rect', name: 'Dining Table', w: 72, d: 40, mat: 'wood', draw: tableRect },
        { id: 'dining-round', name: 'Round Table', w: 54, d: 54, mat: 'wood', draw: tableRound },
        { id: 'desk', name: 'Desk', w: 60, d: 30, mat: 'wood', draw: desk },
        { id: 'nightstand', name: 'Nightstand', w: 20, d: 18, mat: 'wood', draw: nightstand },
        { id: 'console', name: 'Console Table', w: 48, d: 16, mat: 'wood', draw: tableRect }
      ]
    },
    {
      name: 'Kitchen', items: [
        { id: 'fridge', name: 'Refrigerator', w: 36, d: 30, mat: 'white', draw: fridge },
        { id: 'range', name: 'Range', w: 30, d: 26, mat: 'white', draw: range },
        { id: 'dishwasher', name: 'Dishwasher', w: 24, d: 24, mat: 'white', draw: dishwasher },
        { id: 'kitchen-sink', name: 'Kitchen Sink', w: 33, d: 22, mat: 'stone', draw: sinkKitchen },
        { id: 'island', name: 'Island', w: 72, d: 36, mat: 'stone', draw: island },
        { id: 'counter', name: 'Counter Run', w: 96, d: 24, mat: 'stone', draw: counter },
        { id: 'microwave', name: 'Microwave', w: 24, d: 14, mat: 'white', draw: microwave }
      ]
    },
    {
      name: 'Bath', items: [
        { id: 'toilet', name: 'Toilet', w: 20, d: 28, mat: 'white', draw: toilet },
        { id: 'vanity', name: 'Vanity', w: 36, d: 22, mat: 'stone', draw: vanity },
        { id: 'double-vanity', name: 'Double Vanity', w: 60, d: 22, mat: 'stone', draw: doubleVanity },
        { id: 'tub', name: 'Bathtub', w: 60, d: 32, mat: 'white', draw: tub },
        { id: 'shower', name: 'Shower', w: 36, d: 36, mat: 'white', draw: shower }
      ]
    },
    {
      name: 'Storage', items: [
        { id: 'bookshelf', name: 'Bookshelf', w: 36, d: 12, mat: 'wood', draw: bookshelf },
        { id: 'dresser', name: 'Dresser', w: 60, d: 20, mat: 'wood', draw: dresser },
        { id: 'wardrobe', name: 'Wardrobe', w: 48, d: 24, mat: 'wood', draw: wardrobe },
        { id: 'cabinet', name: 'Cabinet', w: 30, d: 24, mat: 'wood', draw: cabinet }
      ]
    },
    {
      name: 'Appliances', items: [
        { id: 'washer', name: 'Washer', w: 27, d: 27, mat: 'white', draw: washer },
        { id: 'dryer', name: 'Dryer', w: 27, d: 27, mat: 'white', draw: washer },
        { id: 'water-heater', name: 'Water Heater', w: 24, d: 24, mat: 'metal', draw: tank },
        { id: 'furnace', name: 'Furnace', w: 30, d: 30, mat: 'metal', draw: furnace }
      ]
    },
    {
      name: 'Decor', items: [
        { id: 'tv', name: 'Television', w: 48, d: 10, mat: 'dark', draw: tv },
        { id: 'tv-stand', name: 'TV Stand', w: 60, d: 18, mat: 'wood', draw: tvStand },
        { id: 'rug', name: 'Rug', w: 96, d: 60, mat: 'fabric', draw: rug },
        { id: 'plant', name: 'Plant', w: 18, d: 18, mat: 'white', draw: plant },
        { id: 'fireplace', name: 'Fireplace', w: 48, d: 16, mat: 'stone', draw: fireplace }
      ]
    },
    {
      name: 'Outdoor', items: [
        { id: 'grill', name: 'Grill', w: 30, d: 24, mat: 'dark', draw: grill },
        { id: 'patio-table', name: 'Patio Table', w: 60, d: 60, mat: 'metal', draw: patioTable },
        { id: 'car', name: 'Car', w: 180, d: 72, mat: 'metal', draw: car }
      ]
    },
    {
      name: 'Columns & Stairs', items: [
        { id: 'column', name: 'Column', w: 12, d: 12, mat: 'stone', draw: column },
        { id: 'stairs', name: 'Stairs', w: 36, d: 120, mat: 'wood', draw: stairs }
      ]
    }
  ];

  var FURN_BY_ID = {};
  (function () {
    var i, j, cat, item;
    for (i = 0; i < FURNITURE.length; i++) {
      cat = FURNITURE[i];
      for (j = 0; j < cat.items.length; j++) {
        item = cat.items[j];
        FURN_BY_ID[item.id] = item;
      }
    }
  }());

  // ------------------------------------------------------------------
  // Openings catalogue
  // ------------------------------------------------------------------
  var OPENINGS = [
    { id: 'door', name: 'Door', w: 36, d: 36, draw: door, band: bandBottom },
    { id: 'door-30', name: 'Door 30in', w: 30, d: 30, draw: door, band: bandBottom },
    { id: 'door-double', name: 'Double Door', w: 60, d: 60, draw: doorDouble, band: bandBottom },
    { id: 'window', name: 'Window 36in', w: 36, d: 6, draw: windowShape, band: bandCentred },
    { id: 'window-60', name: 'Window 60in', w: 60, d: 6, draw: windowShape, band: bandCentred },
    { id: 'slider', name: 'Sliding Door', w: 72, d: 8, draw: slider, band: bandCentred },
    { id: 'garage-door', name: 'Garage Door', w: 108, d: 8, draw: garageDoor, band: bandCentred }
  ];

  var OPEN_BY_ID = {};
  (function () {
    var i;
    for (i = 0; i < OPENINGS.length; i++) {
      OPEN_BY_ID[OPENINGS[i].id] = OPENINGS[i];
    }
  }());

  // ------------------------------------------------------------------
  // Left-hand shape palettes. Everything is a shape you drag in.
  // ------------------------------------------------------------------
  var ROOM_SIZES = {
    living: [192, 168], family: [180, 156], bedroom: [144, 132], primary: [180, 168],
    kitchen: [168, 144], dining: [156, 144], bath: [96, 84], halfbath: [60, 60],
    office: [132, 120], garage: [240, 240], hall: [144, 42], foyer: [96, 96],
    stairs: [42, 144], laundry: [84, 78], closet: [60, 30],
    pantry: [48, 36], mudroom: [96, 72],
    basement: [300, 240], utility: [96, 84], storage: [96, 72], sunroom: [156, 132],
    porch: [144, 72], deck: [192, 144], gym: [180, 156]
  };

  var SHAPES = [];

  (function () {
    var i, j, items, it, sz;

    items = [{ id: 'room-blank', type: 'room', name: 'Blank Room', w: 144, d: 132 }];
    for (i = 0; i < ROOM_TYPES.length; i++) {
      it = ROOM_TYPES[i];
      sz = ROOM_SIZES[it.id] || [144, 132];
      items.push({
        id: 'room-' + it.id,
        type: 'room',
        name: it.name,
        w: sz[0],
        d: sz[1],
        room: it.id
      });
    }
    SHAPES.push({ name: 'Rooms', items: items });

    items = [];
    for (i = 0; i < OPENINGS.length; i++) {
      items.push({
        id: OPENINGS[i].id,
        type: 'open',
        name: OPENINGS[i].name,
        w: OPENINGS[i].w,
        d: OPENINGS[i].d,
        open: OPENINGS[i].id
      });
    }
    SHAPES.push({ name: 'Doors & Windows', items: items });

    for (i = 0; i < FURNITURE.length; i++) {
      items = [];
      for (j = 0; j < FURNITURE[i].items.length; j++) {
        it = FURNITURE[i].items[j];
        items.push({
          id: it.id,
          type: 'furn',
          name: it.name,
          w: it.w,
          d: it.d,
          furn: it.id
        });
      }
      SHAPES.push({ name: FURNITURE[i].name, items: items, collapsed: true });
    }
  }());

  // ------------------------------------------------------------------
  // Public API
  // ------------------------------------------------------------------
  return {
    MATERIALS: MATERIALS,
    FLOORS: FLOORS,
    ROOM_TYPES: ROOM_TYPES,
    PAINTS: PAINTS,
    FURNITURE: FURNITURE,
    FURN_BY_ID: FURN_BY_ID,
    OPENINGS: OPENINGS,
    OPEN_BY_ID: OPEN_BY_ID,
    SHAPES: SHAPES,
    helpers: {
      rect: rect,
      circle: circle,
      ellipse: ellipse,
      line: line,
      path: path
    }
  };
}());
