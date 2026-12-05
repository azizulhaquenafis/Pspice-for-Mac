// Wire clean-up rules applied after placing, moving or pasting parts and drawing wires:
//  * A two-pin part dropped onto a wire is inserted in series: the wire between its pins is cut out.
//  * Any pin, explicit junction, or perpendicular T-junction endpoint landing on a wire interior
//    splits that wire there so every wire segment runs strictly to the next connection.
//  * Collinear segments meeting at a plain bend-free point are merged; duplicates/overlaps removed.
import { Pt, Wire, newId } from './model';
import { onWire } from './connectivity';

const eq = (a: Pt, b: Pt) => a.x === b.x && a.y === b.y;
export const ptKey = (p: Pt) => `${p.x},${p.y}`;
const horiz = (w: Wire) => w.a.y === w.b.y;

export function splitAt(wires: Wire[], p: Pt): Wire[] {
  const out: Wire[] = [];
  for (const w of wires) {
    if (onWire(w, p) && !eq(w.a, p) && !eq(w.b, p)) out.push({ id: w.id, a: w.a, b: { ...p } }, { id: newId('w'), a: { ...p }, b: w.b });
    else out.push(w);
  }
  return out;
}

/**
 * Split any wire segment at every strictly interior electrical connection point:
 *  - points in `keep` (component pins, explicit junctions)
 *  - endpoints of perpendicular wires (T-junctions and 4-way wire-end crossings)
 * Wires with no interior connections are returned untouched (preserving original order, IDs, and orientation).
 * Plain non-connecting crossovers (crossing mid-segment with no endpoint and no junction dot) are NOT split.
 */
export function splitAtConnections(wires: Wire[], keep: Set<string>): Wire[] {
  if (!wires.length) return wires;
  const splitH = new Map<number, Set<number>>(); // y -> x coords
  const splitV = new Map<number, Set<number>>(); // x -> y coords
  const add = (map: Map<number, Set<number>>, line: number, pos: number) => {
    (map.get(line) ?? map.set(line, new Set()).get(line)!).add(pos);
  };

  for (const k of keep) {
    const [xs, ys] = k.split(',');
    const x = Number(xs), y = Number(ys);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      add(splitH, y, x);
      add(splitV, x, y);
    }
  }
  for (const w of wires) {
    if (eq(w.a, w.b)) continue;
    if (horiz(w)) {
      add(splitV, w.a.x, w.a.y);
      add(splitV, w.b.x, w.b.y);
    } else if (w.a.x === w.b.x) {
      add(splitH, w.a.y, w.a.x);
      add(splitH, w.b.y, w.b.x);
    }
  }

  let changed = false;
  const out: Wire[] = [];
  for (const w of wires) {
    if (eq(w.a, w.b) || (w.a.x !== w.b.x && w.a.y !== w.b.y)) {
      out.push(w);
      continue;
    }
    const isH = horiz(w);
    const line = isH ? w.a.y : w.a.x;
    const c1 = isH ? w.a.x : w.a.y;
    const c2 = isH ? w.b.x : w.b.y;
    const lo = Math.min(c1, c2), hi = Math.max(c1, c2);
    const set = (isH ? splitH : splitV).get(line);
    if (!set) { out.push(w); continue; }
    const pts: number[] = [];
    for (const sp of set) if (sp > lo && sp < hi) pts.push(sp);
    if (!pts.length) { out.push(w); continue; }
    changed = true;
    pts.sort((a, b) => (c1 <= c2 ? a - b : b - a));
    let prev = c1;
    let first = true;
    for (const sp of [...pts, c2]) {
      const id = first ? w.id : newId('w');
      first = false;
      out.push(isH
        ? { id, a: { x: prev, y: line }, b: { x: sp, y: line } }
        : { id, a: { x: line, y: prev }, b: { x: line, y: sp } });
      prev = sp;
    }
  }
  return changed ? out : wires;
}

