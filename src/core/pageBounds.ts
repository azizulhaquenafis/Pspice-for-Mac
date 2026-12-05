// Schematic page geometry, legal drawing area bounds, and clamped scroll/pan/zoom viewport math.
// Pure module (no DOM/React dependencies) so every rule is deterministic and unit-testable.

import { GRID, GraphicKind, PAGE_SIZES, PageSize, Part, Pt, SchematicDoc } from './model';
import { getDef, PartDef, pinPositions, xf } from './library';

export interface Rect { x0: number; y0: number; x1: number; y1: number }
export interface ViewState { x: number; y: number; zoom: number }

/** Width of the outer zone-label margin between sheet edge (0..W) and inner blue drawing border. */
export const PAGE_MARGIN = 30;
/** Subtle desk-mat breathing room shown around the outside of the schematic sheet. */
export const VIEW_PAD = 20;
export const MAX_ZOOM = 8;

/** Outer sheet rectangle (0..W, 0..H). */
export function pageRect(pageSize: PageSize = 'A'): Rect {
  const { w, h } = PAGE_SIZES[pageSize];
  return { x0: 0, y0: 0, x1: w, y1: h };
}

/** Legal schematic drawing area strictly inside the blue inner page border. */
export function drawingRect(pageSize: PageSize = 'A'): Rect {
  const { w, h } = PAGE_SIZES[pageSize];
  return { x0: PAGE_MARGIN, y0: PAGE_MARGIN, x1: w - PAGE_MARGIN, y1: h - PAGE_MARGIN };
}

export function pointInRect(p: Pt, r: Rect): boolean {
  return p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;
}

export function rectInRect(inner: Rect, outer: Rect): boolean {
  return inner.x0 >= outer.x0 && inner.y0 >= outer.y0 && inner.x1 <= outer.x1 && inner.y1 <= outer.y1;
}

export function unionRects(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rects) {
    if (r.x0 < x0) x0 = r.x0;
    if (r.y0 < y0) y0 = r.y0;
    if (r.x1 > x1) x1 = r.x1;
    if (r.y1 > y1) y1 = r.y1;
  }
  return { x0, y0, x1, y1 };
}

// Cache local symbol bounding boxes parsed from PartDef pins + paths + circles.
const localBoundsCache = new Map<string, Rect>();

function localSymbolBounds(def: PartDef): Rect {
  const cached = localBoundsCache.get(def.name);
  if (cached) return cached;

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x: number, y: number) => {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  };

  if (def.isParam) {
    const r = { x0: 0, y0: -10, x1: 80, y1: 30 };
    localBoundsCache.set(def.name, r);
    return r;
  }
  if (def.isCoupling) {
    const r = { x0: -16, y0: -14, x1: 65, y1: 18 };
    localBoundsCache.set(def.name, r);
    return r;
  }

  for (const pin of def.pins) add(pin.x, pin.y);
  for (const c of def.circles ?? []) {
    add(c.cx - c.r, c.cy - c.r);
    add(c.cx + c.r, c.cy + c.r);
  }
  // Walk absolute SVG path commands (M/L/H/V/C/A/Q) used in library.ts
  for (const d of [...def.paths, ...(def.bluePaths ?? [])]) {
    const tokens = d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)/g) ?? [];
    let cmd = '', cx = 0, cy = 0, i = 0;
    const nextNum = () => (i < tokens.length ? parseFloat(tokens[i++]) : NaN);
    while (i < tokens.length) {
      if (/^[A-Za-z]$/.test(tokens[i])) { cmd = tokens[i++]; if (cmd === 'Z' || cmd === 'z') continue; }
      if (cmd === 'M' || cmd === 'L') {
        const nx = nextNum(), ny = nextNum();
        if (Number.isFinite(nx) && Number.isFinite(ny)) { cx = nx; cy = ny; add(cx, cy); }
      } else if (cmd === 'H') {
        const nx = nextNum();
        if (Number.isFinite(nx)) { cx = nx; add(cx, cy); }
      } else if (cmd === 'V') {
        const ny = nextNum();
        if (Number.isFinite(ny)) { cy = ny; add(cx, cy); }
      } else if (cmd === 'h') {
        const dx = nextNum();
        if (Number.isFinite(dx)) { cx += dx; add(cx, cy); }
      } else if (cmd === 'v') {
        const dy = nextNum();
        if (Number.isFinite(dy)) { cy += dy; add(cx, cy); }
      } else if (cmd === 'm' || cmd === 'l') {
        const dx = nextNum(), dy = nextNum();
        if (Number.isFinite(dx) && Number.isFinite(dy)) { cx += dx; cy += dy; add(cx, cy); }
      } else if (cmd === 'C') {
        const x1c = nextNum(), y1c = nextNum(), x2c = nextNum(), y2c = nextNum(), ex = nextNum(), ey = nextNum();
        if (Number.isFinite(ex) && Number.isFinite(ey)) { add(x1c, y1c); add(x2c, y2c); cx = ex; cy = ey; add(cx, cy); }
      } else if (cmd === 'Q') {
        const x1c = nextNum(), y1c = nextNum(), ex = nextNum(), ey = nextNum();
        if (Number.isFinite(ey)) { add(x1c, y1c); cx = ex; cy = ey; add(cx, cy); }
      } else if (cmd === 'A' || cmd === 'a') {
        const rx = nextNum(), ry = nextNum();
        nextNum(); nextNum(); nextNum(); // rot, large, sweep
        const ex = nextNum(), ey = nextNum();
        if (Number.isFinite(ex) && Number.isFinite(ey)) {
          const nx = cmd === 'a' ? cx + ex : ex;
          const ny = cmd === 'a' ? cy + ey : ey;
          add(nx, ny);
          add((cx + nx) / 2, (cy + ny) / 2 - Math.abs(ry));
          add((cx + nx) / 2, (cy + ny) / 2 + Math.abs(ry));
          add((cx + nx) / 2 - Math.abs(rx), (cy + ny) / 2);
          add((cx + nx) / 2 + Math.abs(rx), (cy + ny) / 2);
          cx = nx; cy = ny;
        }
      } else {
        i++;
      }
    }
  }
  if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = 40; y1 = 40; }
  const r = { x0, y0, x1, y1 };
  localBoundsCache.set(def.name, r);
  return r;
}

