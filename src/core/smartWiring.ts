// PSpice / OrCAD Capture style smart orthogonal wiring, segment stretching,
// vertex/endpoint dragging, pin-to-pin pull-apart, and live rubber-banding.
// Pure functional engine: shared identically by Canvas live preview and store commits.

import { Label, Marker, Part, Pt, SchematicDoc, Wire, newId } from './model';
import { getDef, pinPositions, xf } from './library';
import { onWire } from './connectivity';
import { insertPins, mergeCollinear, ptKey, splitAt, splitAtConnections } from './wires';
import { clampDeltaToDrawing, selectionBounds } from './pageBounds';

export interface SelIds {
  parts: string[];
  wires: string[];
  labels: string[];
  junctions: string[];
  markers: string[];
}

const eq = (a: Pt, b: Pt) => a.x === b.x && a.y === b.y;
const isHoriz = (w: Wire) => w.a.y === w.b.y;

/** Electrical connection points that must split wires (pins and explicit junctions — not passive labels/markers). */
export function wireSplitPoints(d: SchematicDoc): Set<string> {
  return new Set<string>([
    ...d.parts.flatMap(p => pinPositions(p).map(ptKey)),
    ...d.junctions.map(ptKey),
  ]);
}

/**
 * Canonical wire clean-up:
 *  - Drops zero-length and non-orthogonal segments.
 *  - Inserts any `insertedParts` in series / splits at their pins.
 *  - Splits every wire at every interior pin, explicit junction, and perpendicular T-junction endpoint
 *    so selecting any wire ALWAYS selects strictly up to the next connection.
 *  - Merges plain bend-free collinear segments and heals partial overlaps/foldbacks.
 */
export function healDocWires(
  d: SchematicDoc,
  wires: Wire[],
  insertedParts: Part[] = [],
  preferredIds?: Set<string>,
): Wire[] {
  let ws = wires.filter(w => !eq(w.a, w.b) && (w.a.x === w.b.x || w.a.y === w.b.y));
  for (const p of insertedParts) ws = insertPins(ws, pinPositions(p));
  const keep = wireSplitPoints(d);
  ws = splitAtConnections(ws, keep);
  return mergeCollinear(ws, keep, preferredIds);
}

/** Orthogonal 1- or 2-segment L-route from a to b. */
export function routeOrthogonal(a: Pt, b: Pt, hFirst: boolean): { a: Pt; b: Pt }[] {
  if (eq(a, b)) return [];
  if (a.x === b.x || a.y === b.y) return [{ a: { ...a }, b: { ...b } }];
  const c = hFirst ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
  return [{ a: { ...a }, b: c }, { a: c, b: { ...b } }];
}

/**
 * Preferred outward exit axis ('H' or 'V') for a wire starting/ending on a part pin,
 * derived from the pin's direction away from the part body center.
 */
export function pinExitAxis(doc: SchematicDoc, pt: Pt): 'H' | 'V' | null {
  for (const p of doc.parts) {
    const def = getDef(p.type);
    if (def.isParam || def.isCoupling) continue;
    const pins = pinPositions(p);
    const hit = pins.find(q => q.x === pt.x && q.y === pt.y);
    if (!hit) continue;
    if (def.isGround) {
      const tip = xf(p, 0, 10);
      return Math.abs(hit.x - tip.x) >= Math.abs(hit.y - tip.y) ? 'H' : 'V';
    }
    if (def.isBubble) {
      const tip = xf(p, 10, 0);
      return Math.abs(hit.x - tip.x) >= Math.abs(hit.y - tip.y) ? 'H' : 'V';
    }
    if (pins.length === 2) {
      const other = pins[0] === hit ? pins[1] : pins[0];
      return Math.abs(hit.x - other.x) >= Math.abs(hit.y - other.y) ? 'H' : 'V';
    }
    const cx = pins.reduce((s, q) => s + q.x, 0) / pins.length;
    const cy = pins.reduce((s, q) => s + q.y, 0) / pins.length;
    return Math.abs(hit.x - cx) >= Math.abs(hit.y - cy) ? 'H' : 'V';
  }
  return null;
}