/** Insert a part with the given pin positions into the wiring (see header). */
export function insertPins(wires: Wire[], pins: Pt[]): Wire[] {
  if (pins.length === 2 && !eq(pins[0], pins[1])) {
    const [p, q] = pins;
    const w = wires.find(w => onWire(w, p) && onWire(w, q));
    if (w) {
      const c = (r: Pt) => (horiz(w) ? r.x : r.y);
      const [lo, hi] = c(w.a) <= c(w.b) ? [w.a, w.b] : [w.b, w.a];
      const [p1, p2] = c(p) <= c(q) ? [p, q] : [q, p];
      wires = wires.filter(x => x !== w);
      if (!eq(lo, p1)) wires.push({ id: w.id, a: lo, b: { ...p1 } });
      if (!eq(p2, hi)) wires.push({ id: newId('w'), a: { ...p2 }, b: hi });
    }
  }
  for (const p of pins) wires = splitAt(wires, p);
  return wires;
}

/**
 * Canonical collinear wire merge & overlap healing:
 *  - Drops zero-length and non-orthogonal wires.
 *  - Unions touching AND partially overlapping collinear segments (eliminating duplicates & foldbacks).
 *  - Preserves every existing collinear split point that sits on `keep` OR on a perpendicular wire
 *    (keeping T-junctions, 4-way wire-end crossings, pins, and junctions intact without splitting
 *    unbroken perpendicular wires).
 */
export function mergeCollinear(wires: Wire[], keep: Set<string>, preferredIds?: Set<string>): Wire[] {
  const ws = wires.filter(w => !eq(w.a, w.b) && (w.a.x === w.b.x || w.a.y === w.b.y));
  if (!ws.length) return [];

  const hWires = ws.filter(horiz);
  const vWires = ws.filter(w => !horiz(w));

  const healAxis = (axisWires: Wire[], perpWires: Wire[], isH: boolean): Wire[] => {
    const groups = new Map<number, { lo: number; hi: number; id: string }[]>();
    for (const w of axisWires) {
      const line = isH ? w.a.y : w.a.x;
      const c1 = isH ? w.a.x : w.a.y;
      const c2 = isH ? w.b.x : w.b.y;
      const lo = Math.min(c1, c2), hi = Math.max(c1, c2);
      (groups.get(line) ?? groups.set(line, []).get(line)!).push({ lo, hi, id: w.id });
    }
    const out: Wire[] = [];
    for (const [line, segs] of groups) {
      // Collect existing endpoints on this line that are protected (in `keep` or touching any perpendicular wire)
      const protectedSplits = new Set<number>();
      for (const s of segs) {
        for (const pos of [s.lo, s.hi]) {
          const pt: Pt = isH ? { x: pos, y: line } : { x: line, y: pos };
          if (keep.has(ptKey(pt)) || perpWires.some(pw => onWire(pw, pt))) {
            protectedSplits.add(pos);
          }
        }
      }

      segs.sort((a, b) => a.lo - b.lo || b.hi - a.hi);
      // 1. Union touching/overlapping intervals into maximal covered runs
      const merged: { lo: number; hi: number; id: string }[] = [];
      for (const s of segs) {
        const prev = merged[merged.length - 1];
        if (prev && s.lo <= prev.hi) {
          if (s.hi > prev.hi) prev.hi = s.hi;
          if (preferredIds?.has(s.id) && !preferredIds.has(prev.id)) prev.id = s.id;
        } else {
          merged.push({ ...s });
        }
      }
      // 2. Re-split maximal runs at strictly interior protected points
      const splits = [...protectedSplits].sort((a, b) => a - b);
      for (const run of merged) {
        let cur = run.lo;
        let first = true;
        for (const sp of splits) {
          if (sp <= cur || sp >= run.hi) continue;
          const id = first ? run.id : newId('w');
          first = false;
          out.push(isH
            ? { id, a: { x: cur, y: line }, b: { x: sp, y: line } }
            : { id, a: { x: line, y: cur }, b: { x: line, y: sp } });
          cur = sp;
        }
        const id = first ? run.id : newId('w');
        out.push(isH
          ? { id, a: { x: cur, y: line }, b: { x: run.hi, y: line } }
          : { id, a: { x: line, y: cur }, b: { x: line, y: run.hi } });
      }
    }
    return out;
  };

  return [...healAxis(hWires, vWires, true), ...healAxis(vWires, hWires, false)];
}
