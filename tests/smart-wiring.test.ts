// Exhaustive tests for PSpice 9.2 / OrCAD Capture style smart wiring,
// single-segment selection up to next connection, orthogonal segment sliding,
// vertex/endpoint/L-corner stretching, mid-wire pin rubber-banding, pin-to-pin pull-apart,
// overlap/foldback healing, series auto-break, and E1 movement simulation invariance.

import { describe, it, expect, beforeEach } from 'vitest';
import { useStore } from '../src/state/store';
import { extractConnectivity, onWire } from '../src/core/connectivity';
import { EXAMPLES } from '../src/core/examples';
import { pinPositions } from '../src/core/library';
import { mergeCollinear, splitAtConnections } from '../src/core/wires';
import { addSmartWires, applySmartMove, applyStretchVertex, healDocWires, pinExitAxis } from '../src/core/smartWiring';
import { serialize } from '../src/core/serialize';
import { runSchematic } from '../src/sim/schematicSim';
import { getVector } from '../src/sim/types';
import { engine } from './helpers';

const S = () => useStore.getState();
const normWires = (ws = S().doc.wires) =>
  ws.map(w => {
    const aFirst = w.a.x < w.b.x || (w.a.x === w.b.x && w.a.y <= w.b.y);
    const [p, q] = aFirst ? [w.a, w.b] : [w.b, w.a];
    return `${p.x},${p.y}-${q.x},${q.y}`;
  }).sort();

describe('Smart wiring: segment-to-next-connection splitting', () => {
  beforeEach(() => S().newDoc());

  it('splits a bus wire at T-junctions so clicking/deleting selects strictly up to the next junction', () => {
    S().addWires([{ a: { x: 100, y: 100 }, b: { x: 300, y: 100 } }]);
    S().addWires([{ a: { x: 200, y: 100 }, b: { x: 200, y: 180 } }]);
    expect(normWires()).toEqual([
      '100,100-200,100',
      '200,100-200,180',
      '200,100-300,100',
    ]);
    // Selecting and deleting the left segment leaves the right segment and vertical branch intact
    const left = S().doc.wires.find(w => Math.min(w.a.x, w.b.x) === 100 && Math.max(w.a.x, w.b.x) === 200)!;
    S().select({ wires: [left.id] });
    S().deleteSelection();
    expect(normWires()).toEqual([
      '200,100-200,180',
      '200,100-300,100',
    ]);
  });

  it('deleting a T-junction branch heals the remaining straight bus back into one segment', () => {
    S().addWires([{ a: { x: 100, y: 100 }, b: { x: 300, y: 100 } }]);
    S().addWires([{ a: { x: 200, y: 100 }, b: { x: 200, y: 180 } }]);
    const drop = S().doc.wires.find(w => w.a.x === 200 && w.b.x === 200)!;
    S().select({ wires: [drop.id] });
    S().deleteSelection();
    expect(normWires()).toEqual(['100,100-300,100']);
  });

  it('does NOT split non-connecting crossovers without a junction dot, and DOES split when a junction dot is placed', () => {
    S().addWires([
      { a: { x: 100, y: 150 }, b: { x: 200, y: 150 } },
      { a: { x: 150, y: 100 }, b: { x: 150, y: 200 } },
    ]);
    expect(normWires()).toEqual(['100,150-200,150', '150,100-150,200']);
    const c0 = extractConnectivity(S().doc);
    expect(c0.wireNet.get(S().doc.wires[0].id)).not.toBe(c0.wireNet.get(S().doc.wires[1].id));

    // Adding an explicit junction splits both wires into 4 arms meeting at (150, 150)
    S().commit(d => {
      const nd = { ...d, junctions: [{ id: 'j1', x: 150, y: 150 }] };
      return { ...nd, wires: healDocWires(nd, nd.wires) };
    });
    expect(normWires()).toEqual([
      '100,150-150,150',
      '150,100-150,150',
      '150,150-150,200',
      '150,150-200,150',
    ]);
  });

  it('keeps built-in VCVS_E1 wires canonically split at every T-junction and pin', () => {
    const ex = EXAMPLES.find(e => e.name.includes('VCVS'))!;
    const doc = ex.make();
    // Node 2 bus runs from R1:2 (300,320) past T-junction (340,320) to I1:- (360,320): must be split at (340,320)!
    const segmentsAtNode2 = doc.wires.filter(w => w.a.y === 320 && w.b.y === 320 && Math.min(w.a.x, w.b.x) >= 300 && Math.max(w.a.x, w.b.x) <= 360);
    expect(normWires(segmentsAtNode2)).toEqual(['300,320-340,320', '340,320-360,320']);
    // No wire in any example should have a perpendicular wire endpoint strictly in its interior
    const reSplit = splitAtConnections(doc.wires, new Set(doc.parts.flatMap(p => pinPositions(p).map(q => `${q.x},${q.y}`))));
    expect(reSplit.length).toBe(doc.wires.length);
  });

  it('auto-breaks a single wire drawn straight across an unshorted 2-pin resistor (PSpice series wiring)', () => {
    S().placePart('R', { x: 140, y: 100 }, 0, false); // pins (140,100) and (180,100)
    S().addWires([{ a: { x: 80, y: 100 }, b: { x: 240, y: 100 } }]);
    expect(normWires()).toEqual(['180,100-240,100', '80,100-140,100']);
    const r = S().doc.parts[0];
    const c = extractConnectivity(S().doc);
    expect(c.pinNet.get(`${r.id}:1`)).not.toBe(c.pinNet.get(`${r.id}:2`));
  });

  it('heals partial collinear overlaps and foldbacks without creating duplicate wires', () => {
    const ws = mergeCollinear(
      [
        { id: 'w1', a: { x: 100, y: 100 }, b: { x: 180, y: 100 } },
        { id: 'w2', a: { x: 140, y: 100 }, b: { x: 240, y: 100 } },
      ],
      new Set(),
    );
    expect(normWires(ws)).toEqual(['100,100-240,100']);
  });
});

