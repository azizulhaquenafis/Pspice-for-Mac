import { useEffect, useMemo, useRef, useState, memo } from 'react';
import { useStore, addMarker } from '../state/store';
import { GraphicKind, Marker, PAGE_SIZES, Pt, snap, Part, newId, SchematicDoc } from '../core/model';
import { getDef, pinPositions, xf } from '../core/library';
import { extractConnectivity, Connectivity } from '../core/connectivity';
import { PartView, SymbolBody, partTextLayout, textBox, paramRows } from './Symbol';
import { svgTransform } from '../core/library';
import { addGraphic, drawGraphic, editSelected, useSchematicCommands, zoomBy } from '../state/actions';
import { formatEng } from '../core/units';
import { currentVector, spiceNameFor } from '../core/netlist';
import { getVector } from '../sim/types';
import { traceColor } from './probeModel';
import { ContextMenu, MenuItem } from './ProbeDialogs';
import { MarkerGlyph, markerHit, markerBox } from './markerShape';
import { snapToConnection, SNAP_FOR, SNAP_PX, SnapResult } from '../core/snapping';
import { clampDeltaToDrawing, drawingRect, graphicBounds, partBounds, pointInRect, rectInRect, scrollMetrics, selectionBounds } from '../core/pageBounds';
import { applySmartMove, applyStretchVertex, healDocWires, pinExitAxis, routeOrthogonal } from '../core/smartWiring';

/** Registered by the canvas so global Escape can cancel an in-progress wire first. */
export const canvasHooks = { escape: () => false };

function arcPath([a, b, c]: Pt[]): string | undefined {
  const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
  const cross = bx * cy - by * cx;
  if (!cross) return;
  const b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  const center = { x: (b2 * cy - c2 * by) / (2 * cross), y: (bx * c2 - cx * b2) / (2 * cross) };
  const radius = Math.hypot(center.x, center.y);
  if (!Number.isFinite(radius)) return;
  const angle = (p: Pt) => Math.atan2(p.y - a.y - center.y, p.x - a.x - center.x);
  const sweep = cross > 0 ? 1 : 0;
  const turn = 2 * Math.PI;
  const delta = ((angle(c) - angle(a)) * (sweep ? 1 : -1) + turn) % turn;
  return `M ${a.x} ${a.y} A ${radius} ${radius} 0 ${delta > Math.PI ? 1 : 0} ${sweep} ${c.x} ${c.y}`;
}

function GraphicShape({ kind, points }: { kind: GraphicKind; points: Pt[] }) {
  if (points.length < 2) return null;
  const [a, b] = points;
  if (kind === 'box') return <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(a.x - b.x)} height={Math.abs(a.y - b.y)} />;
  if (kind === 'circle') return <circle cx={a.x} cy={a.y} r={Math.hypot(a.x - b.x, a.y - b.y)} />;
  if (kind === 'arc' && points.length === 3) {
    const d = arcPath(points);
    if (d) return <path d={d} />;
  }
  return <polyline points={points.map(p => `${p.x},${p.y}`).join(' ')} />;
}

type Drag =
  | { kind: 'move'; start: Pt; cur: Pt }
  | { kind: 'vertex'; origin: Pt; cur: Pt }
  | { kind: 'band'; start: Pt; cur: Pt }
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'text'; target: string; start: Pt; cur: Pt };

export type TextDrag = { target: string; dx: number; dy: number } | null;

type CtxMenu =
  | { x: number; y: number; kind: 'part'; id: string }
  | { x: number; y: number; kind: 'wire'; id: string; at: Pt };

const Parts = memo(function Parts({ parts, sel, td }: { parts: Part[]; sel: string[]; td: TextDrag }) {
  return <g>{parts.map(p => {
    const mine = td && (td.target === `ref:${p.id}` || td.target === `val:${p.id}`);
    return <PartView key={p.id} p={p} selected={sel.includes(p.id)} dragText={mine ? { which: td!.target.startsWith('ref') ? 'ref' : 'val', dx: td!.dx, dy: td!.dy } : undefined} />;
  })}</g>;
});