/**
 * Smart wire insertion: adds new orthogonal wire segments, breaks cleanly across any unshorted
 * 2-pin part whose both pins lie on a newly drawn segment (PSpice/OrCAD series auto-break),
 * splits at any touched single pin or T-junction, and heals collinear overlaps.
 */
export function addSmartWires(doc: SchematicDoc, newSegs: { a: Pt; b: Pt }[]): SchematicDoc {
  const nw = newSegs.filter(w => !eq(w.a, w.b)).map(w => ({ id: newId('w'), a: { ...w.a }, b: { ...w.b } }));
  if (!nw.length) return doc;
  const straddled: Part[] = [];
  for (const p of doc.parts) {
    const def = getDef(p.type);
    if (def.isGround || def.isBubble || def.isParam || def.isCoupling) continue;
    const pins = pinPositions(p);
    if (pins.length === 2 && !eq(pins[0], pins[1])) {
      const alreadyShorted = doc.wires.some(w => onWire(w, pins[0]) && onWire(w, pins[1]));
      if (!alreadyShorted && nw.some(w => onWire(w, pins[0]) && onWire(w, pins[1]))) {
        straddled.push(p);
      }
    }
  }
  let combined = [...doc.wires, ...nw];
  for (const p of straddled) combined = insertPins(combined, pinPositions(p));
  for (const p of doc.parts) {
    const def = getDef(p.type);
    if (def.isParam || def.isCoupling) continue;
    for (const pp of pinPositions(p)) {
      if (nw.some(w => onWire(w, pp) && !eq(w.a, pp) && !eq(w.b, pp))) {
        combined = splitAt(combined, pp);
      }
    }
  }
  return { ...doc, wires: healDocWires(doc, combined) };
}

/** Check if a point is a stationary anchor (unselected pin, junction, alias, or marker). */
function buildStationaryAnchors(doc: SchematicDoc, sel: SelIds): Set<string> {
  const s = new Set<string>();
  for (const p of doc.parts) if (!sel.parts.includes(p.id)) pinPositions(p).forEach(q => s.add(ptKey(q)));
  for (const j of doc.junctions) if (!sel.junctions.includes(j.id)) s.add(ptKey(j));
  for (const l of doc.labels) if (!sel.labels.includes(l.id) && l.kind === 'alias') s.add(ptKey(l));
  for (const m of doc.markers) if (!sel.markers.includes(m.id)) {
    s.add(ptKey(m));
    if (m.x2 !== undefined) s.add(ptKey({ x: m.x2, y: m.y2! }));
  }
  return s;
}

/** Check whether an orthogonal segment a->b passes through any point in `pts` (excluding `allowKeys`). */
function segmentHitsAnyPin(a: Pt, b: Pt, pts: Pt[], allowKeys: Set<string>): boolean {
  if (eq(a, b)) return false;
  const w: Wire = { id: '', a, b };
  for (const p of pts) {
    if (allowKeys.has(ptKey(p))) continue;
    if (onWire(w, p)) return true;
  }
  return false;
}

/**
 * Single wire segment orthogonal slide (PSpice / OrCAD Capture style):
 * Dragging a single horizontal wire vertically slides it parallel to itself while stretching/shortening
 * every attached vertical leg (endpoints AND interior T-junctions) and inserting vertical stubs at any
 * fixed pin or collinear anchor. Symmetric for dragging a single vertical wire horizontally.
 */
