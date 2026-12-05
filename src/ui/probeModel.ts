// Maps schematic markers / user selections to plotted traces. Every trace is a Probe expression
// (sim/expr.ts) evaluated on simulation vectors; sign conventions are explicit in the expressions.
import { SchematicDoc } from '../core/model';
import { Plot, SimResult, SimStep, getVector } from '../sim/types';
import { extractConnectivity } from '../core/connectivity';
import { currentVector, spiceNameFor } from '../core/netlist';
import { Device, deviceCurrentVec, evaluateExpr, parseDeckDevices } from '../sim/expr';
import { fftMagnitude, fftNyquist } from '../sim/fft';
import { measure } from '../sim/measure';
import { parseSpiceNumber } from '../core/units';

export const TRACE_COLORS = ['#00a000', '#e00000', '#0000e0', '#c0a000', '#c000c0', '#00a0a0', '#808080', '#ff8000'];
export const traceColor = (i: number) => TRACE_COLORS[i % TRACE_COLORS.length];

export type AcMode = 'mag' | 'db' | 'phase';
export interface Trace { label: string; expr: string; y: Float64Array; color: string; fromMarker: boolean }
export type AxisSide = 'left' | 'right';
export interface TraceStyle { color?: string; width?: number; dash?: 'solid' | 'dash' | 'dot'; symbols?: boolean }
export interface TraceMark { trace: string; domain: string; x: number }
export interface ProbePaneSettings {
  id: string;
  expressions: string[] | null;
  dualY: boolean;
  axes: Record<string, AxisSide>;
  styles: Record<string, TraceStyle>;
  marks: TraceMark[];
}
export interface ProbeSettings {
  schematic?: ProbePaneSettings[];
  netlist?: { fileName: string | null; panes: ProbePaneSettings[] };
}

// The version-1 serializer preserves optional document fields. Validate these preferences at the Probe boundary.
declare module '../core/model' {
  interface SchematicDoc { probe?: ProbeSettings }
}

export const createProbePane = (id: string, expressions: string[] | null = []): ProbePaneSettings => ({
  id, expressions, dualY: false, axes: {}, styles: {}, marks: [],
});

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function readStyle(value: unknown): TraceStyle {
  const { color, width, dash, symbols } = record(value);
  const style: TraceStyle = {};
  if (typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) style.color = color;
  if (typeof width === 'number' && width >= 1 && width <= 4) style.width = width;
  if (dash === 'solid' || dash === 'dash' || dash === 'dot') style.dash = dash;
  if (typeof symbols === 'boolean') style.symbols = symbols;
  return style;
}

export function readProbePanes(doc: SchematicDoc, source: 'schematic' | 'netlist', fileName: string | null): ProbePaneSettings[] {
  const probe = record(doc.probe);
  const netlist = record(probe.netlist);
  const saved = source === 'schematic' ? probe.schematic : netlist.fileName === fileName ? netlist.panes : undefined;
  const panes: ProbePaneSettings[] = [];
  const ids = new Set<string>();
  for (const candidate of Array.isArray(saved) ? saved : []) {
    const { id, expressions, dualY, axes, styles, marks } = record(candidate);
    if (typeof id !== 'string' || !id || ids.has(id)) continue;
    ids.add(id);
    panes.push({
      id,
      expressions: Array.isArray(expressions) ? expressions.filter((e): e is string => typeof e === 'string' && !!e.trim()) : null,
      dualY: dualY === true,
      axes: Object.fromEntries(Object.entries(record(axes)).flatMap(([key, side]) => side === 'left' || side === 'right' ? [[key, side]] : [])),
      styles: Object.fromEntries(Object.entries(record(styles)).map(([key, style]) => [key, readStyle(style)])),
      marks: (Array.isArray(marks) ? marks : []).flatMap(mark => {
        const { trace, domain, x } = record(mark);
        return typeof trace === 'string' && typeof domain === 'string' && typeof x === 'number' && Number.isFinite(x)
          ? [{ trace, domain, x }] : [];
      }),
    });
  }
  return panes.length ? panes : [createProbePane('main', null)];
}

export function saveProbePanes(doc: SchematicDoc, source: 'schematic' | 'netlist', fileName: string | null, panes: ProbePaneSettings[]): SchematicDoc {
  if (source === 'netlist') return { ...doc, probe: { ...doc.probe, netlist: { fileName, panes } } };
  return {
    ...doc,
    probe: { ...doc.probe, schematic: panes },
    // Keep the primary pane's expression list readable by earlier versions.
    probeTraces: panes[0].expressions ?? doc.probeTraces,
  };
}

export const expressionKey = (expr: string) => expr.trim().toUpperCase();

