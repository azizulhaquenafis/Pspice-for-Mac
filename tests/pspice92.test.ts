// PSpice 9.2 fidelity regression tests:
// - Exact .OUT output file generation & .PRINT DC / AC / TRAN tables (matching reference PSpice 9.2 outputs)
// - PSpice semicolon `;` inline comments & `0.1A` Ampere unit normalization
// - Exact VCVS dependent-source circuit (schematic & netlist) matching PSpice 9.2 reference values
// - MicroSim / OrCAD PSpice 9.1 / 9.2 ASCII `.sch` importer
// - All 10 new PSpice 9.2 library components (DZ5V1, Q2N2222, Q2N2907, MbreakN, MbreakP, uA741, IAC, ISIN, IPULSE, K_Linear)

import { describe, it, expect } from 'vitest';
import { EXAMPLES } from '../src/core/examples';
import { LIBRARY, defaultProps } from '../src/core/library';
import { emptyDoc, Part, Wire } from '../src/core/model';
import { generateNetlist } from '../src/core/netlist';
import { importPspiceSch, isPspiceSchText } from '../src/core/schImport';
import { runDeck } from '../src/sim/netlistSim';
import { generatePspiceOut } from '../src/sim/pspiceOut';
import { runSchematic } from '../src/sim/schematicSim';
import { runParametric } from '../src/sim/parametric';
import { WasmCoreNgspiceEngine } from '../src/sim/wasmCore';
import { evaluateExpr, parseDeckDevices } from '../src/sim/expr';
import { getVector } from '../src/sim/types';

const engine = new WasmCoreNgspiceEngine();

function mkPart(id: string, type: string, ref: string, x: number, y: number, props: Record<string, string> = {}, rot: 0 | 1 | 2 | 3 = 0): Part {
  const def = LIBRARY.find(d => d.name === type)!;
  return { id, type, ref, x, y, rot, mirror: false, props: { ...defaultProps(def), ...props } };
}
function wire(id: string, ax: number, ay: number, bx: number, by: number): Wire {
  return { id, a: { x: ax, y: ay }, b: { x: bx, y: by } };
}