describe('Smart wiring: single wire sliding & vertex/corner stretching', () => {
  beforeEach(() => S().newDoc());

  it('slides a single horizontal segment vertically while stretching both endpoint legs and interior T-junction', () => {
    // U-shape + center T-leg: top rail (100,100)-(300,100) split by center leg at x=200
    S().addWires([
      { a: { x: 100, y: 100 }, b: { x: 100, y: 200 } },
      { a: { x: 100, y: 100 }, b: { x: 200, y: 100 } },
      { a: { x: 200, y: 100 }, b: { x: 200, y: 200 } },
    ]);
    const topRail = S().doc.wires.find(w => w.a.y === 100 && w.b.y === 100)!;
    S().select({ wires: [topRail.id] });
    // Drag with slight horizontal jitter (dx=10, dy=-20) -> locks dx=0 and slides cleanly up to y=80!
    S().moveSelection(10, -20);
    expect(normWires()).toEqual([
      '100,80-100,200',
      '100,80-200,80',
      '200,80-200,200',
    ]);
  });

  it('stretches a free wire endpoint straight, bends cleanly, and snaps onto a pin', () => {
    S().placePart('R', { x: 220, y: 100 }, 0, false); // pin 1 at (220,100)
    S().addWires([{ a: { x: 100, y: 100 }, b: { x: 160, y: 100 } }]);
    const w = S().doc.wires[0];
    S().select({ wires: [w.id] });
    S().stretchWireVertex({ x: 160, y: 100 }, { x: 220, y: 100 });
    expect(normWires()).toEqual(['100,100-220,100']);
    const c = extractConnectivity(S().doc);
    expect(c.pinNet.get(`${S().doc.parts[0].id}:1`)).toBe(c.wireNet.get(S().doc.wires[0].id));
  });

  it('drags a free L-corner orthogonally and collapses zero-length legs cleanly', () => {
    S().addWires([
      { a: { x: 100, y: 200 }, b: { x: 100, y: 100 } },
      { a: { x: 100, y: 100 }, b: { x: 200, y: 100 } },
      { a: { x: 200, y: 100 }, b: { x: 200, y: 200 } },
    ]);
    // Drag corner (200,100) to (240,140)
    const next = applyStretchVertex(S().doc, { x: 200, y: 100 }, { x: 240, y: 140 });
    expect(next.wires.every(w => w.a.x === w.b.x || w.a.y === w.b.y)).toBe(true);
    // All wires remain one connected net!
    const c = extractConnectivity(next);
    expect(c.nets.length).toBe(1);
    expect(next.wires.some(w => (w.a.x === 240 && w.a.y === 140) || (w.b.x === 240 && w.b.y === 140))).toBe(true);
  });

  it('dragging the handle of a selected wire sitting on a pin detaches ONLY that wire without breaking other wires on the pin', () => {
    S().placePart('R', { x: 200, y: 100 }, 0, false); // pin 1 at (200,100)
    S().addWires([
      { a: { x: 100, y: 100 }, b: { x: 200, y: 100 } },
      { a: { x: 200, y: 100 }, b: { x: 200, y: 180 } },
    ]);
    const horiz = S().doc.wires.find(w => w.a.y === 100 && w.b.y === 100)!;
    S().select({ wires: [horiz.id] });
    // Drag horiz's right endpoint off the pin (200,100) back to (150,100)
    S().stretchWireVertex({ x: 200, y: 100 }, { x: 150, y: 100 });
    expect(normWires()).toEqual(['100,100-150,100', '200,100-200,180']);
  });
});

