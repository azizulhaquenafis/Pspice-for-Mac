import { describe, expect, it } from 'vitest';
import { Builder, switchedRL } from '../src/core/examples';
import { emptyDoc } from '../src/core/model';
import { generateNetlist } from '../src/core/netlist';
import { deserialize, serialize } from '../src/core/serialize';
import { parseDeckDevices } from '../src/sim/expr';
import { runDeck } from '../src/sim/netlistSim';
import { runParametric } from '../src/sim/parametric';
import { runSchematic } from '../src/sim/schematicSim';
import { getVector } from '../src/sim/types';
import { WasmCoreNgspiceEngine } from '../src/sim/wasmCore';
import { createProbePane, performanceSeries, probeRuns, readProbePanes, saveProbePanes, traceAxis, traceData } from '../src/ui/probeModel';

const engine = new WasmCoreNgspiceEngine();

describe('Advanced Probe', () => {
  it('peaks at 1 kHz after resampling the genuine transient of a 1 kHz VSIN', async () => {
    const b = new Builder();
    b.part('VSIN', 'V1', 0, 0, 0, { VOFF: '0.4', VAMPL: '2', FREQ: '1k' });
    b.part('R', 'R1', 40, 0, 0, { VALUE: '1k' });
    b.wire({ x: 0, y: 0 }, { x: 40, y: 0 });
    b.gnd({ x: 0, y: 40 });
    b.gnd({ x: 80, y: 0 });
    b.doc.profile.tran = { enabled: true, printStep: '10us', finalTime: '4ms', noPrint: '0', stepCeiling: '10us', uic: false };
    const { result, deck } = await runSchematic(b.doc, engine);
    expect(result.errors).toEqual([]);
    const plot = result.plots.find(p => p.kind === 'tran')!;
    const time = plot.vectors[0].re;
    expect(time[1] - time[0]).toBeLessThan((time[time.length - 1] - time[0]) / (time.length - 1));

    const spectrum = traceData(plot, 'V(R1)', parseDeckDevices(deck), 'mag', true);
    const peak = spectrum.y.reduce((best, value, index) => value > spectrum.y[best] ? index : best, 0);
    expect(spectrum.x[peak]).toBeCloseTo(1000, 6);
    expect(spectrum.y[peak]).toBeCloseTo(2, 2);
    expect(spectrum.y[0]).toBeCloseTo(0.4, 3);
    expect(spectrum.y[peak - 1]).toBeLessThan(0.01);
    expect(spectrum.y[peak + 1]).toBeLessThan(0.01);
  });

  it.each(['schematic parametric', '.STEP PARAM'] as const)('plots Max(I(L1)) vs Rh on Switched_RL via %s', async source => {
    const doc = switchedRL().doc;
    // A stepped value list need not be sorted. The performance curve must pair each value with its own run.
    const values = [50, 1, 220, 10, 100];
    doc.profile.param.values = values.join(' ');
    const { result, deck } = source === 'schematic parametric'
      ? await runParametric(doc, engine)
      : await runDeck(generateNetlist(doc).text.replace(/^\.end$/im, '.step param Rh list ' + values.join(' ') + '\n.end'), engine);
    expect(result.errors).toEqual([]);
    expect(result.steps!.map(step => step.value)).toEqual(values);
    const plot = result.plots.find(p => p.kind === 'tran')!;
    const runs = probeRuns(result, plot, deck);
    const curve = performanceSeries(runs, { name: 'Max', expr: 'I(L1)', args: [] }, 'mag');
    expect(curve.failures).toEqual([]);
    expect(curve.xLabel).toBe('Rh');
    expect([...curve.x]).toEqual([1, 10, 50, 100, 220]);

    for (let i = 0; i < curve.x.length; i++) {
      const step = result.steps!.find(step => step.value === curve.x[i])!;
      const tran = step.plots.find(p => p.kind === 'tran')!;
      const current = getVector(tran, 'i(@l1[i])')!.re;
      expect(curve.y[i]).toBe(Math.max(...current));
    }
    expect(curve.y[0]).toBeGreaterThan(curve.y[curve.y.length - 1]);

    const timeAt = 3e-3;
    const at = performanceSeries(runs, { name: 'YatX', expr: 'I(L1)', args: [timeAt] }, 'mag');
    expect(at.failures).toEqual([]);
    expect([...at.x]).toEqual([...curve.x]);
    at.y.forEach((value, i) => expect(value).toBeLessThanOrEqual(curve.y[i]));

    const gap = performanceSeries(runs.map(run => run.step?.value === 50 ? { ...run, plot: undefined } : run),
      { name: 'Max', expr: 'I(L1)', args: [] }, 'mag');
    expect([...gap.x]).toEqual([...curve.x]);
    expect(gap.y[2]).toBeNaN();
    expect(gap.failures).toHaveLength(1);
    expect(gap.failures[0]).toContain('Rh = 50');
  });

  it('round-trips pane styles, axes and marks in version-1 projects and reads a legacy trace list', () => {
    const oldDoc = deserialize(serialize({ ...emptyDoc(), probeTraces: ['V(A)'] }));
    expect(readProbePanes(oldDoc, 'schematic', null)).toEqual([createProbePane('main', null)]);
    expect(oldDoc.probeTraces).toEqual(['V(A)']);
    const pane = createProbePane('main', ['V(A)', 'I(L1)']);
    pane.dualY = true;
    pane.axes['I(L1)'] = 'left';
    const trace = JSON.stringify(['tran', 'I(L1)', '']);
    pane.styles[trace] = { color: '#a00000', width: 2, dash: 'dot', symbols: false };
    pane.marks.push({ trace, domain: 'tran', x: 0.002 });
    const netlistPanes = [createProbePane('net', ['V(OUT)'])];
    const panes = [pane, createProbePane('second', ['I(L1)'])];
    const withProbe = saveProbePanes(oldDoc, 'schematic', null, panes);
    const project = deserialize(serialize(saveProbePanes(withProbe, 'netlist', 'test.cir', netlistPanes)));
    expect(project.version).toBe(1);
    expect(project.probeTraces).toEqual(['V(A)', 'I(L1)']);
    expect(readProbePanes(project, 'schematic', null)).toEqual(panes);
    expect(readProbePanes(project, 'netlist', 'test.cir')).toEqual(netlistPanes);
    expect(readProbePanes(project, 'netlist', 'other.cir')).toEqual([createProbePane('main', null)]);
    expect(traceAxis(pane, 'i(l1)')).toBe('left');
    expect(traceAxis({ ...pane, axes: {} }, 'i(l1)')).toBe('right');
    expect(traceAxis(panes[1], 'I(L1)')).toBe('left');
  });
});