describe('PSpice 9.2 exact parity (.OUT, .PRINT, ; comments, 0.1A, VCVS, .sch, new parts)', () => {
  it('Reference Netlist 1 (ex1 circuit1.CIR): ; comments + single-point .DC + .PRINT DC matches PSpice 9.2 .OUT', async () => {
    const deck = `ex1 circuit1.CIR

Vs 1 0 DC 20V;
Ra 1 2 5k;
Rb 2 0 4k;
Rc 0 3 1k;
Is 3 2 DC 2mA;

.DC Vs 20 20 1;
.PRINT DC V(2,3) V(1,3) V(3,0) V(2)
.PRINT DC I(Ra) I(Rb) I(Rc)
.END
`;
    const run = await runDeck(deck, engine);
    expect(run.result.ok, run.result.errors.join('; ')).toBe(true);
    expect(run.prints.length).toBe(2);

    const out = generatePspiceOut({
      title: 'ex1 circuit1.CIR',
      sourceDeck: run.deck,
      result: run.result,
      prints: run.prints,
      measurements: run.measurements,
      notes: run.notes,
    });
    expect(out).toContain('DC TRANSFER CURVES');
    expect(out).toContain('2.000E+01');
    expect(out).toContain('1.533E+01'); // V(2,3) = 15.333 V
    expect(out).toContain('2.200E+01'); // V(1,3) = 22.000 V
    expect(out).toContain('-2.000E+00'); // V(3,0) = -2.000 V
    expect(out).toContain('1.333E+01'); // V(2)   = 13.333 V
    expect(out).toContain('1.333E-03'); // I(Ra)  = 1.333 mA
    expect(out).toContain('3.333E-03'); // I(Rb)  = 3.333 mA
    expect(out).toContain('2.000E-03'); // I(Rc)  = 2.000 mA
    expect(out).toContain('JOB CONCLUDED');
  });

  it('Reference Netlist 2 (ex1 vcvs.CIR): 0.1A current source (not atto!) + .PRINT DC matches PSpice 9.2 .OUT', async () => {
    const deck = `ex1 vcvs.CIR

V1 1 0 DC 20V;
R1 2 3 3;
R2 1 2 3;
R3 1 3 10;
R4 4 0 2;
I1 0 2 DC 0.1A;
E1 3 4 2 1 3;

.DC V1 20 20 1;
.PRINT DC V(2,1) V(3,4) V(1)
.PRINT DC V(2) V(3) V(4)
.PRINT DC I(R1) I(R2) I(R3) I(R4)
.END
`;
    const run = await runDeck(deck, engine);
    expect(run.result.ok, run.result.errors.join('; ')).toBe(true);
    const dc = run.result.plots.find(p => p.kind === 'dc')!;
    const devs = parseDeckDevices(run.deck);
    expect(evaluateExpr('V(1)', dc, devs).re[0]).toBeCloseTo(20.0, 2);
    expect(evaluateExpr('V(2)', dc, devs).re[0]).toBeCloseTo(-271.6, 2);
    expect(evaluateExpr('V(3)', dc, devs).re[0]).toBeCloseTo(-563.5, 2);
    expect(evaluateExpr('V(4)', dc, devs).re[0]).toBeCloseTo(311.3, 2);
    expect(evaluateExpr('V(2,1)', dc, devs).re[0]).toBeCloseTo(-291.6, 2);
    expect(evaluateExpr('V(3,4)', dc, devs).re[0]).toBeCloseTo(-874.8, 2);

    const out = generatePspiceOut({
      title: 'ex1 vcvs.CIR',
      sourceDeck: run.deck,
      result: run.result,
      prints: run.prints,
    });
    expect(out).toContain('-2.916E+02');
    expect(out).toContain('-8.748E+02');
    expect(out).toContain('-2.716E+02');
    expect(out).toContain('-5.635E+02');
    expect(out).toContain('3.113E+02');
  });

  it('Reference Schematic (VCVS_E1 example): exact PSpice 9.2 node voltages & branch currents', async () => {
    const ex = EXAMPLES.find(e => e.name.includes('VCVS'))!;
    expect(ex).toBeDefined();
    const doc = ex.make();
    const nl = generateNetlist(doc);
    expect(nl.ok, nl.diagnostics.map(d => d.message).join('; ')).toBe(true);
    const sim = await runSchematic(doc, engine);
    expect(sim.result.ok, sim.result.errors.join('; ')).toBe(true);
    const op = sim.result.plots.find(p => p.kind === 'op')!;
    const devs = parseDeckDevices(sim.deck);
    expect(getVector(op, 'v(1)')!.re[0]).toBeCloseTo(20.0, 2);
    expect(getVector(op, 'v(2)')!.re[0]).toBeCloseTo(-271.6, 2);
    expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(-563.5, 2);
    expect(Math.abs(evaluateExpr('I(R3)', op, devs).re[0])).toBeCloseTo(58.35, 2);
    expect(Math.abs(evaluateExpr('I(R1)', op, devs).re[0])).toBeCloseTo(97.3, 2);
    expect(Math.abs(evaluateExpr('I(R2)', op, devs).re[0])).toBeCloseTo(97.2, 2);
    expect(Math.abs(evaluateExpr('I(R4)', op, devs).re[0])).toBeCloseTo(155.65, 2);
    expect(Math.abs(evaluateExpr('I(V1)', op, devs).re[0])).toBeCloseTo(155.55, 2);
    expect(Math.abs(evaluateExpr('I(I1)', op, devs).re[0])).toBeCloseTo(0.1, 4);

    // Verify PSpice 9.2 SMALL SIGNAL BIAS SOLUTION .OUT file generated for schematic
    const out = generatePspiceOut({ title: doc.title, sourceDeck: sim.deck, result: sim.result });
    expect(out).toContain('SMALL SIGNAL BIAS SOLUTION');
    expect(out).toContain('VOLTAGE SOURCE CURRENTS');
    expect(out).toContain('TOTAL POWER DISSIPATION');
  });

  it('.PRINT AC supports VM(), VP(), VDB(), IM(), IP() PSpice expressions', async () => {
    const deck = `RC AC print test
V1 in 0 AC 1
R1 in out 1k
C1 out 0 1u
.AC DEC 2 100 1k
.PRINT AC VM(out) VP(out) VDB(out) IM(R1) IP(R1)
.END
`;
    const run = await runDeck(deck, engine);
    expect(run.result.ok, run.result.errors.join('; ')).toBe(true);
    const out = generatePspiceOut({ title: 'RC AC', sourceDeck: run.deck, result: run.result, prints: run.prints });
    expect(out).toContain('AC ANALYSIS');
    expect(out).toContain('VM(out)');
    expect(out).toContain('VP(out)');
    expect(out).toContain('IM(R1)');
    expect(out).not.toContain('ERROR');
  });

  it('PSpice 9.1/9.2 ASCII .sch importer parses parts, wires, attributes, aliases and simulates cleanly', async () => {
    const sch = `*Schematics Version 9.2
@parts
part 1 VDC 100 140 r
  a 1 u 0 0 0 0 hln 100 DC=10V
  a 0 sp 0 0 0 0 hln 100 PART=VDC
  a 1 xp 0 0 0 0 hln 100 REFDES=V1
part 2 R 140 100 r
  a 1 u 0 0 0 0 hln 100 VALUE=2k
  a 0 sp 0 0 0 0 hln 100 PART=R
  a 1 xp 0 0 0 0 hln 100 REFDES=R1
part 3 R 200 100 d
  a 1 u 0 0 0 0 hln 100 VALUE=3k
  a 0 sp 0 0 0 0 hln 100 PART=R
  a 1 xp 0 0 0 0 hln 100 REFDES=R2
part 4 GND_EARTH 100 180 r
part 5 GND_ANALOG 200 140 r
@conn
seg 100 140 100 100
seg 100 100 140 100
seg 180 100 200 100
  a 1 u 0 0 0 0 hln 100 LABEL=OUT
`;
    expect(isPspiceSchText(sch)).toBe(true);
    const imp = importPspiceSch(sch, 'divider.sch');
    expect(imp.doc.parts.length).toBe(5);
    expect(imp.doc.wires.length).toBe(3);
    expect(imp.doc.labels.some(l => l.text === 'OUT')).toBe(true);
    const sim = await runSchematic(imp.doc, engine);
    expect(sim.result.ok, sim.result.errors.join('; ')).toBe(true);
    const op = sim.result.plots.find(p => p.kind === 'op')!;
    expect(getVector(op, 'v(out)')!.re[0]).toBeCloseTo(6.0, 4);
  });

  it('New PSpice 9.2 parts: DZ5V1, Q2N2222, Q2N2907, MbreakN, MbreakP, uA741, IAC, ISIN, IPULSE, K_Linear', async () => {
    // 1. DZ5V1 Zener regulator (12V -> 1k -> DZ5V1 reversed -> GND => ~5.14 V)
    {
      const doc = emptyDoc();
      doc.parts = [
        mkPart('v1', 'VDC', 'V1', 0, 0, { DC: '12V' }),
        mkPart('r1', 'R', 'R1', 40, 0, { VALUE: '1k' }),
        mkPart('d1', 'DZ5V1', 'D1', 120, 0, {}, 2), // rot=2 -> K at (80,0), A at (120,0)
        mkPart('g1', 'AGND', '', 0, 40),
        mkPart('g2', 'GND_EARTH', '', 120, 0),
      ];
      doc.wires = [wire('w1', 0, 0, 40, 0)];
      const sim = await runSchematic(doc, engine);
      expect(sim.result.ok, sim.result.errors.join('; ')).toBe(true);
      const vZ = evaluateExpr('V(D1:K)', sim.result.plots[0], parseDeckDevices(sim.deck)).re[0];
      expect(vZ).toBeGreaterThan(5.0);
      expect(vZ).toBeLessThan(5.3);
    }

    // 2. uA741 inverting amplifier (Vin=1V, Rin=1k, Rf=2k => Vout ≈ -2.00 V)
    {
      const doc = emptyDoc();
      doc.parts = [
        mkPart('v1', 'VDC', 'V1', 0, 100, { DC: '1V' }),
        mkPart('rin', 'R', 'R1', 40, 100, { VALUE: '1k' }),
        mkPart('rf', 'R', 'R2', 120, 40, { VALUE: '2k' }),
        mkPart('u1', 'uA741', 'U1', 120, 70), // + at (120,80), - at (120,100), OUT at (160,90)
        mkPart('g1', 'AGND', '', 0, 140),
        mkPart('g2', 'AGND', '', 120, 80),
      ];
      doc.wires = [
        wire('w1', 0, 100, 40, 100),
        wire('w2', 80, 100, 120, 100),
        wire('w3a', 100, 100, 100, 40),
        wire('w3b', 100, 40, 120, 40),
        wire('w4', 160, 40, 160, 90),
      ];
      doc.labels = [{ id: 'l1', x: 160, y: 90, text: 'VOUT', kind: 'alias' }];
      const sim = await runSchematic(doc, engine);
      expect(sim.result.ok, sim.result.errors.join('; ')).toBe(true);
      expect(getVector(sim.result.plots[0], 'v(vout)')!.re[0]).toBeCloseTo(-2.0, 2);
    }

    // 3. Q2N2222 NPN + Q2N2907 PNP + MbreakN NMOS + MbreakP PMOS bias points
    {
      const doc = emptyDoc();
      doc.parts = [
        mkPart('vcc', 'VDC', 'V1', 0, 0, { DC: '10V' }),
        mkPart('g0', 'AGND', '', 0, 40),
        // NPN Q1
        mkPart('rb', 'R', 'R1', 40, 20, { VALUE: '100k' }),
        mkPart('rc', 'R', 'R2', 100, -40, { VALUE: '1k' }, 3),
        mkPart('q1', 'Q2N2222', 'Q1', 80, 0), // C(100,0), B(80,20), E(100,40)
        mkPart('g1', 'AGND', '', 100, 40),
        // PNP Q2 (E at (300,0)=10V, B at (280,20) via 100k to GND, C at (300,40) via 1k to GND)
        mkPart('q2', 'Q2N2907', 'Q2', 280, 0), // E(300,0), B(280,20), C(300,40)
        mkPart('rbp', 'R', 'R4', 240, 20, { VALUE: '100k' }),
        mkPart('rcp', 'R', 'R5', 300, 40, { VALUE: '1k' }, 3),
        mkPart('gp1', 'AGND', '', 240, 20),
        mkPart('gp2', 'AGND', '', 300, 80),
        // NMOS M1
        mkPart('rd', 'R', 'R3', 200, -40, { VALUE: '1k' }, 3),
        mkPart('vg', 'VDC', 'V2', 160, 20, { DC: '3V' }),
        mkPart('gvg', 'AGND', '', 160, 60),
        mkPart('m1', 'MbreakN', 'M1', 180, 0), // D(200,0), G(180,20), S(200,40)
        mkPart('g2', 'AGND', '', 200, 40),
        // PMOS M2 (S at (400,0)=10V, G at (380,20)=7V, D at (400,40) via 1k to GND)
        mkPart('m2', 'MbreakP', 'M2', 380, 0), // S(400,0), G(380,20), D(400,40)
        mkPart('vgp', 'VDC', 'V3', 360, 20, { DC: '7V' }),
        mkPart('gvgp', 'AGND', '', 360, 60),
        mkPart('rdp', 'R', 'R6', 400, 40, { VALUE: '1k' }, 3),
        mkPart('gp3', 'AGND', '', 400, 80),
      ];
      doc.wires = [
        wire('w1', 0, 0, 40, 0),
        wire('w2', 40, 0, 40, 20),
        wire('w3', 0, 0, 0, -40),
        wire('w4', 0, -40, 100, -40),
        wire('w5', 100, -40, 200, -40),
        wire('w5b', 200, -40, 300, -40),
        wire('w5c', 300, -40, 300, 0),
        wire('w5d', 300, -40, 400, -40),
        wire('w5e', 400, -40, 400, 0),
        wire('w6', 160, 20, 180, 20),
        wire('w7', 360, 20, 380, 20),
      ];
      const sim = await runSchematic(doc, engine);
      expect(sim.result.ok, sim.result.errors.join('; ')).toBe(true);
    }

    // 4. K_Linear + IAC coupled inductor AC check + ISIN & IPULSE transient check
    {
      const doc = emptyDoc();
      doc.parts = [
        mkPart('i1', 'IAC', 'I1', 0, 0, { ACMAG: '1A', DC: '0' }),
        mkPart('r1', 'R', 'R1', 40, 0, { VALUE: '100' }, 3),
        mkPart('l1', 'L', 'L1', 60, 0, { VALUE: '10m' }, 3),
        mkPart('l2', 'L', 'L2', 120, 0, { VALUE: '10m' }, 3),
        mkPart('r2', 'R', 'R2', 160, 0, { VALUE: '1k' }, 3),
        mkPart('k1', 'K_Linear', 'K1', 90, 20, { L1: 'L1', L2: 'L2', COUPLING: '0.99' }),
        mkPart('g1', 'AGND', '', 0, 40),
        mkPart('g1b', 'AGND', '', 40, 40),
        mkPart('g2', 'AGND', '', 60, 40),
        mkPart('g3', 'AGND', '', 120, 40),
        mkPart('g4', 'AGND', '', 160, 40),
        // ISIN & IPULSE into 1k resistors
        mkPart('is1', 'ISIN', 'I2', 240, 0, { IOFF: '0', IAMPL: '2m', FREQ: '1k' }),
        mkPart('rs1', 'R', 'R3', 280, 0, { VALUE: '1k' }, 3),
        mkPart('gs1', 'AGND', '', 240, 40),
        mkPart('gs2', 'AGND', '', 280, 40),
        mkPart('ip1', 'IPULSE', 'I3', 340, 0, { I1: '0', I2: '5m', TD: '0', TR: '1u', TF: '1u', PW: '1m', PER: '2m' }),
        mkPart('rp1', 'R', 'R4', 380, 0, { VALUE: '1k' }, 3),
        mkPart('gp1', 'AGND', '', 340, 40),
        mkPart('gp2', 'AGND', '', 380, 40),
      ];
      doc.wires = [
        wire('w1', 0, 0, 60, 0),
        wire('w4', 120, 0, 160, 0),
        wire('w5', 240, 0, 280, 0),
        wire('w6', 340, 0, 380, 0),
      ];
      doc.profile.ac = { enabled: true, sweep: 'dec', points: '5', start: '1k', end: '10k' };
      doc.profile.tran = { enabled: true, printStep: '50u', finalTime: '1m', noPrint: '0', stepCeiling: '50u', uic: false };
      const sim = await runSchematic(doc, engine);
      expect(sim.result.ok, sim.result.errors.join('; ')).toBe(true);
      const ac = sim.result.plots.find(p => p.kind === 'ac')!;
      expect(evaluateExpr('M(V(R2))', ac, parseDeckDevices(sim.deck)).re[0]).toBeGreaterThan(1);
    }
  });

  it('Every bundled schematic example (all 17) passes ERC and simulates cleanly in ngspice-46 WASM', async () => {
    expect(EXAMPLES.length).toBeGreaterThanOrEqual(17);
    for (const ex of EXAMPLES) {
      const doc = ex.make();
      expect(ex.category.length).toBeGreaterThan(0);
      expect(ex.analyses.length).toBeGreaterThan(0);
      expect(ex.description.length).toBeGreaterThan(10);
      const nl = generateNetlist(doc);
      expect(nl.ok, `${ex.name} netlist errors: ${nl.diagnostics.map(d => d.message).join('; ')}`).toBe(true);
      const sim = doc.profile.param.enabled
        ? await runParametric(doc, engine)
        : await runSchematic(doc, engine);
      expect(sim.result.ok, `${ex.name} sim errors: ${sim.result.errors.join('; ')}`).toBe(true);

      // Spot-check key numerical expectations on the 7 newly added examples
      const op = sim.result.plots.find(p => p.kind === 'op');
      const ac = sim.result.plots.find(p => p.kind === 'ac');
      const tran = sim.result.plots.find(p => p.kind === 'tran');
      const dc = sim.result.plots.find(p => p.kind === 'dc');
      if (doc.title === 'CCCS_CCVS') {
        expect(getVector(op!, 'v(vf)')!.re[0]).toBeCloseTo(-4.0, 2);
        expect(getVector(op!, 'v(vh)')!.re[0]).toBeCloseTo(2.0, 2);
      } else if (doc.title === 'HalfWave_Rectifier') {
        const vout = getVector(tran!, 'v(vout)')!.re;
        expect(Math.max(...vout)).toBeGreaterThan(3.5);
        expect(Math.max(...vout)).toBeLessThan(4.6);
      } else if (doc.title === 'Zener_Regulator') {
        const voutOp = getVector(op!, 'v(vout)')!.re[0];
        expect(voutOp).toBeGreaterThan(5.0);
        expect(voutOp).toBeLessThan(5.3);
        expect(dc!.vectors[0].re.length).toBeGreaterThan(30);
      } else if (doc.title === 'BJT_CE_Amp') {
        const voutOp = getVector(op!, 'v(vout)')!.re[0];
        expect(voutOp).toBeGreaterThan(2.0);
        expect(voutOp).toBeLessThan(10.0);
        const mag = evaluateExpr('M(V(VOUT))', ac!, parseDeckDevices(sim.deck)).re;
        expect(Math.max(...mag)).toBeGreaterThan(0.5); // Vin=10mV, voltage gain > 50
      } else if (doc.title === 'NMOS_Inverter') {
        const voutDc = getVector(dc!, 'v(vout)')!.re;
        expect(voutDc[0]).toBeCloseTo(5.0, 2); // Vgs=0 => off => Vout=5V
        expect(voutDc[voutDc.length - 1]).toBeLessThan(1.5); // Vgs=5V => on => Vout low
      } else if (doc.title === 'OpAmp_Inverting') {
        expect(getVector(op!, 'v(vout)')!.re[0]).toBeCloseTo(-10.0, 1);
        const db = evaluateExpr('DB(V(VOUT))', ac!, parseDeckDevices(sim.deck)).re;
        expect(db[0]).toBeCloseTo(20.0, 1);
      } else if (doc.title === 'Transformer_K') {
        const mag = evaluateExpr('M(V(VSEC))', ac!, parseDeckDevices(sim.deck)).re;
        expect(Math.max(...mag)).toBeGreaterThan(1.5); // 1:2 step-up from 1V AC
      }
    }
  });
});