export function traceUnit(label: string): string {
  if (/^-?(?:V|VM|VR|VI)\([^()]*\)$/i.test(label)) return 'V';
  if (/^-?(?:I|IM|IR|II)\([^()]*\)$/i.test(label)) return 'A';
  if (/^-?W\([^()]*\)$/i.test(label)) return 'W';
  if (/^(?:DB|VDB|IDB)\(/i.test(label)) return 'dB';
  if (/^(?:P|VP|IP)\(/i.test(label)) return '°';
  const magnitude = /^M\((.*)\)$/i.exec(label);
  return magnitude ? traceUnit(magnitude[1]) : '';
}

export function traceAxis(pane: ProbePaneSettings, expr: string): AxisSide {
  if (!pane.dualY) return 'left';
  return pane.axes[expressionKey(expr)] ?? (traceUnit(expr) === 'A' ? 'right' : 'left');
}

export function analysisPlots(plots: Plot[]): Plot[] {
  return plots.filter(plot => plot.kind !== 'op' && (plot.vectors[0]?.re.length ?? 0) > 1);
}

export interface ProbeRun { plot?: Plot; step?: SimStep; devices: Map<string, Device>; identity: string }

export function splitDcFamilies(run: ProbeRun, deck: string): ProbeRun[] {
  const plot = run.plot;
  if (plot?.kind !== 'dc') return [run];
  const card = /^\s*\.dc[ \t]+([^\r\n;]+)/im.exec(deck);
  const tokens = card?.[1].trim().split(/\s+/);
  if (tokens?.length !== 8) return [run];
  const [start, end, increment] = tokens.slice(5).map(parseSpiceNumber);
  if (![start, end, increment].every(value => value.ok) || increment.value === 0) return [run];
  const total = Math.floor((end.value - start.value) / increment.value + 1e-9) + 1;
  const size = plot.vectors[0].re.length / total;
  if (total < 2 || !Number.isInteger(size) || size < 1) return [run];
  return Array.from({ length: total }, (_, index) => {
    const value = start.value + index * increment.value;
    const section = { ...plot, vectors: plot.vectors.map(v => ({
      ...v, re: v.re.subarray(index * size, (index + 1) * size), im: v.im?.subarray(index * size, (index + 1) * size),
    })) };
    const label = (run.step ? run.step.label + ', ' : '') + tokens[4] + ' = ' + Number(value.toPrecision(10));
    return {
      ...run, plot: section, identity: JSON.stringify([run.identity, tokens[4], value]),
      step: { ...run.step, label, value, sweep: { kind: 'source', name: tokens[4] }, deck, ok: true, plots: [section], errors: [] },
    };
  });
}

/** Keep failed sweep runs so that a performance curve can show gaps at their actual sweep values. */
export function probeRuns(result: SimResult, plot: Plot, deck: string): ProbeRun[] {
  const devices = parseDeckDevices(deck);
  if (!result.steps) return splitDcFamilies({ plot, devices, identity: '' }, deck);
  const sameSection = (candidate: Plot) => candidate.kind === plot.kind && candidate.title === plot.title;
  const index = result.plots.filter(sameSection).indexOf(plot);
  const seen = new Map<string, number>();
  return result.steps.flatMap(step => {
    const match = step.plots.filter(sameSection)[index];
    const section = JSON.stringify([step.sweep?.name.toUpperCase(), step.value]);
    const occurrence = seen.get(section) ?? 0;
    seen.set(section, occurrence + 1);
    const run: ProbeRun = {
      plot: step.ok && (match?.vectors[0]?.re.length ?? 0) > 1 ? match : undefined,
      step, identity: JSON.stringify([section, occurrence]),
      devices: step.deck ? parseDeckDevices(step.deck) : devices,
    };
    return splitDcFamilies(run, step.deck ?? deck);
  });
}

export function traceData(plot: Plot, expr: string, devices: Map<string, Device>, mode: AcMode, fourier: boolean) {
  const { y, label } = evalForDisplay(plot, expr, devices, mode);
  const x = plot.vectors[0].re;
  if (!fourier) return { x, y, label };
  const { frequency, magnitude } = fftMagnitude(x, y);
  return { x: frequency, y: magnitude, label };
}

export function spectrumBounds(runs: ProbeRun[]): Float64Array {
  let max = 0;
  for (const { plot } of runs) {
    if (!plot) continue;
    try { max = Math.max(max, fftNyquist(plot.vectors[0].re)); } catch { /* no Fourier axis for this plot */ }
  }
  return max > 0 ? Float64Array.of(0, max) : new Float64Array(0);
}

export interface PerformanceGoal { name: string; expr: string; args: number[] }

export function performanceSeries(runs: ProbeRun[], goal: PerformanceGoal, mode: AcMode) {
  const steps = runs.flatMap(run => run.step && Number.isFinite(run.step.value) ? [{ ...run, step: run.step }] : []);
  steps.sort((a, b) => a.step.value - b.step.value);
  const failures: string[] = [];
  let signalLabel = goal.expr;
  const values = steps.map(({ step, plot, devices }) => {
    try {
      if (!plot) throw new Error(step.errors[0] ?? 'No data for this analysis');
      const { x, y, label } = traceData(plot, goal.expr, devices, mode, false);
      signalLabel = label;
      const value = measure(goal.name, x, y, goal.args);
      if (!Number.isFinite(value)) throw new Error('Measurement undefined for this run');
      return value;
    } catch (error) {
      failures.push(`${step.label}: ${(error as Error).message}`);
      return NaN;
    }
  });
  const sweep = steps[0]?.step.sweep;
  return {
    x: Float64Array.from(steps, run => run.step.value),
    y: Float64Array.from(values),
    xLabel: sweep?.name ?? 'Sweep value',
    xUnit: sweep?.kind === 'temp' ? '°C' : sweep?.kind === 'source' ? (/^I/i.test(sweep.name) ? 'A' : 'V') : '',
    signalLabel,
    failures,
  };
}

/** Expressions for the schematic's markers (null where the marker no longer resolves). */
export function markerExprs(doc: SchematicDoc): (string | null)[] {
  const conn = extractConnectivity(doc);
  const net = (x: number, y: number) => conn.netAt({ x, y });
  return doc.markers.map(m => {
    if (m.kind === 'V') { const n = net(m.x, m.y); return n ? `V(${n.name})` : null; }
    if (m.kind === 'VD') {
      const a = net(m.x, m.y), b = net(m.x2!, m.y2!);
      return a && b ? `V(${a.name},${b.name})` : null;
    }
    const p = doc.parts.find(p => p.id === m.partId);
    if (!p) return null;
    if (m.kind === 'W') return `W(${p.ref})`;
    if (!m.pin) return null;
    const cv = currentVector(p, m.pin, spiceNameFor(p));
    return cv ? cv.label : null;
  });
}

export interface TraceGroup { title: string; items: string[] }

/** Everything that can be added from the Add Trace list, grouped like PSpice's dialog. */
export function availableTraces(plot: Plot, devices: Map<string, Device>): TraceGroup[] {
  const volts: string[] = [], currents: string[] = [], across: string[] = [], power: string[] = [];
  if (getVector(plot, 'onoise_spectrum')) return [{ title: 'Noise spectral density', items: ['ONOISE', 'INOISE'] }];
  for (const v of plot.vectors.slice(1)) {
    const m = /^v\((.*)\)$/i.exec(v.name);
    if (m && !m[1].includes('__')) volts.push(`V(${m[1].toUpperCase()})`);
  }
  for (const d of devices.values()) {
    const cv = deviceCurrentVec(d.name);
    const hasI = !!(cv && getVector(plot, cv));
    if (hasI) currents.push(`I(${d.name})`);
    if (/^[fh]/i.test(d.name) && getVector(plot, `i(v__sense_${d.name.toLowerCase()})`)) {
      currents.push(`I(${d.name}:C+)`);
    }
    const src = /^[vi]/i.test(d.name);
    across.push(src ? `V(${d.name}:+,${d.name}:-)` : `V(${d.name}:1,${d.name}:2)`);
    if (hasI) power.push(`W(${d.name})`);
  }
  const sort = (a: string[]) => [...new Set(a)].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
  return [
    { title: 'Node voltages', items: sort(volts) },
    { title: 'Currents (into pin 1 / +)', items: sort(currents) },
    { title: 'Voltage across parts (pin 1 − pin 2)', items: sort(across) },
    { title: 'Power absorbed W = V·I', items: sort(power) },
  ];
}

/** Evaluate for display. Complex AC results are shown per the AC mode unless the expression already is real (DB/P/M/R/IMG). */
export function evalForDisplay(plot: Plot, expr: string, devices: Map<string, Device>, mode: AcMode): { y: Float64Array; label: string } {
  const v = evaluateExpr(expr, plot, devices);
  if (!v.im) return { y: v.re, label: expr };
  const y = new Float64Array(v.re.length);
  for (let i = 0; i < y.length; i++) {
    const re = v.re[i], im = v.im[i];
    y[i] = mode === 'mag' ? Math.hypot(re, im) : mode === 'db' ? 20 * Math.log10(Math.hypot(re, im)) : (Math.atan2(im, re) * 180) / Math.PI;
  }
  return { y, label: mode === 'db' ? `DB(${expr})` : mode === 'phase' ? `P(${expr})` : `M(${expr})` };
}

export function xAxis(plot: Plot): { x: Float64Array; label: string; log: boolean } {
  const v = plot.vectors[0];
  const frequency = plot.kind === 'ac' || v.name === 'frequency';
  const label = plot.kind === 'tran' ? 'Time (s)' : frequency ? 'Frequency (Hz)' : plot.kind === 'dc' ? `${v.name.replace(/^v\((.*)-sweep\)$/i, '$1').toUpperCase()} sweep` : v.name;
  const x = v.re;
  return { x, label, log: frequency && x.length > 2 && x[0] > 0 && Math.abs((x[2] / x[1]) - (x[1] / x[0])) < 1e-6 * (x[1] / x[0]) && x[1] / x[0] > 1.0001 };
}

export function toCSV(x: Float64Array, xLabel: string, traces: { label: string; y: Float64Array }[]): string {
  const q = (s: string) => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const rows = [[xLabel, ...traces.map(t => t.label)].map(q).join(',')];
  for (let i = 0; i < x.length; i++) rows.push([x[i], ...traces.map(t => t.y[i])].map(v => v.toPrecision(10)).join(','));
  return rows.join('\n') + '\n';
}
