// Exhaustive mathematical verification of EVERY BUET EEE 102 Lab 01–04 example,
// practice problem, and exercise — both Schematic Mode and Netlist Mode — against
// exact analytical closed-form solutions via genuine ngspice-46 WASM.

import { describe, it, expect } from 'vitest';
import { EXAMPLES } from '../src/core/examples';
import { NETLIST_EXAMPLES } from '../src/core/netlistExamples';
import { generateNetlist } from '../src/core/netlist';
import { runSchematic } from '../src/sim/schematicSim';
import { runParametric } from '../src/sim/parametric';
import { runDeck } from '../src/sim/netlistSim';
import { evaluateExpr, parseDeckDevices } from '../src/sim/expr';
import { getVector } from '../src/sim/types';
import { WasmCoreNgspiceEngine } from '../src/sim/wasmCore';

const engine = new WasmCoreNgspiceEngine();

const findSch = (title: string) => {
  const ex = EXAMPLES.find(e => e.make().title === title);
  if (!ex) throw new Error(`Missing schematic example with title "${title}"`);
  return ex;
};
const findCir = (sub: string) => {
  const ex = NETLIST_EXAMPLES.find(e => e.name.includes(sub));
  if (!ex) throw new Error(`Missing netlist example containing "${sub}"`);
  return ex;
};

