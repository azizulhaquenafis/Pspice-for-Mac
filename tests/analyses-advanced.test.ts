import { describe, expect, it } from 'vitest';
import { Builder, divider } from '../src/core/examples';
import { generateNetlist, temperatureSweep } from '../src/core/netlist';
import { newId } from '../src/core/model';
import { evaluateExpr, parseDeckDevices } from '../src/sim/expr';
import { runMonteCarlo } from '../src/sim/monteCarlo';
import { runParametric } from '../src/sim/parametric';
import { generatePspiceOut } from '../src/sim/pspiceOut';
import { runSchematic } from '../src/sim/schematicSim';
import { getVector } from '../src/sim/types';
import { WasmCoreNgspiceEngine } from '../src/sim/wasmCore';
import { probeRuns } from '../src/ui/probeModel';

const engine = new WasmCoreNgspiceEngine();
const out = (run: Awaited<ReturnType<typeof runSchematic>>) => generatePspiceOut({ title: 'Advanced', sourceDeck: run.deck, result: run.result });

describe('Partition B analysis profiles', () => {
  it('reports genuine .TF gain and impedances plus .SENS derivatives for a 2k/3k divider', async () => {
    const { doc } = divider();
    doc.profile.tf = { enabled: true, output: 'V(OUT)', input: 'V1' };
    doc.profile.sens = { enabled: true, output: 'V(OUT)' };
    const run = await runSchematic(doc, engine);
    expect(run.result.errors).toEqual([]);
    expect(run.deck).toMatch(/^\.tf V\(OUT\) V1$/im);
    const tf = run.result.plots.find(p => p.title === 'Transfer Function')!;
    expect(getVector(tf, 'v(transfer_function)')?.re[0]).toBeCloseTo(0.6, 10);
    expect(tf.vectors.find(v => /input_impedance/i.test(v.name))?.re[0]).toBeCloseTo(5000, 8);
    expect(tf.vectors.find(v => /output_impedance/i.test(v.name))?.re[0]).toBeCloseTo(1200, 8);
    const sens = run.result.plots.find(p => p.title === 'Sensitivity Analysis')!;
    expect(getVector(sens, 'v(r1)')?.re[0]).toBeCloseTo(-0.0012, 8);
    expect(getVector(sens, 'v(r2)')?.re[0]).toBeCloseTo(0.0008, 8);
    expect(out(run)).toMatch(/Transfer function \(gain\)\s+6\.000E-01/);
    expect(out(run)).toMatch(/Input resistance \(ohms\)\s+5\.000E\+03/);
    expect(out(run)).toMatch(/Output resistance \(ohms\)\s+1\.200E\+03/);
    expect(out(run)).toContain('DC SENSITIVITY ANALYSIS');
  });

  it('keeps both native .NOISE plots and exposes ONOISE and INOISE', async () => {
    const b = divider();
    b.doc.parts.find(p => p.ref === 'V1')!.type = 'VAC';
    Object.assign(b.doc.parts.find(p => p.ref === 'V1')!.props, { ACMAG: '1', ACPHASE: '0' });
    b.doc.profile.ac = { enabled: true, sweep: 'dec', points: '2', start: '10', end: '100',
      noise: { enabled: true, input: 'V1', output: 'V(OUT)', interval: '0' } };
    const run = await runSchematic(b.doc, engine);
    expect(run.result.errors).toEqual([]);
    const noise = run.result.plots.find(p => p.title === 'Noise Spectral Density Curves')!;
    expect([...noise.vectors[0].re]).toHaveLength(3);
    const devices = parseDeckDevices(run.deck);
    const output = evaluateExpr('ONOISE', noise, devices).re[0];
    const input = evaluateExpr('INOISE', noise, devices).re[0];
    expect(output / input).toBeCloseTo(0.6, 10);
    expect(output / Math.sqrt(4 * 1.380649e-23 * 300.15 * 1200)).toBeCloseTo(1, 3);
    expect(out(run)).toContain('NOISE SPECTRAL DENSITY');
    expect(out(run)).toContain('TOTAL INTEGRATED NOISE');
  });

  it('produces a family of nested .DC curves from one ngspice run', async () => {
    const b = new Builder();
    const v = b.part('VDC', 'V1', 0, 0, 0, { DC: '0' });
    const i = b.part('IDC', 'I1', 100, 0, 0, { DC: '0' });
    const r = b.part('R', 'R1', 0, 0, 0, { VALUE: '1k' });
    for (const p of [v, i]) b.gnd(b.pin(p, '-'));
    b.wire(b.pin(r, '2'), b.pin(i, '+'));
    b.doc.labels.push({ id: newId('l'), ...b.pin(i, '+'), kind: 'alias', text: 'OUT' });
    b.doc.profile.dc = { enabled: true, source: 'V1', start: '0', end: '2', incr: '1',
      nested: { source: 'I1', start: '0', end: '2m', incr: '1m' } };
    const run = await runSchematic(b.doc, engine);
    expect(run.result.errors).toEqual([]);
    const dc = run.result.plots.find(p => p.kind === 'dc')!;
    expect(dc.vectors[0].re).toHaveLength(9);
    const curves = probeRuns(run.result, dc, run.deck);
    expect(curves.map(c => c.step?.value)).toEqual([0, 0.001, 0.002]);
    for (const { plot, step } of curves) {
      expect([...plot!.vectors[0].re]).toEqual([0, 1, 2]);
      expect(getVector(plot!, 'v(out)')!.re[2]).toBeCloseTo(2 - 1000 * step!.value, 10);
    }
  });

  it('applies .temp to each configured temperature run', async () => {
    const { doc } = divider();
    doc.profile.temperature = { enabled: true, nominal: '35', values: '' };
    expect(generateNetlist(doc).text).toMatch(/^\.temp 35$/m);
    doc.profile.temperature.values = '-40, 0, 85';
    doc.profile.param = temperatureSweep(doc.profile.temperature)!;
    // The GUI translates this dedicated list into Parametric temperature runs.
    const run = await runParametric(doc, engine);
    expect(run.result.errors).toEqual([]);
    expect(run.result.steps?.map(step => step.temp)).toEqual([-40, 0, 85]);
    for (const step of run.result.steps!) {
      expect(step.deck).toMatch(new RegExp('^\\.temp ' + step.value + '$', 'm'));
      expect(getVector(step.plots[0], 'v(out)')!.re[0]).toBeCloseTo(6, 9);
    }
  });

  it('runs independent, repeatable Monte Carlo trials and respects resistor DEV', async () => {
    const { doc } = divider();
    const r1 = doc.parts.find(p => p.ref === 'R1')!;
    doc.profile.monteCarlo = { enabled: true, runs: 6, seed: 304, dev: { [r1.id]: '10%' } };
    const trial = () => runMonteCarlo(doc, engine);
    const first = await trial(), second = await trial();
    expect(first.result.errors).toEqual([]);
    expect(second.result.errors).toEqual([]);
    const outputs = (run: typeof first) => run.result.steps!.map(step => getVector(step.plots[0], 'v(out)')!.re[0]);
    expect(outputs(first)).toEqual(outputs(second));
    expect(new Set(outputs(first)).size).toBe(6);
    for (const value of outputs(first)) {
      expect(value).toBeGreaterThanOrEqual(10 * 3000 / (2200 + 3000));
      expect(value).toBeLessThanOrEqual(10 * 3000 / (1800 + 3000));
    }
    expect(r1.props.VALUE).toBe('2k');
    const abort = new AbortController();
    abort.abort();
    expect((await runMonteCarlo(doc, engine, abort.signal)).result.errors).toEqual(['Simulation cancelled']);
  });
});