/** Exact world bounding box of a placed (or ghost) schematic part, accounting for rotation & mirror. */
export function partBounds(p: Part): Rect {
  const def = getDef(p.type);
  const lb = localSymbolBounds(def);
  const corners = [
    xf(p, lb.x0, lb.y0),
    xf(p, lb.x1, lb.y0),
    xf(p, lb.x0, lb.y1),
    xf(p, lb.x1, lb.y1),
    ...pinPositions(p),
  ];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of corners) {
    if (c.x < x0) x0 = c.x;
    if (c.y < y0) y0 = c.y;
    if (c.x > x1) x1 = c.x;
    if (c.y > y1) y1 = c.y;
  }
  return { x0, y0, x1, y1 };
}

/** World bounding box of a schematic graphic (box, circle, arc, polyline). */
export function graphicBounds(kind: GraphicKind, points: Pt[]): Rect {
  if (!points.length) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  if (kind === 'circle' && points.length >= 2) {
    const [c, edge] = points;
    const r = Math.hypot(edge.x - c.x, edge.y - c.y);
    return { x0: c.x - r, y0: c.y - r, x1: c.x + r, y1: c.y + r };
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
}

/** Bounding box of the currently selected elements in a schematic document. */
export function selectionBounds(
  doc: SchematicDoc,
  sel: { parts: string[]; wires: string[]; labels: string[]; junctions: string[]; markers: string[] },
): Rect | null {
  const rects: Rect[] = [];
  for (const p of doc.parts) if (sel.parts.includes(p.id)) rects.push(partBounds(p));
  for (const w of doc.wires) if (sel.wires.includes(w.id)) {
    rects.push({ x0: Math.min(w.a.x, w.b.x), y0: Math.min(w.a.y, w.b.y), x1: Math.max(w.a.x, w.b.x), y1: Math.max(w.a.y, w.b.y) });
  }
  for (const l of doc.labels) if (sel.labels.includes(l.id)) rects.push({ x0: l.x, y0: l.y - 10, x1: l.x + Math.max(10, l.text.length * 5), y1: l.y });
  for (const j of doc.junctions) if (sel.junctions.includes(j.id)) rects.push({ x0: j.x, y0: j.y, x1: j.x, y1: j.y });
  for (const m of doc.markers) if (sel.markers.includes(m.id)) {
    const xs = m.x2 !== undefined ? [m.x, m.x2] : [m.x];
    const ys = m.y2 !== undefined ? [m.y, m.y2] : [m.y];
    rects.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
  }
  return unionRects(rects);
}

/**
 * Clamp a grid-snapped translation (dx, dy) so an element box stays inside the legal drawing area.
 * If an element was already outside the inner border (e.g. legacy files / unit tests at y=0),
 * it is allowed to move back inward without ever moving further outside.
 */
export function clampDeltaToDrawing(curBox: Rect, dx: number, dy: number, pageSize: PageSize = 'A'): Pt {
  const inner = drawingRect(pageSize);
  const allowed: Rect = {
    x0: Math.min(inner.x0, curBox.x0),
    y0: Math.min(inner.y0, curBox.y0),
    x1: Math.max(inner.x1, curBox.x1),
    y1: Math.max(inner.y1, curBox.y1),
  };
  const minDx = Math.ceil((allowed.x0 - curBox.x0) / GRID) * GRID;
  const maxDx = Math.floor((allowed.x1 - curBox.x1) / GRID) * GRID;
  const minDy = Math.ceil((allowed.y0 - curBox.y0) / GRID) * GRID;
  const maxDy = Math.floor((allowed.y1 - curBox.y1) / GRID) * GRID;
  return {
    x: minDx <= maxDx ? Math.max(minDx, Math.min(maxDx, dx)) : 0,
    y: minDy <= maxDy ? Math.max(minDy, Math.min(maxDy, dy)) : 0,
  };
}

/** Nudge a rotated/mirrored part inward on the 10-unit grid so it never pokes outside the blue drawing border. */
export function nudgePartIntoDrawing(p: Part, pageSize: PageSize = 'A'): Part {
  const inner = drawingRect(pageSize);
  const b = partBounds(p);
  let dx = 0, dy = 0;
  if (b.x0 < inner.x0) dx = Math.ceil((inner.x0 - b.x0) / GRID) * GRID;
  else if (b.x1 > inner.x1) dx = -Math.ceil((b.x1 - inner.x1) / GRID) * GRID;
  if (b.y0 < inner.y0) dy = Math.ceil((inner.y0 - b.y0) / GRID) * GRID;
  else if (b.y1 > inner.y1) dy = -Math.ceil((b.y1 - inner.y1) / GRID) * GRID;
  return dx || dy ? { ...p, x: p.x + dx, y: p.y + dy } : p;
}

/** Minimum zoom that fits the full schematic sheet comfortably in the viewport (no shrinking to a tiny stamp). */
export function minZoomForViewport(pageSize: PageSize, vpW: number, vpH: number): number {
  const { w, h } = PAGE_SIZES[pageSize];
  const fit = Math.min(vpW / (w + 2 * VIEW_PAD), vpH / (h + 2 * VIEW_PAD));
  return Math.max(0.15, Math.min(1, fit));
}

/**
 * Clamp schematic viewport { x, y, zoom } to the schematic sheet + small VIEW_PAD margin:
 * - Never zooms out smaller than fitting the entire page.
 * - Centers the sheet along any axis where the full sheet fits inside the viewport.
 * - Strictly stops scrolling/panning at the sheet edges when zoomed in (cannot scroll into blank space).
 */
export function clampView(view: ViewState, pageSize: PageSize = 'A', vpW = 800, vpH = 600): ViewState {
  if (vpW <= 0 || vpH <= 0) return view;
  const { w, h } = PAGE_SIZES[pageSize];
  const minZ = minZoomForViewport(pageSize, vpW, vpH);
  const zoom = Math.min(MAX_ZOOM, Math.max(minZ, Number.isFinite(view.zoom) && view.zoom > 0 ? view.zoom : 1));
  const visW = vpW / zoom;
  const visH = vpH / zoom;
  const minX = -VIEW_PAD, maxX = w + VIEW_PAD - visW;
  const minY = -VIEW_PAD, maxY = h + VIEW_PAD - visH;
  const x = maxX <= minX ? (w - visW) / 2 : Math.max(minX, Math.min(maxX, Number.isFinite(view.x) ? view.x : minX));
  const y = maxY <= minY ? (h - visH) / 2 : Math.max(minY, Math.min(maxY, Number.isFinite(view.y) ? view.y : minY));
  return { x, y, zoom };
}

export interface ScrollMetrics {
  canScrollX: boolean; fracX: number; thumbRatioX: number; minX: number; maxX: number;
  canScrollY: boolean; fracY: number; thumbRatioY: number; minY: number; maxY: number;
}

/** Scrollbar positions and thumb ratios derived directly from the clamped sheet bounds. */
export function scrollMetrics(view: ViewState, pageSize: PageSize = 'A', vpW = 800, vpH = 600): ScrollMetrics {
  const { w, h } = PAGE_SIZES[pageSize];
  const spanW = w + 2 * VIEW_PAD, spanH = h + 2 * VIEW_PAD;
  const visW = vpW / Math.max(0.05, view.zoom), visH = vpH / Math.max(0.05, view.zoom);
  const minX = -VIEW_PAD, maxX = w + VIEW_PAD - visW;
  const minY = -VIEW_PAD, maxY = h + VIEW_PAD - visH;
  const canScrollX = maxX > minX + 0.5;
  const canScrollY = maxY > minY + 0.5;
  return {
    canScrollX,
    fracX: canScrollX ? Math.max(0, Math.min(1, (view.x - minX) / (maxX - minX))) : 0,
    thumbRatioX: Math.min(1, visW / spanW),
    minX, maxX,
    canScrollY,
    fracY: canScrollY ? Math.max(0, Math.min(1, (view.y - minY) / (maxY - minY))) : 0,
    thumbRatioY: Math.min(1, visH / spanH),
    minY, maxY,
  };
}