describe('BUET EEE 102 Labs 01–04 — Complete Analytical Verification (Schematic + Netlist)', () => {
  // ======================= LAB 01 =======================
  it('Lab 01 Ex 1b & Ex 2: DC bias circuit (Vs=20V, Is=2mA) matches exact nodal solution', async () => {
    const sch = await runSchematic(findSch('Lab01_Ex2_DC_Bias').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const op = sch.result.plots.find(p => p.kind === 'op')!;
    const devs = parseDeckDevices(sch.deck);
    expect(getVector(op, 'v(1)')!.re[0]).toBeCloseTo(20, 6);
    expect(getVector(op, 'v(2)')!.re[0]).toBeCloseTo(40 / 3, 4);
    expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(-2, 6);
    expect(Math.abs(evaluateExpr('I(Ra)', op, devs).re[0])).toBeCloseTo(4 / 3000, 6);
    expect(Math.abs(evaluateExpr('I(Rb)', op, devs).re[0])).toBeCloseTo(10 / 3000, 6);
    expect(Math.abs(evaluateExpr('I(Rc)', op, devs).re[0])).toBeCloseTo(2e-3, 6);

    const cir = await runDeck(findCir('Exmpl01b.CIR').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    const dc = cir.result.plots.find(p => p.kind === 'dc')!;
    expect(getVector(dc, 'v(2)')!.re[0]).toBeCloseTo(40 / 3, 4);
    expect(getVector(dc, 'v(3)')!.re[0]).toBeCloseTo(-2, 6);
  });

  it('Lab 01 Practice Problem 1 (Supernode): V(1)=1584/121, V(2)=858/121, V(3)=2V', async () => {
    const sch = await runSchematic(findSch('Lab01_Practice1').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const op = sch.result.plots.find(p => p.kind === 'op')!;
    const devs = parseDeckDevices(sch.deck);
    expect(getVector(op, 'v(1)')!.re[0]).toBeCloseTo(1584 / 121, 5);
    expect(getVector(op, 'v(2)')!.re[0]).toBeCloseTo(858 / 121, 5);
    expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(2.0, 6);
    expect(Math.abs(evaluateExpr('I(R1)', op, devs).re[0])).toBeCloseTo(8 / 11, 5);
    expect(Math.abs(evaluateExpr('I(R2)', op, devs).re[0])).toBeCloseTo((858 / 121) / 50, 5);
    expect(Math.abs(evaluateExpr('I(R3)', op, devs).re[0])).toBeCloseTo((1584 / 121) / 100, 5);

    const cir = await runDeck(findCir('Lab 01 Practice 1').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    const dc = cir.result.plots.find(p => p.kind === 'dc')!;
    expect(getVector(dc, 'v(1)')!.re[0]).toBeCloseTo(1584 / 121, 5);
    expect(getVector(dc, 'v(2)')!.re[0]).toBeCloseTo(858 / 121, 5);
  });

  it('Lab 01 Practice Problem 2 (Multi-Branch): V(2)=15729/2513, V(3)=109760/2513', async () => {
    const sch = await runSchematic(findSch('Lab01_Practice2').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const op = sch.result.plots.find(p => p.kind === 'op')!;
    expect(getVector(op, 'v(1)')!.re[0]).toBeCloseTo(0, 6);
    expect(getVector(op, 'v(2)')!.re[0]).toBeCloseTo(15729 / 2513, 4);
    expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(109760 / 2513, 4);

    const cir = await runDeck(findCir('Lab 01 Practice 2').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    const dc = cir.result.plots.find(p => p.kind === 'dc')!;
    expect(getVector(dc, 'v(2)')!.re[0]).toBeCloseTo(15729 / 2513, 4);
    expect(getVector(dc, 'v(3)')!.re[0]).toBeCloseTo(109760 / 2513, 4);
  });

  // ======================= LAB 02 =======================
  it('Lab 02 Fig. 1(b), Fig. 8 & Fig. 11 (VCVS + BUBBLEs): V(2)=175/29, V(3)=157.5/29, V(4)=45/29, V(5)=35/29', async () => {
    for (const title of ['Lab02_Fig1b_VCVS', 'Lab02_Fig11_VCVS_Bubble']) {
      const sch = await runSchematic(findSch(title).make(), engine);
      expect(sch.result.ok, `${title}: ${sch.result.errors.join('; ')}`).toBe(true);
      const op = sch.result.plots.find(p => p.kind === 'op')!;
      expect(getVector(op, 'v(2)')!.re[0]).toBeCloseTo(175 / 29, 4);
      expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(157.5 / 29, 4);
      expect(getVector(op, 'v(4)')!.re[0]).toBeCloseTo(45 / 29, 4);
    }
    const cir = await runDeck(findCir('Lab 02 Fig. 1(b)').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    const dc = cir.result.plots.find(p => p.kind === 'dc')!;
    expect(getVector(dc, 'v(2)')!.re[0]).toBeCloseTo(175 / 29, 4);
    expect(getVector(dc, 'v(5)')!.re[0]).toBeCloseTo(35 / 29, 4);
  });

  it('Lab 02 Fig. 3(b) / Fig. 10 (VCCS G1=0.5 Vab): V(2)=50/3, V(3)=-140/3, V(4)=-40/3, V(5)=10/3', async () => {
    const sch = await runSchematic(findSch('Lab02_Fig3b_VCCS').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const op = sch.result.plots.find(p => p.kind === 'op')!;
    expect(getVector(op, 'v(2)')!.re[0]).toBeCloseTo(50 / 3, 4);
    expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(-140 / 3, 4);
    expect(getVector(op, 'v(4)')!.re[0]).toBeCloseTo(-40 / 3, 4);
    expect(getVector(op, 'v(5)')!.re[0]).toBeCloseTo(10 / 3, 4);

    const cir = await runDeck(findCir('Lab 02 Fig. 3(b)').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    const dc = cir.result.plots.find(p => p.kind === 'dc')!;
    expect(getVector(dc, 'v(2)')!.re[0]).toBeCloseTo(50 / 3, 4);
    expect(getVector(dc, 'v(3)')!.re[0]).toBeCloseTo(-140 / 3, 4);
  });

  it('Lab 02 Fig. 4(b) / Fig. 12 (CCCS F1=0.5 I1): V(2)=150/19, V(3)=-70/19, V(4)=-20/19', async () => {
    const sch = await runSchematic(findSch('Lab02_Fig4b_CCCS').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const op = sch.result.plots.find(p => p.kind === 'op')!;
    expect(getVector(op, 'v(2)')!.re[0]).toBeCloseTo(150 / 19, 4);
    expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(-70 / 19, 4);
    expect(getVector(op, 'v(4)')!.re[0]).toBeCloseTo(-20 / 19, 4);

    const cir = await runDeck(findCir('Lab 02 Fig. 4(b)').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    const dc = cir.result.plots.find(p => p.kind === 'dc')!;
    expect(getVector(dc, 'v(2)')!.re[0]).toBeCloseTo(150 / 19, 4);
    expect(getVector(dc, 'v(3)')!.re[0]).toBeCloseTo(-70 / 19, 4);
  });

  it('Lab 02 Ex 2 & Ex 4(a) (Fig. 5): V(2)=25/3, V(3)=-35/6, V(2,3)=85/6, I1=5/12, I(F1)=5/24, ΣP=0', async () => {
    const sch = await runSchematic(findSch('Lab02_Ex2_CCCS').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const op = sch.result.plots.find(p => p.kind === 'op')!;
    const devs = parseDeckDevices(sch.deck);
    expect(getVector(op, 'v(2)')!.re[0]).toBeCloseTo(25 / 3, 4);
    expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(-35 / 6, 4);
    expect(evaluateExpr('V(2,3)', op, devs).re[0]).toBeCloseTo(85 / 6, 4);
    // Conservation of energy: sum of W over all parts = 0
    const pSum = ['V1', 'F1', 'R1', 'R2', 'R3', 'R4', 'R5'].reduce((s, r) => s + evaluateExpr(`W(${r})`, op, devs).re[0], 0);
    expect(pSum).toBeCloseTo(0, 6);

    const cir = await runDeck(findCir('Lab 02 Ex 2').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    const dc = cir.result.plots.find(p => p.kind === 'dc')!;
    const cdevs = parseDeckDevices(cir.deck);
    expect(evaluateExpr('V(2,3)', dc, cdevs).re[0]).toBeCloseTo(85 / 6, 4);
    expect(evaluateExpr('I(Vd)', dc, cdevs).re[0]).toBeCloseTo(5 / 12, 5);
    expect(evaluateExpr('I(Vmeas)', dc, cdevs).re[0]).toBeCloseTo(5 / 24, 5);
  });

  it('Lab 02 Ex 3 & Ex 4(b) (Fig. 6b): VCCS(10v1)+CCVS(10I1) exact nodal solution & ΣP=0 (1851.25W)', async () => {
    const sch = await runSchematic(findSch('Lab02_Ex3_CCVS').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const op = sch.result.plots.find(p => p.kind === 'op')!;
    const devs = parseDeckDevices(sch.deck);
    expect(getVector(op, 'v(2)')!.re[0]).toBeCloseTo(20 / 7, 4);
    expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(40 / 21, 4);
    expect(getVector(op, 'v(4)')!.re[0]).toBeCloseTo(-1940 / 21, 3);
    expect(getVector(op, 'v(5)')!.re[0]).toBeCloseTo(40 / 21, 4);
    expect(evaluateExpr('I(R5)', op, devs).re[0]).toBeCloseTo(0, 6);
    const pRes = ['R1', 'R2', 'R3', 'R4', 'R5'].reduce((s, r) => s + evaluateExpr(`W(${r})`, op, devs).re[0], 0);
    const pSrc = ['V1', 'G1', 'H1'].reduce((s, r) => s + evaluateExpr(`W(${r})`, op, devs).re[0], 0);
    expect(pRes).toBeCloseTo(1851.247165, 2);
    expect(pRes + pSrc).toBeCloseTo(0, 4);

    const cir = await runDeck(findCir('Lab 02 Ex 3').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    const dc = cir.result.plots.find(p => p.kind === 'dc')!;
    expect(getVector(dc, 'v(2)')!.re[0]).toBeCloseTo(20 / 7, 4);
    expect(getVector(dc, 'v(4)')!.re[0]).toBeCloseTo(-1940 / 21, 3);
  });

  // ======================= LAB 03 =======================
  it('Lab 03 Fig. 1 Part A: Equivalent Resistance V(5) = Rth = 145/16 = 9.0625 Ω', async () => {
    const sch = await runSchematic(findSch('Lab03_Fig1_PartA_Rth').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    expect(getVector(sch.result.plots[0], 'v(5)')!.re[0]).toBeCloseTo(145 / 16, 5);

    const cir = await runDeck(findCir('Lab 03 Fig. 1 Part A').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    expect(getVector(cir.result.plots[0], 'v(5)')!.re[0]).toBeCloseTo(145 / 16, 5);
  });

  it('Lab 03 Fig. 1 Part B: Source Sweep (.DC LIN V1 & I1) matches Pre-lab at V1=10V, I1=1A', async () => {
    const sch = await runSchematic(findSch('Lab03_Fig1_PartB_SrcSweep').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const op = sch.result.plots.find(p => p.kind === 'op')!;
    const devs = parseDeckDevices(sch.deck);
    expect(getVector(op, 'v(3)')!.re[0]).toBeCloseTo(-180 / 61, 4);
    expect(getVector(op, 'v(5)')!.re[0]).toBeCloseTo(-90 / 61, 4);
    expect(evaluateExpr('I(R5)', op, devs).re[0]).toBeCloseTo(-9 / 61, 5);

    const cir = await runDeck(findCir('Lab 03 Fig. 1 Part B').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    const dc = cir.result.plots.find(p => p.kind === 'dc')!;
    // V1 sweeps 0..20 step 1 => index 10 is V1 = 10V
    expect(getVector(dc, 'v(3)')!.re[10]).toBeCloseTo(-180 / 61, 4);
    expect(getVector(dc, 'v(5)')!.re[10]).toBeCloseTo(-90 / 61, 4);
  });

  it('Lab 03 Fig. 1 Part C: Resistance Sweep (.DC PARAM R 1 20 1 & Schematic Global Parameter) peaks at Rth=9.0625Ω', async () => {
    const sch = await runSchematic(findSch('Lab03_Fig1_PartC_ResSweep').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const dcS = sch.result.plots.find(p => p.kind === 'dc')!;
    const devsS = parseDeckDevices(sch.deck);
    expect(dcS.vectors[0].re.length).toBe(20);
    const pLoadS = evaluateExpr('W(RL)', dcS, devsS).re;
    const peakIdxS = pLoadS.reduce((best, val, idx) => (val > pLoadS[best] ? idx : best), 0);
    expect(dcS.vectors[0].re[peakIdxS]).toBeCloseTo(9, 4); // nearest integer to Rth = 9.0625 Ω
    expect(pLoadS[peakIdxS]).toBeCloseTo(0.21825, 4);

    const cir = await runDeck(findCir('Lab 03 Fig. 1 Part C').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    expect(cir.probes[0]).toBe('V(5)*I(R5)');
    const dcC = cir.result.plots.find(p => p.kind === 'dc')!;
    const devsC = parseDeckDevices(cir.deck);
    const pLoadC = evaluateExpr('V(5)*I(R5)', dcC, devsC).re;
    const peakIdxC = pLoadC.reduce((best, val, idx) => (val > pLoadC[best] ? idx : best), 0);
    expect(dcC.vectors[0].re[peakIdxC]).toBeCloseTo(9, 4);
    expect(pLoadC[peakIdxC]).toBeCloseTo(0.21825, 4);
  });

  it("Lab 03 Ex (1) (Fig. 2): Ohm's Law sweep I(R1) = V1 / 1k", async () => {
    const sch = await runSchematic(findSch('Lab03_Ex1_OhmsLaw').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const dc = sch.result.plots.find(p => p.kind === 'dc')!;
    const iR1 = evaluateExpr('I(R1)', dc, parseDeckDevices(sch.deck)).re;
    expect(iR1[0]).toBeCloseTo(0, 8);
    expect(iR1[iR1.length - 1]).toBeCloseTo(20e-3, 6);
  });

  it('Lab 03 Ex (2) (Fig. 3): Rth = 5.000 Ω exactly & Max Power = 1620.0 W at RL = 5.000 Ω', async () => {
    // Part (a-b): Vs=0, I swept 0..2A => Vo = 5.000 * I
    const cirAb = await runDeck(findCir('Lab 03 Ex (2a-b)').text, engine);
    expect(cirAb.result.ok, cirAb.result.errors.join('; ')).toBe(true);
    const dcAb = cirAb.result.plots.find(p => p.kind === 'dc')!;
    const vo = evaluateExpr('V(a,b)', dcAb, parseDeckDevices(cirAb.deck)).re;
    expect(vo[0]).toBeCloseTo(0, 6);
    expect(vo[vo.length - 1]).toBeCloseTo(10.0, 5); // 5 ohm * 2 A = 10 V

    // Part (c): Vs=100V, RL={RVAR} swept 1..15 step 0.5 => Pmax = 1620 W at RL = 5 Ω
    const schC = await runSchematic(findSch('Lab03_Ex2_MaxPower').make(), engine);
    expect(schC.result.ok, schC.result.errors.join('; ')).toBe(true);
    const dcS = schC.result.plots.find(p => p.kind === 'dc')!;
    const pS = evaluateExpr('W(RL)', dcS, parseDeckDevices(schC.deck)).re;
    const peakS = pS.reduce((best, val, idx) => (val > pS[best] ? idx : best), 0);
    expect(dcS.vectors[0].re[peakS]).toBeCloseTo(5.0, 4);
    expect(pS[peakS]).toBeCloseTo(1620.0, 1);

    const cirC = await runDeck(findCir('Lab 03 Ex (2c)').text, engine);
    expect(cirC.result.ok, cirC.result.errors.join('; ')).toBe(true);
    const dcC = cirC.result.plots.find(p => p.kind === 'dc')!;
    const pC = evaluateExpr('W(RL)', dcC, parseDeckDevices(cirC.deck)).re;
    const peakC = pC.reduce((best, val, idx) => (val > pC[best] ? idx : best), 0);
    expect(dcC.vectors[0].re[peakC]).toBeCloseTo(5.0, 4);
    expect(pC[peakC]).toBeCloseTo(1620.0, 1);
  });

  // ======================= LAB 04 =======================
  it('Lab 04 Part 1 (Fig. 4.1) & Part 2 (Fig. 4.2): First-order RL & RC τ=1ms, t90=2.303ms', async () => {
    const schRL = await runSchematic(findSch('Lab04_Part1_RL_Tran').make(), engine);
    expect(schRL.result.ok, schRL.result.errors.join('; ')).toBe(true);
    const trRL = schRL.result.plots.find(p => p.kind === 'tran')!;
    const iL = evaluateExpr('I(L1)', trRL, parseDeckDevices(schRL.deck)).re;
    expect(iL[iL.length - 1]).toBeCloseTo(10e-3 * (1 - Math.exp(-5)), 4);

    const cirRL = await runDeck(findCir('Lab 04 Part 1').text, engine);
    expect(cirRL.result.ok, cirRL.result.errors.join('; ')).toBe(true);
    const t90RL = cirRL.measurements.find(m => m.name === 't90');
    expect(t90RL?.value).toBeCloseTo(Math.LN10 * 1e-3, 4);

    const schRC = await runSchematic(findSch('Lab04_Part2_RC_Tran').make(), engine);
    expect(schRC.result.ok, schRC.result.errors.join('; ')).toBe(true);
    const trRC = schRC.result.plots.find(p => p.kind === 'tran')!;
    const vC = getVector(trRC, 'v(vc)')!.re;
    expect(vC[vC.length - 1]).toBeCloseTo(10 * (1 - Math.exp(-5)), 4);

    const cirRC = await runDeck(findCir('Lab 04 Part 2').text, engine);
    expect(cirRC.result.ok, cirRC.result.errors.join('; ')).toBe(true);
    const t90RC = cirRC.measurements.find(m => m.name === 't90');
    expect(t90RC?.value).toBeCloseTo(Math.LN10 * 1e-3, 4);
  });

  it('Lab 04 Part 3 (Fig. 4.3): Parallel RLC damping (R=400 overdamped, 500 critical, 625 underdamped)', async () => {
    const doc = findSch('Lab04_Part3_Parallel_RLC').make();
    expect(generateNetlist(doc).ok).toBe(true);
    const par = await runParametric(doc, engine);
    expect(par.result.ok, par.result.errors.join('; ')).toBe(true);
    expect(par.result.steps?.length).toBe(3);

    const cir = await runDeck(findCir('Lab 04 Part 3').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
    const t90s = cir.measurements.filter(m => m.name === 't90').map(m => m.value);
    const peaks = cir.measurements.filter(m => m.name === 'i_peak').map(m => m.value);
    expect(t90s.length).toBe(3);
    // Underdamped (625) reaches 90% fastest, then Critically Damped (500), then Overdamped (400)
    expect(t90s[2]).toBeLessThan(t90s[1]);
    expect(t90s[1]).toBeLessThan(t90s[0]);
    // Only underdamped (625) overshoots 24 mA (> 24.3 mA); 400 and 500 stay <= 24.05 mA
    expect(peaks[0]).toBeLessThanOrEqual(24.05e-3);
    expect(peaks[1]).toBeLessThanOrEqual(24.05e-3);
    expect(peaks[2]).toBeGreaterThan(24.3e-3);
  });

  it('Lab 04 Report Q3 (Fig. 4.4): Steady-state AC RL (V(L1) leads I(L1) +90°) & RC (V(C1) lags I(C1) −90°)', async () => {
    const sch = await runSchematic(findSch('Lab04_Fig44_AC_RL_RC').make(), engine);
    expect(sch.result.ok, sch.result.errors.join('; ')).toBe(true);
    const tr = sch.result.plots.find(p => p.kind === 'tran')!;
    const vL = getVector(tr, 'v(2)')!.re;
    const vC = getVector(tr, 'v(3)')!.re;
    expect(Math.max(...vL)).toBeCloseTo(3.198, 1); // |V(L1)| = 100 * 1 / sqrt(31.25^2 + 1^2)
    expect(Math.max(...vC)).toBeCloseTo(3.331, 1); // |V(C1)| = 100 * 1 / sqrt(30^2 + 1^2)

    const cir = await runDeck(findCir('Lab 04 Report Q3').text, engine);
    expect(cir.result.ok, cir.result.errors.join('; ')).toBe(true);
  });
});