function slideSingleWire(doc: SchematicDoc, wId: string, rawDx: number, rawDy: number): SchematicDoc {
  const w = doc.wires.find(x => x.id === wId);
  if (!w) return doc;
  const h = isHoriz(w);
  const others = doc.wires.filter(x => x.id !== wId);
  const pins = doc.parts.flatMap(p => pinPositions(p));
  const pinSet = new Set(pins.map(ptKey));

  const hasPerpAttached = others.some(o => isHoriz(o) !== h && (onWire(w, o.a) || onWire(w, o.b)));
  const hasPinAttached = pins.some(p => onWire(w, p));

  // When dragging an attached wire perpendicular to itself, lock parallel jitter so legs stay crisp
  let dx = rawDx, dy = rawDy;
  if (h && dy !== 0 && (hasPerpAttached || hasPinAttached)) dx = 0;
  else if (!h && dx !== 0 && (hasPerpAttached || hasPinAttached)) dy = 0;
  if (!dx && !dy) return doc;

  const curBox = { x0: Math.min(w.a.x, w.b.x), y0: Math.min(w.a.y, w.b.y), x1: Math.max(w.a.x, w.b.x), y1: Math.max(w.a.y, w.b.y) };
  const clamped = clampDeltaToDrawing(curBox, dx, dy, doc.pageSize ?? 'A');
  dx = clamped.x; dy = clamped.y;
  if (!dx && !dy) return doc;

  const mv = (q: Pt): Pt => ({ x: q.x + dx, y: q.y + dy });
  const movedW: Wire = { id: w.id, a: mv(w.a), b: mv(w.b) };
  const extra: Wire[] = [];
  const nextOthers: Wire[] = [];

  for (const o of others) {
    const aOn = onWire(w, o.a);
    const bOn = onWire(w, o.b);
    if (!aOn && !bOn) { nextOthers.push(o); continue; }
    if (aOn && bOn) { nextOthers.push({ ...o, a: mv(o.a), b: mv(o.b) }); continue; }
    const touch = aOn ? o.a : o.b;
    const fixed = aOn ? o.b : o.a;
    const moved = mv(touch);
    if (fixed.x === moved.x || fixed.y === moved.y) {
      // Clean orthogonal stretch/shorten of perpendicular leg
      nextOthers.push({ ...o, a: fixed, b: moved });
    } else {
      // Collinear continuation or orthogonal bend: keep `o` intact and insert a perpendicular stub
      nextOthers.push(o);
      if (touch.x === moved.x || touch.y === moved.y) {
        extra.push({ id: newId('w'), a: { ...touch }, b: moved });
      } else {
        for (const s of routeOrthogonal(touch, moved, !isHoriz(o))) extra.push({ id: newId('w'), ...s });
      }
    }
  }

  // Keep every stationary pin that was sitting on `w` electrically connected via an orthogonal stub
  const seenPin = new Set<string>();
  for (const pp of pins) {
    if (!onWire(w, pp)) continue;
    const k = ptKey(pp);
    if (seenPin.has(k)) continue;
    seenPin.add(k);
    const target = mv(pp);
    for (const s of routeOrthogonal(pp, target, !h)) extra.push({ id: newId('w'), ...s });
  }

  // Move labels/markers/junctions sitting on `w` (unless anchored to a stationary pin or collinear continuation)
  const anchoredOnOtherCollinear = (q: Pt) =>
    pinSet.has(ptKey(q)) || others.some(o => isHoriz(o) === h && onWire(o, q));
  const labels = doc.labels.map(l => (l.kind === 'alias' && onWire(w, l) && !pinSet.has(ptKey(l)) ? { ...l, ...mv(l) } : l));
  const junctions = doc.junctions.map(j => (onWire(w, j) && !anchoredOnOtherCollinear(j) ? { ...j, ...mv(j) } : j));
  const markers = doc.markers.map(m => {
    if (m.partId) return m;
    const m1 = onWire(w, m) && !pinSet.has(ptKey(m));
    const m2 = m.x2 !== undefined && onWire(w, { x: m.x2, y: m.y2! }) && !pinSet.has(ptKey({ x: m.x2, y: m.y2! }));
    if (!m1 && !m2) return m;
    return { ...m, ...(m1 ? mv(m) : {}), ...(m2 ? { x2: m.x2! + dx, y2: m.y2! + dy } : {}) };
  });

  const nd: SchematicDoc = { ...doc, labels, junctions, markers };
  return { ...nd, wires: healDocWires(nd, [movedW, ...nextOthers, ...extra], [], new Set([w.id])) };
}

/**
 * Smart PSpice / OrCAD Capture orthogonal rubber-banding for moving a selection of parts, wires,
 * labels, junctions, and markers by (rawDx, rawDy):
 *  - Single wire drag -> clean orthogonal segment slide (stretches endpoints & T-junctions).
 *  - Part / multi-selection drag ->
 *      1. Clamps cleanly inside the legal drawing border.
 *      2. Preserves T-junctions when a moved pin sat mid-wire (splits & stretches orthogonal stub).
 *      3. Pin-to-pin pull-apart: auto-inserts orthogonal wire when separating touching pins.
 *      4. Slides free adjacent 2-way L-corners cleanly instead of creating stair-step dog-legs
 *         (guarded so a slid leg never crosses another pin or flips backwards through a part body).
 *      5. Anchored endpoints insert orthogonal L-bends.
 *      6. Heals overlaps, zero-length stubs, and splits at every connection.
 */