export function Canvas() {
  const doc = useStore(s => s.doc);
  const sel = useStore(s => s.sel);
  const tool = useStore(s => s.tool);
  const highlightNet = useStore(s => s.highlightNet);
  const showGrid = useStore(s => s.displayOpts.showGrid);
  const drawing = useSchematicCommands(s => s.drawing);
  const [graphicPoints, setGraphicPoints] = useState<Pt[]>([]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [cursor, setCursor] = useState<Pt>({ x: 0, y: 0 });
  const [hint, setHint] = useState<SnapResult | null>(null);
  const [wirePts, setWirePts] = useState<Pt[] | null>(null);
  const [hFirst, setHFirst] = useState(true);
  const bendLockedRef = useRef(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [vdFirst, setVdFirst] = useState<Pt | null>(null);
  const [ctx, setCtx] = useState<CtxMenu | null>(null);
  const [vpSize, setVpSize] = useState({ w: 800, h: 600 });
  const v = doc.view;
  const pageSize = doc.pageSize ?? 'A';
  const page = PAGE_SIZES[pageSize];
  const drawRect = useMemo(() => drawingRect(pageSize), [pageSize]);
  const td: TextDrag = drag?.kind === 'text' ? { target: drag.target, dx: Math.round(drag.cur.x - drag.start.x), dy: Math.round(drag.cur.y - drag.start.y) } : null;

  const conn = useMemo(() => extractConnectivity(doc), [doc.parts, doc.wires, doc.junctions, doc.labels]);

  // Keep viewport strictly clamped to the schematic sheet on mount, resize, Probe resize, and Page Size changes.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const sync = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w > 0 && h > 0) {
        setVpSize(cur => (cur.w === w && cur.h === h ? cur : { w, h }));
        useStore.getState().setView(useStore.getState().doc.view);
      }
    };
    sync();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(sync);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, [pageSize]);

  useEffect(() => {
    canvasHooks.escape = () => {
      if (wirePts) { setWirePts(null); bendLockedRef.current = false; return true; }
      if (vdFirst) { setVdFirst(null); return true; }
      if (drawing) { drawGraphic(null); return true; }
      return false;
    };
  }, [wirePts, vdFirst, drawing]);
  useEffect(() => {
    if (tool.kind !== 'wire' || !wirePts) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT')) return;
      e.preventDefault();
      setHFirst(f => !f);
      bendLockedRef.current = true;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool.kind, wirePts]);
  useEffect(() => { if (tool.kind !== 'wire') { setWirePts(null); bendLockedRef.current = false; } if (tool.kind !== 'marker') setVdFirst(null); setHint(null); }, [tool]);
  useEffect(() => { setGraphicPoints([]); }, [drawing]);
  useEffect(() => { if (tool.kind !== 'select') useSchematicCommands.setState({ drawing: null }); }, [tool.kind]);

  const toWorld = (e: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: v.x + (e.clientX - r.left) / v.zoom, y: v.y + (e.clientY - r.top) / v.zoom };
  };
  const snapped = (e: { clientX: number; clientY: number }): Pt => { const w = toWorld(e); return { x: snap(w.x), y: snap(w.y) }; };

  // Hit testing (unsnapped world point, tolerance in world units)
  const hit = (w: Pt) => {
    const tol = 6 / v.zoom; // 6 screen pixels at any zoom
    for (let i = doc.markers.length - 1; i >= 0; i--) {
      const m = doc.markers[i];
      if (markerHit(m, w) || (m.kind === 'VD' && markerHit({ x: m.x2!, y: m.y2! }, w))) return { kind: 'marker' as const, id: m.id };
    }
    for (let i = doc.labels.length - 1; i >= 0; i--) {
      const l = doc.labels[i]; const len = l.text.length * 6.5;
      if (w.x >= l.x - 2 && w.x <= l.x + len + 4 && w.y <= l.y + 2 && w.y >= l.y - 12) return { kind: 'label' as const, id: l.id };
    }
    for (let i = doc.parts.length - 1; i >= 0; i--) {
      const p = doc.parts[i];
      if (getDef(p.type).isParam) {
        const rows = Math.max(1, paramRows(p).length);
        if (w.x >= p.x - 3 && w.x <= p.x + 75 && w.y >= p.y - 10 && w.y <= p.y + 10 * rows + 3) return { kind: 'part' as const, id: p.id };
        continue;
      }
      if (getDef(p.type).isCoupling) {
        if (w.x >= p.x - 16 && w.x <= p.x + 65 && w.y >= p.y - 14 && w.y <= p.y + 18) return { kind: 'part' as const, id: p.id };
        continue;
      }
      const pins = pinPositions(p);
      const c = xf(p, 0, 0), o = xf(p, getDef(p.type).isBubble ? 14 : getDef(p.type).pins.length > 2 ? 60 : 40, getDef(p.type).pins.length > 2 ? 40 : 0);
      const xs = [...pins.map(q => q.x), c.x, o.x], ys = [...pins.map(q => q.y), c.y, o.y];
      const pad = Math.max(4, 6 / v.zoom);
      if (w.x >= Math.min(...xs) - pad && w.x <= Math.max(...xs) + pad && w.y >= Math.min(...ys) - pad && w.y <= Math.max(...ys) + pad) return { kind: 'part' as const, id: p.id };
    }
    for (const j of doc.junctions) if (Math.hypot(j.x - w.x, j.y - w.y) < tol) return { kind: 'junction' as const, id: j.id };
    let bestWire: { id: string; dist: number } | null = null;
    for (const wi of doc.wires) {
      const x0 = Math.min(wi.a.x, wi.b.x), x1 = Math.max(wi.a.x, wi.b.x), y0 = Math.min(wi.a.y, wi.b.y), y1 = Math.max(wi.a.y, wi.b.y);
      const cx = Math.max(x0, Math.min(x1, w.x)), cy = Math.max(y0, Math.min(y1, w.y));
      const d = Math.hypot(w.x - cx, w.y - cy);
      if (d <= tol && (!bestWire || d < bestWire.dist)) bestWire = { id: wi.id, dist: d };
    }
    if (bestWire) return { kind: 'wire' as const, id: bestWire.id };
    return null;
  };

  /** The snapping rule for the active tool (core/snapping.ts). Used for the preview AND the click. */
  const snapFor = (w: Pt): SnapResult | null => {
    const reach = SNAP_PX / v.zoom;
    if (drag?.kind === 'vertex') return snapToConnection(doc, w, reach, SNAP_FOR.wire);
    if (tool.kind === 'wire') return snapToConnection(doc, w, reach, SNAP_FOR.wire);
    if (tool.kind === 'alias') return snapToConnection(doc, w, reach, SNAP_FOR.alias);
    if (tool.kind === 'junction') return snapToConnection(doc, w, reach, SNAP_FOR.junction);
    if (tool.kind === 'marker' && tool.marker !== 'W')
      return snapToConnection(doc, w, reach, tool.marker === 'I' ? SNAP_FOR.currentMarker : SNAP_FOR.voltageMarker);
    return null;
  };

  const finishGraphic = (kind: GraphicKind, points: Pt[]) => {
    if (kind === 'arc' && !arcPath(points)) {
      useStore.getState().setStatus('Click a third point that is not on the same line');
      return;
    }
    addGraphic(kind, points);
    setGraphicPoints([]);
  };

  const onMouseDown = (e: React.MouseEvent) => {
    const st = useStore.getState();
    if (e.button === 1 || (e.button === 0 && e.altKey)) { setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y }); return; }
    if (e.button === 2) return;
    const p = snapped(e);
    if (drawing) {
      const last = graphicPoints.at(-1);
      if (e.button !== 0 || (last?.x === p.x && last.y === p.y)) return;
      if (!pointInRect(p, drawRect)) {
        st.setStatus('Drawing must stay inside the schematic page border');
        return;
      }
      const next = [...graphicPoints, p];
      const complete = drawing !== 'polyline' && next.length === (drawing === 'arc' ? 3 : 2);
      if (complete) {
        if (drawing === 'box' && (next[0].x === p.x || next[0].y === p.y)) return;
        if (!rectInRect(graphicBounds(drawing, next), drawRect)) {
          st.setStatus('Drawing must stay inside the schematic page border');
          return;
        }
        finishGraphic(drawing, next);
      } else setGraphicPoints(next);
      return;
    }
    switch (tool.kind) {
      case 'zoomarea': setDrag({ kind: 'band', start: toWorld(e), cur: toWorld(e) }); return;
      case 'place': {
        const ghost: Part = { id: '', type: tool.partType, ref: '', x: p.x, y: p.y, rot: tool.rot, mirror: tool.mirror, props: {} };
        if (!rectInRect(partBounds(ghost), drawRect)) {
          st.setStatus('Cannot place part outside the schematic drawing border');
          return;
        }
        st.placePart(tool.partType, p, tool.rot, tool.mirror);
        return;
      }
      case 'wire': {
        const s = snapFor(toWorld(e));
        const q = s?.p ?? p;                                  // pins / wires within reach pull the wire end onto them
        if (!pointInRect(q, drawRect)) {
          st.setStatus('Wires must stay inside the schematic drawing border');
          return;
        }
        if (!wirePts) {
          const axis = pinExitAxis(doc, q);
          if (axis) setHFirst(axis === 'H');
          bendLockedRef.current = false;
          setWirePts([q]);
          return;
        }
        const last = wirePts[wirePts.length - 1];
        if (q.x === last.x && q.y === last.y) return;
        st.addWires(routeOrthogonal(last, q, hFirst));
        bendLockedRef.current = false;
        if (s) setWirePts(null); else setWirePts([...wirePts, q]); // ending on a pin or wire finishes the wire
        return;
      }
      case 'alias': case 'text': {
        if (tool.kind === 'text') {
          if (!pointInRect(p, drawRect)) { st.setStatus('Text must stay inside the schematic drawing border'); return; }
          st.setDialog({ kind: 'label', at: p, mode: 'text' }); return;
        }
        const s = snapFor(toWorld(e));
        if (!s) { st.setStatus('Click on (or next to) a wire or pin to place a net alias'); return; }
        if (!pointInRect(s.p, drawRect)) { st.setStatus('Net alias must stay inside the schematic drawing border'); return; }
        st.setDialog({ kind: 'label', at: s.p, mode: 'alias' }); return;
      }
      case 'junction': {
        const s = snapFor(toWorld(e));
        if (!s) { st.setStatus('Click on (or next to) a wire crossing or wire to place a junction'); return; }
        if (!pointInRect(s.p, drawRect)) { st.setStatus('Junction must stay inside the schematic drawing border'); return; }
        const q = s.p;
        st.commit(d => {
          const nd = { ...d, junctions: [...d.junctions.filter(j => j.x !== q.x || j.y !== q.y), { id: newId('j'), ...q }] };
          return { ...nd, wires: healDocWires(nd, nd.wires) };
        }, 'Junction placed');
        return;
      }
      case 'marker': {
        const w = toWorld(e);
        if (tool.marker === 'V' || tool.marker === 'VD') {
          const t = snapFor(w);
          if (!t) { st.setStatus('Click on (or next to) a wire or pin to place the marker'); return; }
          if (!pointInRect(t.p, drawRect)) { st.setStatus('Marker must stay inside the schematic drawing border'); return; }
          if (tool.marker === 'V') { addMarker({ kind: 'V', x: t.p.x, y: t.p.y }); return; }
          if (!vdFirst) { setVdFirst(t.p); st.setStatus('Click the second (−) point of the differential marker'); return; }
          addMarker({ kind: 'VD', x: vdFirst.x, y: vdFirst.y, x2: t.p.x, y2: t.p.y });
          setVdFirst(null);
        } else if (tool.marker === 'W') {
          const h = hit(w);
          const part = h?.kind === 'part' ? doc.parts.find(q => q.id === h.id) : undefined;
          if (!part || getDef(part.type).pins.length < 2) { st.setStatus('Power marker must be placed on a two-terminal part'); return; }
          const pp = pinPositions(part);
          addMarker({ kind: 'W', x: snap((pp[0].x + pp[1].x) / 2), y: snap((pp[0].y + pp[1].y) / 2), partId: part.id });
        } else {
          const t = snapFor(w);
          if (!t?.partId) { st.setStatus('Current marker must be placed on (or next to) a part pin'); return; }
          addMarker({ kind: 'I', x: t.p.x, y: t.p.y, partId: t.partId, pin: t.pin });
        }
        return;
      }
      case 'select': {
        const handleEl = (e.target as Element).closest?.('[data-handle]');
        if (handleEl) {
          const [hx, hy] = handleEl.getAttribute('data-handle')!.split(',').map(Number);
          if (Number.isFinite(hx) && Number.isFinite(hy)) {
            const origin = { x: hx, y: hy };
            setDrag({ kind: 'vertex', origin, cur: origin });
            return;
          }
        }
        const dragEl = (e.target as Element).closest?.('[data-drag]');
        if (dragEl) {
          const target = dragEl.getAttribute('data-drag')!;
          if (target.startsWith('alias:')) st.select({ labels: [target.slice(6)] }, e.shiftKey);
          const w0 = toWorld(e);
          setDrag({ kind: 'text', target, start: w0, cur: w0 });
          return;
        }
        const w = toWorld(e);
        const h = hit(w);
        if (!h) { if (!e.shiftKey) st.clearSel(); useStore.setState({ highlightNet: null }); setDrag({ kind: 'band', start: w, cur: w }); return; }
        const key = ({ part: 'parts', wire: 'wires', label: 'labels', junction: 'junctions', marker: 'markers' } as const)[h.kind];
        const already = (st.sel[key] as string[]).includes(h.id);
        if (e.shiftKey) {
          if (already) useStore.setState({ sel: { ...st.sel, [key]: (st.sel[key] as string[]).filter(i => i !== h.id) } });
          else st.select({ [key]: [h.id] }, true);
        } else if (!already) st.select({ [key]: [h.id] });
        if (h.kind === 'wire' && (e.ctrlKey || e.metaKey)) {
          const netName = conn.wireNet.get(h.id)?.name ?? null;
          useStore.setState({ highlightNet: st.highlightNet === netName ? null : netName });
        } else {
          useStore.setState({ highlightNet: null });
        }
        setDrag({ kind: 'move', start: p, cur: p });
      }
    }
  };

  const onMouseMove = (e: React.MouseEvent) => {
    const raw = toWorld(e);
    const h = snapFor(raw);
    if (h?.p.x !== hint?.p.x || h?.p.y !== hint?.p.y || h?.kind !== hint?.kind) setHint(h);
    const p = h?.p ?? snapped(e);
    if (p.x !== cursor.x || p.y !== cursor.y) { setCursor(p); useStore.setState({ cursor: p }); }
    if (wirePts && !bendLockedRef.current) {
      const last = wirePts[wirePts.length - 1];
      // choose direction from the first significant movement along an axis
      if ((p.x !== last.x || p.y !== last.y) && (p.x === last.x || p.y === last.y)) setHFirst(p.y === last.y);
    }
    if (!drag) return;
    if (drag.kind === 'pan') useStore.getState().setView({ ...v, x: drag.vx - (e.clientX - drag.sx) / v.zoom, y: drag.vy - (e.clientY - drag.sy) / v.zoom });
    else if (drag.kind === 'move') setDrag({ ...drag, cur: p });
    else if (drag.kind === 'vertex') {
      const clamped: Pt = {
        x: Math.max(drawRect.x0, Math.min(drawRect.x1, p.x)),
        y: Math.max(drawRect.y0, Math.min(drawRect.y1, p.y)),
      };
      setDrag({ ...drag, cur: clamped });
    }
    else if (drag.kind === 'text') setDrag({ ...drag, cur: toWorld(e) });
    else setDrag({ ...drag, cur: toWorld(e) });
  };

  const onMouseUp = () => {
    if (!drag) return;
    const st = useStore.getState();
    if (drag.kind === 'move') st.moveSelection(drag.cur.x - drag.start.x, drag.cur.y - drag.start.y);
    if (drag.kind === 'vertex') st.stretchWireVertex(drag.origin, drag.cur);
    if (drag.kind === 'text' && td && (td.dx || td.dy)) {
      // Manual placement of reference/value/alias/bias text (PSpice lets you drag attribute text).
      const [kind, id] = [td.target.slice(0, td.target.indexOf(':')), td.target.slice(td.target.indexOf(':') + 1)];
      const add = (o?: Pt) => ({ x: (o?.x ?? 0) + td.dx, y: (o?.y ?? 0) + td.dy });
      st.commitView(d => {
        if (kind === 'ref') return { ...d, parts: d.parts.map(p => p.id === id ? { ...p, refOff: add(p.refOff) } : p) };
        if (kind === 'val') return { ...d, parts: d.parts.map(p => p.id === id ? { ...p, valOff: add(p.valOff) } : p) };
        if (kind === 'alias') return { ...d, labels: d.labels.map(l => l.id === id ? { ...l, off: add(l.off) } : l) };
        if (kind === 'bias') return { ...d, biasOff: { ...d.biasOff, [id]: add(d.biasOff?.[id]) } };
        return d;
      }, 'Text moved');
    }
    if (drag.kind === 'band' && tool.kind === 'zoomarea') {
      const x0 = Math.min(drag.start.x, drag.cur.x), x1 = Math.max(drag.start.x, drag.cur.x), y0 = Math.min(drag.start.y, drag.cur.y), y1 = Math.max(drag.start.y, drag.cur.y);
      const el = svgRef.current!;
      if (x1 - x0 > 4 && y1 - y0 > 4) {
        const zoom = Math.min(8, Math.max(0.2, Math.min(el.clientWidth / (x1 - x0), el.clientHeight / (y1 - y0))));
        st.setView({ zoom, x: (x0 + x1) / 2 - el.clientWidth / 2 / zoom, y: (y0 + y1) / 2 - el.clientHeight / 2 / zoom });
      }
      st.setTool({ kind: 'select' });
      setDrag(null); return;
    }
    if (drag.kind === 'band') {
      const x0 = Math.min(drag.start.x, drag.cur.x), x1 = Math.max(drag.start.x, drag.cur.x);
      const y0 = Math.min(drag.start.y, drag.cur.y), y1 = Math.max(drag.start.y, drag.cur.y);
      if (x1 - x0 > 2 || y1 - y0 > 2) {
        const inR = (q: Pt) => q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1;
        st.select({
          parts: doc.parts.filter(p => getDef(p.type).isParam ? inR(p) : pinPositions(p).every(inR)).map(p => p.id),
          wires: doc.wires.filter(w => inR(w.a) && inR(w.b)).map(w => w.id),
          labels: doc.labels.filter(inR).map(l => l.id),
          junctions: doc.junctions.filter(inR).map(j => j.id),
          markers: doc.markers.filter(inR).map(m => m.id),
        }, true);
      }
    }
    setDrag(null);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const st = useStore.getState();
    if (drawing) {
      if (drawing === 'polyline' && graphicPoints.length >= 2) finishGraphic(drawing, graphicPoints);
      return;
    }
    if (tool.kind === 'wire') { setWirePts(null); return; }
    if (tool.kind !== 'select') return;
    const dragEl = (e.target as Element).closest?.('[data-drag]');
    const dt = dragEl?.getAttribute('data-drag');
    if (dt && (dt.startsWith('ref:') || dt.startsWith('val:'))) { st.select({ parts: [dt.slice(4)] }); editSelected(); return; }
    if (dt?.startsWith('alias:')) { st.select({ labels: [dt.slice(6)] }); editSelected(); return; }
    const h = hit(toWorld(e));
    if (!h) return;
    if (h.kind === 'part' || h.kind === 'label') { st.select({ [h.kind === 'part' ? 'parts' : 'labels']: [h.id] }); editSelected(); }
    if (h.kind === 'wire') st.setDialog({ kind: 'label', at: snapped(e), mode: 'alias' });
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (drawing) {
      if (drawing === 'polyline' && graphicPoints.length >= 2) finishGraphic(drawing, graphicPoints);
      else drawGraphic(null);
      return;
    }
    if (wirePts) { setWirePts(null); bendLockedRef.current = false; return; }
    if (tool.kind === 'select') {
      const h = hit(toWorld(e));
      if (h?.kind === 'part') { useStore.getState().select({ parts: [h.id] }); setCtx({ x: e.clientX, y: e.clientY, kind: 'part', id: h.id }); return; }
      if (h?.kind === 'wire') { useStore.getState().select({ wires: [h.id] }); setCtx({ x: e.clientX, y: e.clientY, kind: 'wire', id: h.id, at: snapped(e) }); return; }
    }
    if (tool.kind !== 'select') useStore.getState().setTool({ kind: 'select' });
  };

  useEffect(() => {
    const el = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomBy(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      else { const vv = useStore.getState().doc.view; useStore.getState().setView({ ...vv, x: vv.x + e.deltaX / vv.zoom, y: vv.y + e.deltaY / vv.zoom }); }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const selBox = useMemo(() => (drag?.kind === 'move' ? selectionBounds(doc, sel) : null), [drag?.kind, doc, sel]);
  const moveOff = drag?.kind === 'move'
    ? (selBox ? clampDeltaToDrawing(selBox, drag.cur.x - drag.start.x, drag.cur.y - drag.start.y, pageSize) : { x: drag.cur.x - drag.start.x, y: drag.cur.y - drag.start.y })
    : null;
  const previewDoc = useMemo<SchematicDoc | null>(() => {
    if (drag?.kind === 'move' && moveOff && (moveOff.x || moveOff.y)) {
      return applySmartMove(doc, sel, moveOff.x, moveOff.y);
    }
    if (drag?.kind === 'vertex' && (drag.cur.x !== drag.origin.x || drag.cur.y !== drag.origin.y)) {
      return applyStretchVertex(doc, drag.origin, drag.cur, sel.wires);
    }
    return null;
  }, [drag, moveOff?.x, moveOff?.y, doc, sel]);
  const renderDoc = previewDoc ?? doc;
  const renderConn = useMemo(() => (previewDoc ? extractConnectivity(previewDoc) : conn), [previewDoc, conn]);
  const wireHandles = useMemo<Pt[]>(() => {
    if (tool.kind !== 'select' || !sel.wires.length || drag?.kind === 'band') return [];
    const seen = new Set<string>();
    const pts: Pt[] = [];
    for (const w of renderDoc.wires) {
      if (!sel.wires.includes(w.id)) continue;
      for (const end of [w.a, w.b]) {
        const k = `${end.x},${end.y}`;
        if (!seen.has(k)) { seen.add(k); pts.push(end); }
      }
    }
    return pts;
  }, [tool.kind, sel.wires, renderDoc.wires, drag?.kind]);
  const handleR = Math.max(1.8, Math.min(4.2, 4 / v.zoom));
  const placeBad = tool.kind === 'place' && !rectInRect(partBounds({ id: '', type: tool.partType, ref: '', x: cursor.x, y: cursor.y, rot: tool.rot, mirror: tool.mirror, props: {} }), drawRect);
  const wireBad = tool.kind === 'wire' && !pointInRect(cursor, drawRect);
  const drawBad = !!drawing && (!pointInRect(cursor, drawRect) || (graphicPoints.length > 0 && !rectInRect(graphicBounds(drawing, [...graphicPoints, cursor]), drawRect)));
  const cursorBad = placeBad || wireBad || drawBad || (tool.kind === 'text' && !pointInRect(cursor, drawRect));
  const hlWires = highlightNet ? new Set(renderConn.nets.find(n => n.name === highlightNet)?.wireIds ?? []) : null;
  const sb = scrollMetrics(v, pageSize, vpSize.w, vpSize.h);

  const startScrollDrag = (axis: 'x' | 'y', e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startPos = axis === 'x' ? e.clientX : e.clientY;
    const trackLen = Math.max(40, (axis === 'x' ? vpSize.w : vpSize.h) - (sb.canScrollX && sb.canScrollY ? 14 : 0));
    const ratio = axis === 'x' ? sb.thumbRatioX : sb.thumbRatioY;
    const thumbPx = Math.max(24, trackLen * ratio);
    const travel = Math.max(1, trackLen - thumbPx);
    const startFrac = axis === 'x' ? sb.fracX : sb.fracY;
    const min = axis === 'x' ? sb.minX : sb.minY;
    const max = axis === 'x' ? sb.maxX : sb.maxY;
    const onMove = (ev: MouseEvent) => {
      const delta = (axis === 'x' ? ev.clientX : ev.clientY) - startPos;
      const f = Math.max(0, Math.min(1, startFrac + delta / travel));
      const cur = useStore.getState().doc.view;
      useStore.getState().setView(axis === 'x' ? { ...cur, x: min + f * (max - min) } : { ...cur, y: min + f * (max - min) });
    };
    const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const clickScrollTrack = (axis: 'x' | 'y', e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = axis === 'x' ? sb.thumbRatioX : sb.thumbRatioY;
    const pos = axis === 'x' ? (e.clientX - rect.left) / Math.max(1, rect.width) : (e.clientY - rect.top) / Math.max(1, rect.height);
    const f = Math.max(0, Math.min(1, (pos - ratio / 2) / Math.max(0.001, 1 - ratio)));
    const cur = useStore.getState().doc.view;
    useStore.getState().setView(axis === 'x' ? { ...cur, x: sb.minX + f * (sb.maxX - sb.minX) } : { ...cur, y: sb.minY + f * (sb.maxY - sb.minY) });
  };

  const partMenu = (id: string): MenuItem[] => {
    const st = useStore.getState(), p = doc.parts.find(q => q.id === id);
    if (!p) return [];
    const def = getDef(p.type), two = def.pins.length >= 2 && !def.isGround;
    return [
      { label: 'Information...', run: () => st.setDialog({ kind: 'partInfo', partId: id }) },
      { label: 'Edit Attributes...', run: () => st.setDialog({ kind: 'props', partId: id }) },
      { sep: true, label: '' },
      { label: 'Rotate (Ctrl+R)', run: () => st.rotateSelection() }, { label: 'Flip (Ctrl+F)', run: () => st.mirrorSelection() },
      { label: 'Copy', run: () => st.copy() }, { label: 'Delete', run: () => st.deleteSelection() },
      { sep: true, label: '' },
      { label: 'Mark Current into Pin 1', disabled: !two, run: () => { const pp = pinPositions(p)[0]; addMarker({ kind: 'I', x: pp.x, y: pp.y, partId: p.id, pin: def.pins[0].name }); } },
      { label: 'Mark Power Dissipation', disabled: !two, run: () => { const pp = pinPositions(p); addMarker({ kind: 'W', x: snap((pp[0].x + pp[1].x) / 2), y: snap((pp[0].y + pp[1].y) / 2), partId: p.id }); } },
    ];
  };

  const wireMenu = (id: string, at: Pt): MenuItem[] => {
    const st = useStore.getState();
    const net = conn.wireNet.get(id);
    const netName = net?.name ?? '';
    return [
      { label: netName ? `Highlight Entire Net (${netName})` : 'Highlight Entire Net', disabled: !net, run: () => useStore.setState({ highlightNet: st.highlightNet === netName ? null : netName }) },
      { label: netName ? `Select Entire Net (${netName})` : 'Select Entire Net', disabled: !net, run: () => { if (net) { st.select({ wires: net.wireIds }); useStore.setState({ highlightNet: null }); } } },
      { label: 'Add Net Alias...', run: () => st.setDialog({ kind: 'label', at, mode: 'alias' }) },
      { sep: true, label: '' },
      { label: 'Delete Segment', run: () => { st.select({ wires: [id] }); st.deleteSelection(); } },
    ];
  };

  return (
    <>
    {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={ctx.kind === 'part' ? partMenu(ctx.id) : wireMenu(ctx.id, ctx.at)} onClose={() => setCtx(null)} />}
    <svg id="schematic-canvas" ref={svgRef} className={`canvas tool-${tool.kind}${cursorBad ? ' bad-place' : ''}`}
      onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}
      onDoubleClick={onDoubleClick} onContextMenu={onContextMenu}>
      <defs>
        <pattern id="grid" width={10} height={10} patternUnits="userSpaceOnUse">
          <rect x={-0.4} y={-0.4} width={0.8} height={0.8} className="griddot" />
        </pattern>
        <pattern id="grid50" width={50} height={50} patternUnits="userSpaceOnUse">
          <rect x={-0.6} y={-0.6} width={1.2} height={1.2} className="griddot" />
        </pattern>
      </defs>
      <g transform={`scale(${v.zoom}) translate(${-v.x} ${-v.y})`}>
        <PageBorder />
        {showGrid && <rect x={30} y={30} width={page.w - 60} height={page.h - 60} fill={`url(#${v.zoom >= 0.7 ? 'grid' : 'grid50'})`} pointerEvents="none" />}
        <g aria-label="Schematic graphics" fill="none" stroke="#3a5276" strokeWidth={1.5} pointerEvents="none">
          {renderDoc.graphics?.map(graphic => <GraphicShape key={graphic.id} {...graphic} />)}
          {drawing && graphicPoints.length > 0 && <g strokeDasharray="4 3" stroke={drawBad ? '#d00000' : undefined}><GraphicShape kind={drawing} points={[...graphicPoints, cursor]} /></g>}
        </g>
        <g className="wires">
          {renderDoc.wires.map(w => (
            <line key={w.id} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y}
              className={`wire${hlWires?.has(w.id) ? ' hl' : ''}${sel.wires.includes(w.id) ? ' sel' : ''}`} />
          ))}
        </g>
        {renderConn.junctionDots.map((j, i) => <circle key={i} cx={j.x} cy={j.y} r={2.6} className="junction" />)}
        {renderDoc.junctions.map(j => sel.junctions.includes(j.id) && <circle key={j.id} cx={j.x} cy={j.y} r={4.5} className="junction-sel" />)}
        <Parts parts={renderDoc.parts} sel={sel.parts} td={td} />
        {renderDoc.labels.map(l => {
          const live = td?.target === `alias:${l.id}` ? td : null;
          const ox = (l.off?.x ?? 0) + (live?.dx ?? 0), oy = (l.off?.y ?? 0) + (live?.dy ?? 0);
          return (
            <g key={l.id}>
              {l.kind === 'alias' && (ox || oy) ? <line x1={l.x} y1={l.y} x2={l.x + ox + 2} y2={l.y + oy - 3} className="alias-lead" /> : null}
              <text x={l.x + 2 + ox} y={l.y - 3 + oy} data-drag={l.kind === 'alias' ? `alias:${l.id}` : undefined}
                className={`label ${l.kind}${l.kind === 'alias' ? ' drag' : ''}${sel.labels.includes(l.id) ? ' sel' : ''}`}>{l.text}</text>
            </g>
          );
        })}
        {!previewDoc && <BiasOverlay td={td} />}
        <MarkersLayer markers={renderDoc.markers} conn={renderConn} />
        {wireHandles.length > 0 && (
          <g className="wire-handles">
            {wireHandles.map(pt => {
              const active = drag?.kind === 'vertex' && drag.cur.x === pt.x && drag.cur.y === pt.y;
              return (
                <rect key={`${pt.x},${pt.y}`} x={pt.x - handleR} y={pt.y - handleR} width={handleR * 2} height={handleR * 2}
                  data-handle={`${pt.x},${pt.y}`} className={`wire-handle${active ? ' active' : ''}`} />
              );
            })}
            {drag?.kind === 'vertex' && !wireHandles.some(pt => pt.x === drag.cur.x && pt.y === drag.cur.y) && (
              <rect x={drag.cur.x - handleR} y={drag.cur.y - handleR} width={handleR * 2} height={handleR * 2}
                className="wire-handle active" pointerEvents="none" />
            )}
          </g>
        )}
        {vdFirst && <MarkerGlyph x={vdFirst.x} y={vdFirst.y} text="V+" color="#808080" />}
        {tool.kind === 'marker' && tool.marker !== 'W' && (() => {
          const t = hint;
          const at = t?.p ?? cursor;
          return <g className="marker-ghost"><MarkerGlyph x={at.x} y={at.y} text={tool.marker === 'VD' ? (vdFirst ? 'V−' : 'V+') : tool.marker} color={t ? 'var(--marker)' : '#a0a0a0'} /></g>;
        })()}
        {tool.kind === 'place' && (
          <g transform={svgTransform({ ...cursor, rot: tool.rot, mirror: tool.mirror } as Part)} className={`part ghost${placeBad ? ' ghost-bad' : ''}`}>
            <SymbolBody def={getDef(tool.partType)} />
          </g>
        )}
        {hint && (drag?.kind === 'vertex' || ['wire', 'alias', 'junction', 'marker'].includes(tool.kind)) && (
          <g className={`snap-ring ${hint.kind}`} pointerEvents="none">
            {hint.kind === 'pin' || hint.kind === 'end' ? <rect x={hint.p.x - 3} y={hint.p.y - 3} width={6} height={6} /> : <circle cx={hint.p.x} cy={hint.p.y} r={3.2} />}
          </g>
        )}
        {wirePts && (
          <g className={`wire-preview${wireBad ? ' bad' : ''}`}>
            {wirePts.length > 0 && routeOrthogonal(wirePts[wirePts.length - 1], cursor, hFirst).map((s, i) => <line key={i} x1={s.a.x} y1={s.a.y} x2={s.b.x} y2={s.b.y} />)}
          </g>
        )}
        {drag?.kind === 'band' && (
          <rect className="band" x={Math.min(drag.start.x, drag.cur.x)} y={Math.min(drag.start.y, drag.cur.y)}
            width={Math.abs(drag.cur.x - drag.start.x)} height={Math.abs(drag.cur.y - drag.start.y)} />
        )}
        {tool.kind !== 'select' && <g className="crosshair"><line x1={cursor.x - 6} y1={cursor.y} x2={cursor.x + 6} y2={cursor.y} /><line x1={cursor.x} y1={cursor.y - 6} x2={cursor.x} y2={cursor.y + 6} /></g>}
      </g>
    </svg>
    {sb.canScrollX && (
      <div className="cv-sb-h" style={{ right: sb.canScrollY ? 14 : 0 }} onMouseDown={e => clickScrollTrack('x', e)} aria-label="Horizontal schematic scroll">
        <div className="cv-sb-thumb" style={{
          width: `${Math.max(10, sb.thumbRatioX * 100)}%`,
          left: `${sb.fracX * (100 - Math.max(10, sb.thumbRatioX * 100))}%`,
        }} onMouseDown={e => startScrollDrag('x', e)} />
      </div>
    )}
    {sb.canScrollY && (
      <div className="cv-sb-v" style={{ bottom: sb.canScrollX ? 14 : 0 }} onMouseDown={e => clickScrollTrack('y', e)} aria-label="Vertical schematic scroll">
        <div className="cv-sb-thumb" style={{
          height: `${Math.max(10, sb.thumbRatioY * 100)}%`,
          top: `${sb.fracY * (100 - Math.max(10, sb.thumbRatioY * 100))}%`,
        }} onMouseDown={e => startScrollDrag('y', e)} />
      </div>
    )}
    {sb.canScrollX && sb.canScrollY && <div className="cv-sb-corner" />}
    </>
  );
}

/** A-size page frame in the PSpice Schematics style: blue border, 2×2 zone labels, edge centre arrows, title block. */
const PageBorder = memo(function PageBorder() {
  const title = useStore(s => s.doc.title);
  const pageSize = useStore(s => s.doc.pageSize ?? 'A');
  const titleBlock = useStore(s => s.doc.titleBlock);
  const m = 30, W = PAGE_SIZES[pageSize].w, H = PAGE_SIZES[pageSize].h, cx = W / 2, cy = H / 2;
  const tb = { w: 400, h: 96 }, tx = W - m - tb.w, ty = H - m - tb.h;
  const date = new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  return (
    <g className="page">
      <rect x={0} y={0} width={W} height={H} className="page-bg" />
      <rect x={m} y={m} width={W - 2 * m} height={H - 2 * m} className="page-inner" />
      {[['2', W * 0.25], ['1', W * 0.75]].map(([t, x]) => <g key={t as string}>
        <text x={x as number} y={m - 7} className="zone">{t}</text><text x={x as number} y={H - 6} className="zone">{t}</text></g>)}
      {[['B', H * 0.25], ['A', H * 0.75]].map(([t, y]) => <g key={t as string}>
        <text x={m / 2} y={(y as number) + 8} className="zone">{t}</text><text x={W - m / 2} y={(y as number) + 8} className="zone">{t}</text></g>)}
      <path className="page-arrow" d={`M${cx} 0 V${m} M${cx - 5} ${m - 9} L${cx} ${m} L${cx + 5} ${m - 9} Z M${cx} ${H} V${H - m} M${cx - 5} ${H - m + 9} L${cx} ${H - m} L${cx + 5} ${H - m + 9} Z M0 ${cy} H${m} M${m - 9} ${cy - 5} L${m} ${cy} L${m - 9} ${cy + 5} Z M${W} ${cy} H${W - m} M${W - m + 9} ${cy - 5} L${W - m} ${cy} L${W - m + 9} ${cy + 5} Z`} />
      <g className="titleblock">
        <rect x={tx} y={ty} width={tb.w} height={tb.h} />
        <path d={`M${tx} ${ty + 60} H${tx + tb.w} M${tx} ${ty + 78} H${tx + tb.w} M${tx + 300} ${ty} V${ty + 60}`} />
        <text x={tx + 6} y={ty + 12}>OpenSpice Schematics</text>
        <text x={tx + 6} y={ty + 24}>Title: {title}</text>
        <text x={tx + 306} y={ty + 12}>Page Size: {pageSize}</text>
        <text x={tx + 6} y={ty + 72}>Document Number: {titleBlock?.documentNumber}</text><text x={tx + 300} y={ty + 72}>Rev: {titleBlock?.revision ?? '1'}</text>
        <text x={tx + 6} y={ty + 90}>Date: {date}</text><text x={tx + 300} y={ty + 90}>Page 1 of 1</text>
      </g>
    </g>
  );
});

function MarkersLayer({ markers, conn }: { markers: Marker[]; conn: Connectivity }) {
  const sel = useStore(s => s.sel.markers);
  const sim = useStore(s => s.sim);
  // Like PSpice: markers take the colour of their Probe trace once results are valid.
  const live = !!sim.result?.ok && !sim.stale && sim.source === 'schematic' && !sim.result.steps;
  return (
    <g>
      {markers.map((m, i) => {
        // a voltage marker that no longer sits on a wire or pin is shown grey (it produces no trace)
        const detached = (m.kind === 'V' || m.kind === 'VD') && (!conn.netAt(m) || (m.kind === 'VD' && !conn.netAt({ x: m.x2!, y: m.y2! })));
        const color = detached ? '#a0a0a0' : live ? traceColor(i) : 'var(--marker)';
        const s = sel.includes(m.id);
        if (m.kind === 'VD') return <g key={m.id}><MarkerGlyph x={m.x} y={m.y} text="V+" color={color} selected={s} /><MarkerGlyph x={m.x2!} y={m.y2!} text="V−" color={color} selected={s} /></g>;
        return <MarkerGlyph key={m.id} x={m.x} y={m.y} text={m.kind} color={color} selected={s} />;
      })}
    </g>
  );
}

type Box = { x0: number; y0: number; x1: number; y1: number };
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

const BIAS_SI: [number, string][] = [
  [1e9, 'G'], [1e6, 'Meg'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'u'], [1e-9, 'n'], [1e-12, 'p'],
];

function formatBiasValue(val: number, unit: string, decimals: number): string {
  if (!Number.isFinite(val)) return `NaN${unit}`;
  const a = Math.abs(val);
  if (a < 1e-12) return `${(0).toFixed(decimals)}${unit}`;
  for (const [scale, prefix] of BIAS_SI) {
    if (a >= scale * 0.9995 || scale === 1e-12) {
      return `${(val / scale).toFixed(decimals)}${prefix}${unit}`;
    }
  }
  return `${formatEng(val, 4)}${unit}`;
}

/** PSpice 9.2 style bias point display: dark green node voltages (V), royal blue currents (I), crimson power (W).
 *  Labels avoid part text, part bodies, markers and each other; users can drag any badge. */
function BiasOverlay({ td }: { td: TextDrag }) {
  const showBiasV = useStore(s => s.showBiasV);
  const showBiasI = useStore(s => s.showBiasI);
  const showBiasW = useStore(s => s.showBiasW);
  const displayOpts = useStore(s => s.displayOpts);
  const doc = useStore(s => s.doc);
  const sim = useStore(s => s.sim);
  const op = sim.result?.plots.find(p => p.kind === 'op');
  const conn = useMemo(() => extractConnectivity(doc), [doc]);
  if (!op || sim.stale || (!showBiasV && !showBiasI && !showBiasW)) return null;
  const dec = displayOpts.biasDecimals;
  const obstacles: Box[] = [];
  for (const p of doc.parts) {
    const def = getDef(p.type);
    if (def.isBubble) { const c = xf(p, 10, 0); obstacles.push({ x0: c.x - 6, y0: c.y - 14, x1: c.x + 10 + (p.props.LABEL ?? '').length * 5, y1: c.y + 6 }); continue; }
    if (def.isParam) { obstacles.push({ x0: p.x, y0: p.y - 9, x1: p.x + 75, y1: p.y + 10 * paramRows(p).length + 2 }); continue; }
    if (def.isCoupling) { obstacles.push({ x0: p.x - 16, y0: p.y - 14, x1: p.x + 65, y1: p.y + 18 }); continue; }
    const L = partTextLayout(p);
    if (!def.isGround) obstacles.push(textBox(L.ref), textBox(L.val));
    const pp = pinPositions(p), c = xf(p, 20, 20);
    const xs = [...pp.map(q => q.x), def.pins.length === 2 && pp[0].y === pp[1].y ? pp[0].x : c.x];
    const ys = [...pp.map(q => q.y)];
    obstacles.push({ x0: Math.min(...xs) + 4, y0: Math.min(...ys) - 9, x1: Math.max(...xs) - 4, y1: Math.max(...ys) + 9 });
  }
  for (const m of doc.markers) { obstacles.push(markerBox(m)); if (m.kind === 'VD') obstacles.push(markerBox({ x: m.x2!, y: m.y2! })); }
  for (const l of doc.labels) obstacles.push({ x0: l.x + (l.off?.x ?? 0), y0: l.y - 11 + (l.off?.y ?? 0), x1: l.x + l.text.length * 5 + (l.off?.x ?? 0), y1: l.y + (l.off?.y ?? 0) });
  const placed: Box[] = [];
  const bh = 12;
  const padBox = (b: Box, m: number): Box => ({ x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m });
  const choose = (cands: Pt[], w: number): Pt => {
    let best = cands[0], score = Infinity;
    for (const c of cands) {
      const b = padBox({ x0: c.x, y0: c.y, x1: c.x + w, y1: c.y + bh }, 2.5);
      const sc = obstacles.reduce((a, o) => a + overlap(b, padBox(o, 2.5)), 0) + 5 * placed.reduce((a, o) => a + overlap(b, padBox(o, 2.5)), 0);
      if (sc < score - 0.5) { score = sc; best = c; }
    }
    placed.push({ x0: best.x, y0: best.y, x1: best.x + w, y1: best.y + bh });
    return best;
  };
  const offFor = (key: string) => {
    const o = doc.biasOff?.[key];
    const live = td?.target === `bias:${key}` ? td : null;
    return { x: (o?.x ?? 0) + (live?.dx ?? 0), y: (o?.y ?? 0) + (live?.dy ?? 0) };
  };
  const nodeVolt = (net: string) => (net === '0' ? 0 : getVector(op, `v(${net})`)?.re[0]);
  const out = [];
  if (showBiasV) for (const n of conn.nets) {
    if (n.isGround || n.pins.length + n.wireIds.length === 0) continue;
    const vec = getVector(op, `v(${n.name})`);
    if (!vec) continue;
    const txt = formatBiasValue(vec.re[0], 'V', dec), w = txt.length * 5.2 + 6;
    const cands: Pt[] = [];
    for (const id of n.wireIds) {
      const wi = doc.wires.find(x => x.id === id)!;
      for (const f of [0.5, 0.25, 0.75]) {
        const x = wi.a.x + (wi.b.x - wi.a.x) * f, y = wi.a.y + (wi.b.y - wi.a.y) * f;
        cands.push({ x: x - w / 2, y: y - 16 }, { x: x - w / 2, y: y + 4 }, { x: x + 5, y: y - 6 }, { x: x - w - 5, y: y - 6 });
      }
    }
    for (const pn of n.pins) cands.push({ x: pn.x + 4, y: pn.y - 16 }, { x: pn.x - w - 4, y: pn.y - 16 }, { x: pn.x + 4, y: pn.y + 4 });
    const at = choose(cands, w), key = `v:${n.name}`, o = offFor(key);
    out.push(<g key={key} className="drag" data-drag={`bias:${key}`} transform={`translate(${at.x + o.x} ${at.y + o.y})`}>
      <rect x={0} y={0} width={w} height={bh} rx={1.5} className="bias-box v" /><text x={3} y={9} className="bias v">{txt}</text></g>);
  }
  if (showBiasI) for (const p of doc.parts) {
    const def = getDef(p.type);
    if (def.isGround || def.isParam || def.isBubble || def.isCoupling || def.pins.length < 2) continue;
    const pin = def.pins[0].name;
    const cv = currentVector(p, 'EGFH'.includes(def.spiceLetter) ? '+' : pin, spiceNameFor(p));
    const vec = cv && getVector(op, cv.vec);
    if (!cv || !vec) continue;
    const rawI = vec.re[0];
    const pps = displayOpts.pspiceBiasStyle && def.pins.length === 2;
    // PSpice 9.2 places the blue current badge at the entry pin (pin 0 if I >= 0, pin 1 if I < 0) with positive magnitude.
    const pinIdx = pps && rawI < -1e-15 ? 1 : 0;
    const dispI = pps ? Math.abs(rawI) : rawI;
    const ppAll = pinPositions(p);
    const pp = ppAll[pinIdx];
    const other = ppAll[pinIdx === 0 ? 1 : 0];
    const dx = Math.sign(other.x - pp.x), dy = Math.sign(other.y - pp.y);
    const txt = formatBiasValue(dispI, 'A', dec), w = txt.length * 5.2 + 6;
    // Place current badge outward from the entry pin (away from the component body & ref/value text), matching PSpice 9.2.
    const cands: Pt[] = dx < 0 ? [
      { x: pp.x + 3, y: pp.y - bh / 2 },
      { x: pp.x + 3, y: pp.y - bh - 3 },
      { x: pp.x + 3, y: pp.y + 4 },
      { x: pp.x - w - 3, y: pp.y - bh / 2 },
    ] : dx > 0 ? [
      { x: pp.x - w - 3, y: pp.y - bh / 2 },
      { x: pp.x - w - 3, y: pp.y - bh - 3 },
      { x: pp.x - w - 3, y: pp.y + 4 },
      { x: pp.x + 3, y: pp.y - bh / 2 },
    ] : [
      { x: pp.x + 5, y: pp.y - bh / 2 },
      { x: pp.x - w - 5, y: pp.y - bh / 2 },
      { x: pp.x + 5, y: pp.y + (dy < 0 ? 4 : -bh - 3) },
      { x: pp.x - w - 5, y: pp.y + (dy < 0 ? 4 : -bh - 3) },
    ];
    const at = choose(cands, w);
    const key = `i:${p.id}`, o = offFor(key);
    out.push(<g key={key}>
      {!pps && <path d={`M${pp.x - dx * 6 - dy * 3} ${pp.y - dy * 6 + dx * 3} l${dx * 6} ${dy * 6}`} className="bias-arrow" markerEnd="url(#arrow)" />}
      <g className="drag" data-drag={`bias:${key}`} transform={`translate(${at.x + o.x} ${at.y + o.y})`}>
        <rect x={0} y={0} width={w} height={bh} rx={1.5} className="bias-box i" /><text x={3} y={9} className="bias i">{txt}</text></g>
    </g>);
  }
  if (showBiasW) for (const p of doc.parts) {
    const def = getDef(p.type);
    if (def.isGround || def.isParam || def.isBubble || def.isCoupling || def.pins.length !== 2) continue;
    const cv = currentVector(p, def.pins[0].name, spiceNameFor(p));
    const vec = cv && getVector(op, cv.vec);
    const n0 = conn.pinNet.get(`${p.id}:${def.pins[0].name}`)?.name;
    const n1 = conn.pinNet.get(`${p.id}:${def.pins[1].name}`)?.name;
    if (!cv || !vec || !n0 || !n1) continue;
    const v0 = nodeVolt(n0), v1 = nodeVolt(n1);
    if (v0 === undefined || v1 === undefined) continue;
    const pwr = (v0 - v1) * vec.re[0];
    const pp = pinPositions(p);
    const mx = (pp[0].x + pp[1].x) / 2, my = (pp[0].y + pp[1].y) / 2;
    const txt = formatBiasValue(pwr, 'W', dec), w = txt.length * 5.2 + 6;
    const at = choose([{ x: mx - w / 2, y: my + 12 }, { x: mx - w / 2, y: my - 24 }, { x: mx + 10, y: my - 6 }], w);
    const key = `w:${p.id}`, o = offFor(key);
    out.push(<g key={key} className="drag" data-drag={`bias:${key}`} transform={`translate(${at.x + o.x} ${at.y + o.y})`}>
      <rect x={0} y={0} width={w} height={bh} rx={1.5} className="bias-box w" /><text x={3} y={9} className="bias w">{txt}</text></g>);
  }
  return <g><defs><marker id="arrow" viewBox="0 0 6 6" refX={5} refY={3} markerWidth={5} markerHeight={5} orient="auto"><path d="M0 0 L6 3 L0 6 Z" className="bias-arrowhead" /></marker></defs>{out}</g>;
}