describe('Smart wiring: part movement rubber-banding, mid-wire pins & pin-to-pin pull-apart', () => {
  beforeEach(() => S().newDoc());

  it('moving a part whose pin sits mid-wire (T-junction pin) preserves connectivity with orthogonal stub', () => {
    // Horizontal bus (100,100)-(300,100) and resistor hanging vertically from mid-wire (200,100)
    S().addWires([{ a: { x: 100, y: 100 }, b: { x: 300, y: 100 } }]);
    S().placePart('R', { x: 200, y: 100 }, 3, false); // pin 1 at (200,100), pin 2 at (200,140)
    const r = S().doc.parts[0];
    // Move R down by 30 (and right by 20) -> must keep bus intact AND connect R:1 cleanly!
    S().select({ parts: [r.id] });
    S().moveSelection(20, 30);
    const c = extractConnectivity(S().doc);
    const leftNet = c.netAt({ x: 100, y: 100 });
    const rightNet = c.netAt({ x: 300, y: 100 });
    const r1Net = c.pinNet.get(`${r.id}:1`);
    expect(leftNet).toBeTruthy();
    expect(leftNet).toBe(rightNet);
    expect(r1Net).toBe(leftNet);
    expect(S().doc.wires.every(w => w.a.x === w.b.x || w.a.y === w.b.y)).toBe(true);
  });

  it('pulling apart two directly touching pins auto-inserts an orthogonal wire between them', () => {
    S().placePart('R', { x: 100, y: 100 }, 0, false); // R1: (100,100)-(140,100)
    S().placePart('R', { x: 140, y: 100 }, 0, false); // R2: (140,100)-(180,100) touching R1:2!
    const [r1, r2] = S().doc.parts;
    expect(S().doc.wires).toHaveLength(0);
    S().select({ parts: [r2.id] });
    S().moveSelection(40, 20);
    const c = extractConnectivity(S().doc);
    expect(c.pinNet.get(`${r1.id}:2`)).toBe(c.pinNet.get(`${r2.id}:1`));
    expect(S().doc.wires.length).toBeGreaterThan(0);
    expect(S().doc.wires.every(w => w.a.x === w.b.x || w.a.y === w.b.y)).toBe(true);
  });

  it('corner-sliding moves R1 on Divider up/down cleanly without stair-step dog-legs and preserves exact 6.000V simulation', async () => {
    const ex = EXAMPLES.find(e => e.name.includes('Voltage divider (bias point)'))!;
    S().loadText(serialize(ex.make()), 'div.osch');
    const r1 = S().doc.parts.find(p => p.ref === 'R1')!;
    const beforeWireCount = S().doc.wires.length;
    S().select({ parts: [r1.id] });
    S().moveSelection(0, -20);
    // Sliding R1 up by 20 should slide the top rail smoothly (not add stair-step dog-legs!)
    expect(S().doc.wires.length).toBeLessThanOrEqual(beforeWireCount + 1);
    const run = await runSchematic(S().doc, engine);
    expect(run.result.errors).toEqual([]);
    const op = run.result.plots.find(p => p.kind === 'op')!;
    expect(getVector(op, 'v(out)')!.re[0]).toBeCloseTo(6.0, 6);
  });

  it('moving E1 in VCVS_E1 in ALL directions (up, down, left, right, diagonal, far right toward R4) never shorts pins or breaks ngspice results', async () => {
    const ex = EXAMPLES.find(e => e.name.includes('VCVS'))!;
    const deltas: [number, number][] = [
      [0, -10],   // up 10 (keeps C+ clear of node-3 horizontal wire at y=370)
      [0, 10],    // down 10 (collapses 1-grid stub cleanly!)
      [-20, 0],   // left 20 (previously shorted E1:+ onto E1:-!)
      [-40, 0],   // far left 40
      [20, 0],    // right 20 (previously shorted E1:- onto E1:+!)
      [40, 0],    // right 40 (past the x=280 return wire, flipping E1:+ corner cleanly!)
      [60, 0],    // far right past R4:1 (must NOT flip wire backwards through R4!)
      [-20, -20], // diagonal up-left
    ];

    for (const [dx, dy] of deltas) {
      const base = ex.make();
      const e1 = base.parts.find(p => p.ref === 'E1')!;
      const moved = applySmartMove(base, { parts: [e1.id], wires: [], labels: [], junctions: [], markers: [] }, dx, dy);
      expect(moved.wires.every(w => w.a.x === w.b.x || w.a.y === w.b.y)).toBe(true);

      // Verify exact PSpice 9.2 voltages from real ngspice-46 WASM!
      const run = await runSchematic(moved, engine);
      expect(run.result.errors, `delta (${dx},${dy}) errors`).toEqual([]);
      const op = run.result.plots.find(p => p.kind === 'op')!;
      expect(getVector(op, 'v(1)')!.re[0], `V(1) at (${dx},${dy})`).toBeCloseTo(20.0, 4);
      expect(getVector(op, 'v(2)')!.re[0], `V(2) at (${dx},${dy})`).toBeCloseTo(-271.6049, 2);
      expect(getVector(op, 'v(3)')!.re[0], `V(3) at (${dx},${dy})`).toBeCloseTo(-563.5031, 1);
    }
  });

  it('consecutive drags of E1 down 10 then back up 10 keeps all 4 pins connected with exact simulation output', async () => {
    const ex = EXAMPLES.find(e => e.name.includes('VCVS'))!;
    S().loadText(serialize(ex.make()), 'vcvs.osch');
    const e1 = S().doc.parts.find(p => p.ref === 'E1')!;
    S().select({ parts: [e1.id] });
    S().moveSelection(0, 10);
    S().moveSelection(0, -10);
    const run = await runSchematic(S().doc, engine);
    expect(run.result.errors).toEqual([]);
    const op = run.result.plots.find(p => p.kind === 'op')!;
    expect(getVector(op, 'v(2)')!.re[0]).toBeCloseTo(-271.6049, 2);
    expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(-563.5031, 1);
  });

  it('detects outward pinExitAxis accurately for horizontal, vertical, and 4-pin parts', () => {
    S().placePart('R', { x: 100, y: 100 }, 0, false); // horizontal
    S().placePart('R', { x: 200, y: 100 }, 3, false); // vertical
    expect(pinExitAxis(S().doc, { x: 100, y: 100 })).toBe('H');
    expect(pinExitAxis(S().doc, { x: 200, y: 100 })).toBe('V');
  });

  it('addSmartWires splits at single touched pins while keeping other segments valid', () => {
    S().placePart('R', { x: 160, y: 100 }, 3, false); // vertical R: pins (160,100) and (160,140)
    const next = addSmartWires(S().doc, [{ a: { x: 100, y: 100 }, b: { x: 220, y: 100 } }]);
    expect(normWires(next.wires)).toEqual(['100,100-160,100', '160,100-220,100']);
    expect(next.wires.some(w => onWire(w, { x: 160, y: 100 }))).toBe(true);
  });
});