export function applySmartMove(doc: SchematicDoc, sel: SelIds, rawDx: number, rawDy: number): SchematicDoc {
  if (!rawDx && !rawDy) return doc;

  if (
    sel.wires.length === 1 &&
    sel.parts.length === 0 &&
    sel.labels.length === 0 &&
    sel.junctions.length === 0 &&
    sel.markers.length === 0
  ) {
    return slideSingleWire(doc, sel.wires[0], rawDx, rawDy);
  }

  const box = selectionBounds(doc, sel);
  const clamped = box ? clampDeltaToDrawing(box, rawDx, rawDy, doc.pageSize ?? 'A') : { x: rawDx, y: rawDy };
  const dx = clamped.x, dy = clamped.y;
  if (!dx && !dy) return doc;

  const mv = (q: Pt): Pt => ({ x: q.x + dx, y: q.y + dy });
  const movedPartSet = new Set(sel.parts);
  const movedWireSet = new Set(sel.wires);

  const follow = new Map<string, Pt>();
  const movedPins: { oldPt: Pt; newPt: Pt; part: Part }[] = [];
  for (const p of doc.parts) {
    if (!movedPartSet.has(p.id)) continue;
    for (const pp of pinPositions(p)) {
      const oldPt = { x: pp.x, y: pp.y };
      const newPt = mv(oldPt);
      follow.set(ptKey(oldPt), newPt);
      movedPins.push({ oldPt, newPt, part: p });
    }
  }
  for (const w of doc.wires) {
    if (!movedWireSet.has(w.id)) continue;
    follow.set(ptKey(w.a), mv(w.a));
    follow.set(ptKey(w.b), mv(w.b));
  }

  const stationaryPinList: Pt[] = [];
  const stationaryPins = new Set<string>();
  for (const p of doc.parts) {
    if (movedPartSet.has(p.id)) continue;
    for (const pp of pinPositions(p)) {
      stationaryPinList.push({ x: pp.x, y: pp.y });
      stationaryPins.add(ptKey(pp));
    }
  }
  const allNewPins: Pt[] = [...stationaryPinList, ...movedPins.map(mp => mp.newPt)];

  const stationaryAnchors = buildStationaryAnchors(doc, sel);

  const unselWires = doc.wires.filter(w => !movedWireSet.has(w.id));
  const unselByEnd = new Map<string, Wire[]>();
  for (const w of unselWires) {
    for (const e of [w.a, w.b]) {
      const k = ptKey(e);
      (unselByEnd.get(k) ?? unselByEnd.set(k, []).get(k)!).push(w);
    }
  }

  // Detect free 2-way L-corners that can safely slide when an attached wire moves
  const cornerSlide = new Map<string, Pt>();
  const isCornerFree = (pt: Pt, attachedW: Wire): Wire | null => {
    const k = ptKey(pt);
    if (stationaryAnchors.has(k) || follow.has(k)) return null;
    const list = unselByEnd.get(k);
    if (!list || list.length !== 2) return null;
    if (unselWires.some(o => o !== list[0] && o !== list[1] && onWire(o, pt))) return null;
    const other = list[0] === attachedW ? list[1] : list[0];
    if (isHoriz(other) === isHoriz(attachedW)) return null;
    const far = eq(other.a, pt) ? other.b : other.a;
    if (follow.has(ptKey(far))) return null;
    return other;
  };

  for (const w of unselWires) {
    const na = follow.get(ptKey(w.a)), nb = follow.get(ptKey(w.b));
    if ((na && nb) || (!na && !nb)) continue;
    const fixed = na ? w.b : w.a;
    const moved = (na ?? nb)!;
    if (fixed.x === moved.x || fixed.y === moved.y) continue;
    const adj = isCornerFree(fixed, w);
    if (!adj) continue;
    const fk = ptKey(fixed);
    if (cornerSlide.has(fk)) continue;

    const slid: Pt = isHoriz(w) ? { x: fixed.x, y: moved.y } : { x: moved.x, y: fixed.y };
    const far = eq(adj.a, fixed) ? adj.b : adj.a;

    // Guard 1: never flip `adj` backwards past a pin aligned along `adj`'s axis (avoids cutting across a part body!)
    if (stationaryPins.has(ptKey(far))) {
      const adjIsH = isHoriz(adj);
      const axis = pinExitAxis(doc, far);
      if (axis === (adjIsH ? 'H' : 'V')) {
        const prevDir = adjIsH ? fixed.x - far.x : fixed.y - far.y;
        const nextDir = adjIsH ? slid.x - far.x : slid.y - far.y;
        if (prevDir * nextDir < 0) continue;
      }
    }
    // Guard 2: never slide if the resulting leg `far -> slid` or `moved -> slid` would pass through any unrelated pin
    const allowAdj = new Set([ptKey(far)]);
    const allowMoved = new Set([ptKey(moved)]);
    if (segmentHitsAnyPin(far, slid, allNewPins, allowAdj)) continue;
    if (segmentHitsAnyPin(moved, slid, allNewPins, allowMoved)) continue;

    cornerSlide.set(fk, slid);
  }

  const extra: Wire[] = [];
  const nextWires: Wire[] = [];

  for (const w of doc.wires) {
    if (movedWireSet.has(w.id)) {
      nextWires.push({ ...w, a: mv(w.a), b: mv(w.b) });
      continue;
    }
    const na = follow.get(ptKey(w.a)), nb = follow.get(ptKey(w.b));
    const sa = cornerSlide.get(ptKey(w.a)), sb = cornerSlide.get(ptKey(w.b));

    if (na && nb) {
      nextWires.push({ ...w, a: na, b: nb });
      continue;
    }
    if (!na && !nb) {
      const pa = sa ?? w.a;
      const pb = sb ?? w.b;
      if (pa.x === pb.x || pa.y === pb.y) {
        nextWires.push({ ...w, a: pa, b: pb });
      } else {
        for (const seg of routeOrthogonal(pa, pb, isHoriz(w))) nextWires.push({ id: newId('w'), ...seg });
      }
      continue;
    }

    const fixedOrig = na ? w.b : w.a;
    const fixed = (na ? sb : sa) ?? fixedOrig;
    const moved = (na ?? nb)!;

    if (fixed.x === moved.x || fixed.y === moved.y) {
      nextWires.push({ ...w, a: fixed, b: moved });
    } else {
      const corner = isHoriz(w) ? { x: moved.x, y: fixed.y } : { x: fixed.x, y: moved.y };
      nextWires.push({ ...w, a: fixed, b: corner });
      extra.push({ id: newId('w'), a: corner, b: moved });
    }
  }

  // Handle moved pins that sat on:
  //  (a) a stationary wire's interior (T-junction pin) -> keep host wire intact & insert orthogonal stub
  //  (b) a stationary pin (pin-to-pin pull-apart) -> auto-insert orthogonal wire
  const connectedMovedKeys = new Set<string>();
  for (const w of doc.wires) {
    if (movedWireSet.has(w.id)) continue;
    if (follow.has(ptKey(w.a))) connectedMovedKeys.add(ptKey(w.a));
    if (follow.has(ptKey(w.b))) connectedMovedKeys.add(ptKey(w.b));
  }

  const movedParts = doc.parts.map(p => (movedPartSet.has(p.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p));
  const movedDocForAxis: SchematicDoc = { ...doc, parts: movedParts };

  const handledPinStubs = new Set<string>();
  for (const mp of movedPins) {
    const k = ptKey(mp.oldPt);
    if (handledPinStubs.has(k)) continue;
    const onUnselInterior = unselWires.some(w => onWire(w, mp.oldPt) && !eq(w.a, mp.oldPt) && !eq(w.b, mp.oldPt));
    const onStatPin = stationaryPins.has(k);
    if (onUnselInterior || (onStatPin && !connectedMovedKeys.has(k))) {
      handledPinStubs.add(k);
      const axis = pinExitAxis(movedDocForAxis, mp.newPt);
      const hFirst = axis === 'H' ? false : axis === 'V' ? true : Math.abs(dx) >= Math.abs(dy);
      for (const seg of routeOrthogonal(mp.oldPt, mp.newPt, hFirst)) {
        extra.push({ id: newId('w'), ...seg });
      }
    }
  }

  const onMovedWire = (q: Pt) => doc.wires.some(w => movedWireSet.has(w.id) && onWire(w, q));
  const movedLabel = (l: Label) => sel.labels.includes(l.id) || (l.kind === 'alias' && (follow.has(ptKey(l)) || onMovedWire(l)));
  const movedMarker = (m: Marker) =>
    sel.markers.includes(m.id) ||
    (m.partId && movedPartSet.has(m.partId)) ||
    (!m.partId && (follow.has(ptKey(m)) || onMovedWire(m)));

  const nd: SchematicDoc = {
    ...doc,
    parts: movedParts,
    labels: doc.labels.map(l => (movedLabel(l) ? { ...l, ...mv(l) } : l)),
    junctions: doc.junctions.map(j => (sel.junctions.includes(j.id) || follow.has(ptKey(j)) ? { ...j, ...mv(j) } : j)),
    markers: doc.markers.map(m =>
      movedMarker(m) ? { ...m, ...mv(m), ...(m.x2 !== undefined ? { x2: m.x2 + dx, y2: m.y2! + dy } : {}) } : m,
    ),
  };

  return {
    ...nd,
    wires: healDocWires(nd, [...nextWires, ...extra], movedParts.filter(p => movedPartSet.has(p.id)), movedWireSet),
  };
}

/**
 * Interactive wire vertex / endpoint handle drag:
 *  - Free endpoint: stretches/shortens straight if aligned, or routes cleanly with an L-bend.
 *  - Free 2-way L-corner: moves the corner cleanly to `target`, sliding both orthogonal legs and
 *    auto-collapsing zero-length legs on heal.
 *  - Pin or T-junction vertex with `selectedWireIds`: cleanly detaches/re-routes ONLY the selected
 *    wire's endpoint to `target` without pulling unrelated wires off the pin or junction.
 */
export function applyStretchVertex(
  doc: SchematicDoc,
  origin: Pt,
  target: Pt,
  selectedWireIds?: string[],
): SchematicDoc {
  if (eq(origin, target)) return doc;
  const k = ptKey(origin);
  const incident = doc.wires.filter(w => eq(w.a, origin) || eq(w.b, origin));
  if (!incident.length) return doc;

  const others = doc.wires.filter(w => !eq(w.a, origin) && !eq(w.b, origin));
  const pinAtOrigin = doc.parts.some(p => pinPositions(p).some(q => eq(q, origin)));
  const pref = selectedWireIds?.length ? new Set(selectedWireIds) : undefined;

  // Case 1: Free endpoint (single wire terminating at `origin`, not anchored on a pin)
  if (incident.length === 1 && !pinAtOrigin) {
    const w = incident[0];
    const fixed = eq(w.a, origin) ? w.b : w.a;
    const h = isHoriz(w);
    const nextSegs = routeOrthogonal(fixed, target, h).map((s, idx) => ({ id: idx === 0 ? w.id : newId('w'), ...s }));
    const labels = doc.labels.map(l => (l.kind === 'alias' && eq(l, origin) ? { ...l, ...target } : l));
    const markers = doc.markers.map(m => (!m.partId && eq(m, origin) ? { ...m, ...target } : m));
    const nd: SchematicDoc = { ...doc, labels, markers };
    return { ...nd, wires: healDocWires(nd, [...others, ...nextSegs], [], new Set([w.id])) };
  }

  // Case 2: Free L-corner vertex (1 horizontal + 1 vertical wire meeting at `origin`, not on a pin)
  if (incident.length === 2 && !pinAtOrigin && isHoriz(incident[0]) !== isHoriz(incident[1])) {
    const wH = isHoriz(incident[0]) ? incident[0] : incident[1];
    const wV = isHoriz(incident[0]) ? incident[1] : incident[0];
    const fH = eq(wH.a, origin) ? wH.b : wH.a;
    const fV = eq(wV.a, origin) ? wV.b : wV.a;

    const newFH: Pt = { x: fH.x, y: target.y };
    const newFV: Pt = { x: target.x, y: fV.y };
    const nextWires: Wire[] = [];
    const extra: Wire[] = [];

    if (!eq(newFH, target)) nextWires.push({ id: wH.id, a: newFH, b: { ...target } });
    if (!eq(newFV, target)) nextWires.push({ id: wV.id, a: newFV, b: { ...target } });

    const pins = doc.parts.flatMap(p => pinPositions(p));
    const fHIsPin = pins.some(p => eq(p, fH));
    const fVIsPin = pins.some(p => eq(p, fV));
    let fHConnectedByPerp = false, fVConnectedByPerp = false;

    for (const o of others) {
      let a = o.a, b = o.b;
      if (!fHIsPin && eq(a, fH) && !isHoriz(o)) { a = newFH; fHConnectedByPerp = true; }
      else if (!fHIsPin && eq(b, fH) && !isHoriz(o)) { b = newFH; fHConnectedByPerp = true; }
      else if (!fVIsPin && eq(a, fV) && isHoriz(o)) { a = newFV; fVConnectedByPerp = true; }
      else if (!fVIsPin && eq(b, fV) && isHoriz(o)) { b = newFV; fVConnectedByPerp = true; }
      nextWires.push({ ...o, a, b });
    }
    if (!eq(fH, newFH) && (fHIsPin || !fHConnectedByPerp || others.some(o => isHoriz(o) && onWire(o, fH)))) {
      extra.push({ id: newId('w'), a: { ...fH }, b: newFH });
    }
    if (!eq(fV, newFV) && (fVIsPin || !fVConnectedByPerp || others.some(o => !isHoriz(o) && onWire(o, fV)))) {
      extra.push({ id: newId('w'), a: { ...fV }, b: newFV });
    }

    const labels = doc.labels.map(l => (l.kind === 'alias' && eq(l, origin) ? { ...l, ...target } : l));
    const junctions = doc.junctions.map(j => (eq(j, origin) ? { ...j, ...target } : j));
    const markers = doc.markers.map(m => (!m.partId && eq(m, origin) ? { ...m, ...target } : m));
    const nd: SchematicDoc = { ...doc, labels, junctions, markers };
    return { ...nd, wires: healDocWires(nd, [...nextWires, ...extra], [], pref) };
  }

  // Case 3a: Pin or T-junction vertex where specific wire(s) are selected -> detach & re-route ONLY those wire(s)!
  const selIncident = pref ? incident.filter(w => pref.has(w.id)) : [];
  if (selIncident.length > 0 && (pinAtOrigin || selIncident.length < incident.length)) {
    const keepIncident = incident.filter(w => !pref!.has(w.id));
    const nextWires: Wire[] = [...others, ...keepIncident];
    for (const w of selIncident) {
      const fixed = eq(w.a, origin) ? w.b : w.a;
      for (const [idx, s] of routeOrthogonal(fixed, target, isHoriz(w)).entries()) {
        nextWires.push({ id: idx === 0 ? w.id : newId('w'), ...s });
      }
    }
    return { ...doc, wires: healDocWires(doc, nextWires, [], pref) };
  }

  // Case 3b: Multi-wire junction drag (all incident wires move together)
  const nextWires: Wire[] = [...others];
  for (const w of incident) {
    const fixed = eq(w.a, origin) ? w.b : w.a;
    for (const [idx, s] of routeOrthogonal(fixed, target, isHoriz(w)).entries()) {
      nextWires.push({ id: idx === 0 ? w.id : newId('w'), ...s });
    }
  }
  if (pinAtOrigin) {
    for (const s of routeOrthogonal(origin, target, Math.abs(target.x - origin.x) >= Math.abs(target.y - origin.y))) {
      nextWires.push({ id: newId('w'), ...s });
    }
  }
  const labels = doc.labels.map(l => (l.kind === 'alias' && eq(l, origin) ? { ...l, ...target } : l));
  const junctions = doc.junctions.map(j => (ptKey(j) === k ? { ...j, ...target } : j));
  const nd: SchematicDoc = { ...doc, labels, junctions };
  return { ...nd, wires: healDocWires(nd, nextWires, [], pref) };
}
