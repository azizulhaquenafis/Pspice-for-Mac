// Probe displays sampled ngspice waveforms and results derived from those samples.
import { useEffect, useMemo, useRef, useState } from 'react';
import { newId } from '../core/model';
import { formatEng, parseSpiceNumber } from '../core/units';
import { download, simulate } from '../state/actions';
import { useStore } from '../state/store';
import { parseDeckDevices, evaluateExpr } from '../sim/expr';
import { Plot, SimResult, SimStep, getVector } from '../sim/types';
import { linearTicks, formatTicks, formatPrecise } from './axis';
import {
  AcMode, AxisSide, PerformanceGoal, ProbePaneSettings, ProbeRun, Trace, analysisPlots, availableTraces,
  createProbePane, expressionKey, markerExprs, performanceSeries, probeRuns, readProbePanes,
  saveProbePanes, spectrumBounds, traceAxis, traceColor, traceData, traceUnit, xAxis,
} from './probeModel';
import { SectionInfoDialog, TracePropDialog, MeasureDialog, PerformanceDialog, ContextMenu, MenuItem, SYMBOLS, drawSymbol } from './ProbeDialogs';

interface Bounds { min: number; max: number }
type YBounds = Record<AxisSide, Bounds>;
interface Axis { label: string; unit: string; log: boolean; bounds: Bounds }
interface Cursors { a1: number | null; a2: number | null }
interface PTrace extends Trace {
  key: string; x: Float64Array; exprLabel: string; runIdx: number; runCount: number;
  step?: SimStep; created: number; points?: boolean; unit: string;
}
interface PaneData { traces: PTrace[]; errors: string[] }
interface DisplayPane extends PaneData {
  settings: ProbePaneSettings;
  visible: PTrace[];
  side: (trace: PTrace) => AxisSide;
  y: YBounds;
  units: Record<AxisSide, string>;
}

function inTrace(trace: PTrace, x: number) {
  const first = trace.x[0], last = trace.x[trace.x.length - 1];
  return x >= Math.min(first, last) && x <= Math.max(first, last);
}

function interpolate({ x: xs, y }: PTrace, x: number) {
  let lo = 0, hi = xs.length - 1;
  const ascending = xs[lo] <= xs[hi];
  if (x === xs[hi]) return y[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((xs[mid] <= x) === ascending) lo = mid; else hi = mid;
  }
  if (x === xs[lo]) return y[lo];
  if (x === xs[hi]) return y[hi];
  return y[lo] + (y[hi] - y[lo]) * ((x - xs[lo]) / (xs[hi] - xs[lo] || 1));
}

function yBounds(traces: PTrace[], range?: Bounds): Bounds {
  let min = Infinity, max = -Infinity;
  const include = (y: number) => {
    if (!Number.isFinite(y)) return;
    min = Math.min(min, y);
    max = Math.max(max, y);
  };
  for (const t of traces) {
    for (let i = 0; i < t.y.length; i++) {
      if (!range || (t.x[i] >= range.min && t.x[i] <= range.max)) include(t.y[i]);
    }
    if (range && t.x.length > 1) {
      if (inTrace(t, range.min)) include(interpolate(t, range.min));
      if (inTrace(t, range.max)) include(interpolate(t, range.max));
    }
  }
  if (!Number.isFinite(min)) return range ? yBounds(traces) : { min: -1, max: 1 };
  const pad = max === min ? Math.abs(min) * 0.1 || 1 : (max - min) * 0.05;
  return { min: min - pad, max: max + pad };
}

function sharedBounds(arrays: Float64Array[], log: boolean, startAtZero: boolean): Bounds {
  let min = Infinity, max = -Infinity;
  for (const x of arrays) {
    if (!x.length) continue;
    min = Math.min(min, x[0], x[x.length - 1]);
    max = Math.max(max, x[0], x[x.length - 1]);
  }
  if (!Number.isFinite(min)) return log ? { min: 1, max: 10 } : { min: 0, max: 1 };
  if (min === max) {
    if (log) return { min: min / 2, max: max * 2 };
    const pad = Math.abs(min) * 0.05 || 1;
    return { min: min - pad, max: max + pad };
  }
  if (startAtZero && min > 0 && min < (max - min) * 0.01) min = 0;
  return { min, max };
}

function waveformData(
  expressions: string[], markers: string[], runs: ProbeRun[], section: string, mode: AcMode, fourier: boolean,
): PaneData {
  const traces: PTrace[] = [];
  const errors = new Set<string>();
  const seen = new Set<string>();
  const available = runs.filter(run => run.plot);
  for (const expr of [...markers, ...expressions]) {
    const id = expressionKey(expr);
    if (seen.has(id)) continue;
    seen.add(id);
    available.forEach((run, runIdx) => {
      const { plot, devices, step } = run;
      try {
        const { x, y, label } = traceData(plot!, expr, devices, mode, fourier);
        const density = /^([io]noise)$/i.exec(expr);
        const vector = density ? getVector(plot!, density[1] + '_spectrum') : undefined;
        const unit = vector ? (vector.type === 'current-density' ? 'A/√Hz' : 'V/√Hz') : traceUnit(label);
        traces.push({
          key: JSON.stringify([section, id, run.identity]),
          label: step ? label + '  ' + step.label : label,
          expr, exprLabel: label, x, y, color: traceColor(traces.length), fromMarker: markers.includes(expr),
          runIdx, runCount: available.length, step, created: plot!.vectors[0].re.length, unit,
        });
      } catch (error) {
        errors.add(expr + (step ? ' (' + step.label + ')' : '') + ': ' + (error as Error).message);
      }
    });
  }
  return { traces, errors: [...errors] };
}

function goalUnit(goal: PerformanceGoal, plot: Plot) {
  if (goal.name === 'Overshoot') return '%';
  if (['XatNthY', 'Risetime_NoOvershoot', 'Falltime_NoOvershoot', 'Period'].includes(goal.name)) {
    return plot.kind === 'tran' ? 's' : plot.kind === 'ac' ? 'Hz' : '';
  }
  return traceUnit(goal.expr);
}

function colorOf(pane: DisplayPane, trace: PTrace) {
  return pane.settings.styles[trace.key]?.color ?? trace.color;
}

export function Probe() {
  const result = useStore(s => s.sim.result);
  const plots = useMemo(() => analysisPlots(result?.plots ?? []), [result]);
  if (result?.ok && plots.length) return <ProbeWindow result={result} plots={plots} />;
  const hasSingleDc = result?.ok && result.plots.some(p => p.kind === 'dc' && p.vectors[0].re.length === 1);
  return <div className="probe empty">{!result ? 'No simulation results. Use Analysis ▸ Simulate (F11).'
    : !result.ok ? 'The simulation failed — see Analysis ▸ Examine Output.'
    : hasSingleDc ? 'Single-point DC result computed — see the Output File (.out) tab or Analysis ▸ Examine Output for the PSpice 9.2 .PRINT table.'
    : 'No waveform data (bias point only). See Output File (.out) / Analysis ▸ Examine Output, or enable Transient, DC Sweep or AC Sweep.'}</div>;
}

function ProbeWindow({ result, plots }: { result: SimResult; plots: Plot[] }) {
  const doc = useStore(s => s.doc);
  const stale = useStore(s => s.sim.stale);
  const source = useStore(s => s.sim.source);
  const deck = useStore(s => s.sim.netlist);
  const cirName = useStore(s => s.cir.fileName);
  const cirTraces = useStore(s => s.cirTraces);
  const cirProbes = useStore(s => s.cirProbes);
  const [plotIdx, setPlotIdx] = useState(0);
  const [acMode, setAcMode] = useState<AcMode>('db');
  const [fourier, setFourier] = useState(false);
  const [goal, setGoal] = useState<PerformanceGoal | null>(null);
  const [dark, setDark] = useState(true);
  const [activeId, setActiveId] = useState('main');
  const [selected, setSelected] = useState<{ pane: string; key: string } | null>(null);
  const [view, setView] = useState<{ plot: Plot; domain: string; x: Bounds; y: Record<string, YBounds> } | null>(null);
  const [cursors, setCursors] = useState<Cursors>({ a1: null, a2: null });
  const [cursorOn, setCursorOn] = useState(false);
  const [hover, setHover] = useState('');
  const [hidden, setHidden] = useState<Record<string, Set<string>>>({});
  const [menu, setMenu] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | { kind: 'add'; edit?: string }
    | { kind: 'axis' | 'performance' }
    | { kind: 'info' | 'property' | 'measure'; trace?: PTrace }
    | null
  >(null);
  const [ctx, setCtx] = useState<{ x: number; y: number; trace?: PTrace } | null>(null);
  const canvases = useRef(new Map<string, HTMLCanvasElement>());

  const plotIndex = Math.min(plotIdx, plots.length - 1);
  const plot = plots[plotIndex];
  const noise = plot.title === 'Noise Spectral Density Curves';
  const section = JSON.stringify([plot.kind, plot.title, plotIndex]);
  const spectrum = !goal && fourier && plot.kind === 'tran';
  const domain = goal ? 'performance:' + acMode : spectrum ? 'fourier' : plot.complex ? acMode : plot.kind;
  const viewHere = view?.plot === plot && view.domain === domain ? view : null;
  const panes = useMemo(() => readProbePanes(doc, source, cirName), [doc.probe, source, cirName]);
  const activeSettings = panes.find(pane => pane.id === activeId) ?? panes[0];
  const runs = useMemo(() => probeRuns(result, plot, deck), [result, plot, deck]);
  const devices = runs.find(run => run.plot)!.devices;
  const groups = useMemo(() => availableTraces(plot, devices), [plot, devices]);
  const markers = useMemo(() => noise ? ['ONOISE', 'INOISE'] : source === 'schematic' ? markerExprs(doc).filter((expr): expr is string => !!expr) : [],
    [noise, source, doc.markers, doc.parts, doc.wires, doc.junctions, doc.labels]);
  const defaultExpressions = source === 'schematic'
    ? (Array.isArray(doc.probeTraces) ? doc.probeTraces.filter((expr): expr is string => typeof expr === 'string') : [])
    : (cirTraces ?? (cirProbes.length ? cirProbes : groups[0].items.slice(0, 6)));
  const paneExpressions = (pane: ProbePaneSettings, index: number) => pane.expressions ?? (index === 0 ? defaultExpressions : []);
  // Depend on trace lists only so style edits and marks don't repeatedly transform ngspice vectors.
  const expressionLists = JSON.stringify(panes.map(paneExpressions));
  const wave = useMemo(() => (JSON.parse(expressionLists) as string[][]).map((expressions, index) =>
    waveformData(expressions, index === 0 ? markers : [], runs, section, acMode, spectrum)),
  [expressionLists, markers, runs, section, acMode, spectrum]);
  const performance = useMemo(() => {
    if (!goal) return null;
    const series = performanceSeries(runs, goal, acMode);
    const label = goal.name + '(' + [goal.expr, ...goal.args].join(', ') + ')';
    const trace: PTrace = {
      ...series, key: JSON.stringify([section, 'performance', goal.name, expressionKey(goal.expr), goal.args]),
      label, exprLabel: label, expr: goal.expr, color: traceColor(0), fromMarker: false,
      runIdx: 0, runCount: 1, points: true, created: series.y.filter(Number.isFinite).length,
      unit: goalUnit({ ...goal, expr: series.signalLabel }, plot),
    };
    return { series, trace };
  }, [goal, runs, section, acMode, plot]);

  const data = useMemo(() => performance
    ? [{ settings: activeSettings, traces: [performance.trace], errors: performance.series.failures }]
    : panes.map((settings, index) => ({ settings, ...wave[index] })),
  [performance, activeSettings, panes, wave]);

  const display = useMemo(() => {
    const paneViews = data.map(pane => ({ ...pane, visible: pane.traces.filter(t => !hidden[pane.settings.id]?.has(t.key)) }));
    const vectors = paneViews.flatMap(pane => pane.visible.map(t => t.x));
    const original = xAxis(plot);
    const axis: Axis = {
      label: performance?.series.xLabel ?? (spectrum ? 'Frequency' : original.label),
      unit: performance?.series.xUnit ?? (spectrum || plot.kind === 'ac' || noise ? 'Hz' : plot.kind === 'tran' ? 's' : plot.kind === 'dc' ? (plot.vectors[0]?.type === 'param' ? '' : plot.vectors[0]?.type === 'current' || /^i(?:\(|-sweep$)/i.test(plot.vectors[0]?.name ?? '') ? 'A' : 'V') : ''),
      log: !performance && !spectrum && original.log,
      bounds: { min: 0, max: 1 },
    };
    const ranges = vectors.length ? vectors : performance ? [performance.series.x] : spectrum ? [spectrumBounds(runs)]
      : runs.flatMap(run => run.plot ? [run.plot.vectors[0].re] : []);
    axis.bounds = sharedBounds(ranges, axis.log, plot.kind === 'tran' && !spectrum && !performance);
    const x = viewHere?.x ?? axis.bounds;
    const views: DisplayPane[] = paneViews.map(pane => {
      const side = (trace: PTrace) => performance ? 'left' : traceAxis(pane.settings, trace.expr);
      const left = pane.visible.filter(trace => side(trace) === 'left');
      const right = pane.visible.filter(trace => side(trace) === 'right');
      const unit = (traces: PTrace[]) => traces.every(t => t.unit === traces[0]?.unit) ? traces[0]?.unit ?? '' : '';
      return {
        ...pane, side, units: { left: unit(left), right: unit(right) },
        y: viewHere?.y[pane.settings.id] ?? { left: yBounds(left, viewHere?.x), right: yBounds(right, viewHere?.x) },
      };
    });
    return { axis, views, x };
  }, [data, hidden, plot, performance, runs, spectrum, viewHere, noise]);
  const { views, axis, x } = display;
  const active = views.find(pane => pane.settings.id === activeSettings.id) ?? views[0];
  const selTrace = active.traces.find(t => selected?.pane === active.settings.id && selected.key === t.key);
  const xRes = (x.max - x.min) / 1e5;
  const canAnalyze = runs.some(run => run.step && run.plot);
  const anyDual = !performance && views.some(pane => pane.settings.dualY);

  useEffect(() => {
    setView(null);
    setCursors({ a1: null, a2: null });
    setSelected(null);
    setHidden({});
    setHover('');
    setCtx(null);
    setDialog(null);
  }, [plot, domain, result, goal]);

  const updatePanes = (update: (current: ProbePaneSettings[]) => ProbePaneSettings[], message: string) => {
    useStore.getState().commitView(d => saveProbePanes(d, source, cirName, update(readProbePanes(d, source, cirName))), message);
  };
  const updateActive = (update: (pane: ProbePaneSettings) => ProbePaneSettings, message: string) =>
    updatePanes(list => list.map(pane => pane.id === activeSettings.id ? update(pane) : pane), message);
  const setExtra = (expressions: string[]) => updateActive(pane => ({ ...pane, expressions }), 'Probe traces changed');
  const extra = paneExpressions(activeSettings, panes.indexOf(activeSettings));
  const addPlot = () => {
    const pane = createProbePane(newId('plot'));
    updatePanes(list => [...list, pane], 'Probe plot added');
    setActiveId(pane.id);
    requestAnimationFrame(() => canvases.current.get(pane.id)?.scrollIntoView({ block: 'nearest' }));
  };
  const deletePlot = () => {
    const index = panes.indexOf(activeSettings);
    setActiveId(panes[index === 0 ? 1 : index - 1].id);
    updatePanes(list => list.filter(pane => pane.id !== activeSettings.id), 'Probe plot deleted');
  };
  const setX = (bounds: Bounds) => {
    if (!Number.isFinite(bounds.min) || !Number.isFinite(bounds.max) || bounds.min >= bounds.max || (axis.log && bounds.min <= 0)) return;
    setView({ plot, domain, x: bounds, y: viewHere?.y ?? {} });
  };
  const zoomX = (factor: number, center?: number) => {
    const c = center ?? (axis.log ? Math.sqrt(x.min * x.max) : (x.min + x.max) / 2);
    const min = axis.log ? c * (x.min / c) ** factor : c - (c - x.min) * factor;
    const max = axis.log ? c * (x.max / c) ** factor : c + (x.max - c) * factor;
    if (max - min > Math.abs(c) * 1e-12) setX({ min, max });
  };
  const selectTrace = (pane: DisplayPane, trace?: PTrace) => {
    setActiveId(pane.settings.id);
    setSelected(trace ? { pane: pane.settings.id, key: trace.key } : null);
  };
  const selectCursor = (pane: DisplayPane, location: number, second: boolean) => {
    const trace = pane.visible.find(t => selected?.pane === pane.settings.id && selected.key === t.key) ?? pane.visible[0];
    if (!trace) return;
    let best: number | null = null;
    trace.x.forEach((sample, index) => {
      if (!Number.isFinite(trace.y[index])) return;
      if (best === null || Math.abs(sample - location) < Math.abs(best - location)) best = sample;
    });
    if (best !== null) setCursors(c => second ? { ...c, a2: best } : { ...c, a1: best });
  };
  const cursorTo = (kind: 'max' | 'min' | 'peak' | 'trough', trace = selTrace ?? active.visible[0]) => {
    if (!trace) return;
    let best = -1;
    for (let i = 0; i < trace.x.length; i++) {
      const value = trace.y[i];
      if (trace.x[i] < x.min || trace.x[i] > x.max || !Number.isFinite(value)) continue;
      if (kind === 'max' || kind === 'min') {
        if (best < 0 || (kind === 'max' ? value > trace.y[best] : value < trace.y[best])) best = i;
      } else if (trace.x[i] > (cursors.a1 ?? -Infinity) && i > 0 && i < trace.x.length - 1 &&
        (kind === 'peak' ? value > trace.y[i - 1] && value >= trace.y[i + 1] : value < trace.y[i - 1] && value <= trace.y[i + 1])) {
        best = i;
        break;
      }
    }
    if (best >= 0) {
      setCursorOn(true);
      selectTrace(active, trace);
      setCursors(c => ({ ...c, a1: trace.x[best] }));
    } else useStore.getState().setStatus('No ' + kind + ' in the visible data range');
  };
  const markLabel = (trace = selTrace ?? active.visible[0]) => {
    const position = cursors.a1;
    if (!trace || position === null || !inTrace(trace, position) || !Number.isFinite(interpolate(trace, position))) return;
    updateActive(pane => ({ ...pane, marks: [...pane.marks, { trace: trace.key, domain, x: position }] }), 'Probe mark added');
  };
  const fit = () => setView(null);
  const addTrace = () => setDialog({ kind: 'add' });
  const settings = () => setDialog({ kind: 'axis' });
  const closeDialog = () => setDialog(null);
  const toggleCursor = () => setCursorOn(!cursorOn);
  const unhide = () => setHidden(current => ({ ...current, [activeSettings.id]: new Set() }));
  const exportPNG = () => canvases.current.get(activeSettings.id)?.toBlob(blob => {
    if (blob) download(doc.title + '-' + plot.kind + '.png', blob);
  });
  const exportCSV = () => {
    const traces = active.visible;
    if (!traces.length) return;
    const quote = (value: string) => '"' + value.replace(/"/g, '""') + '"';
    const number = (value: number) => Number.isFinite(value) ? value.toPrecision(12) : '';
    const shared = traces.every(t => t.x === traces[0].x);
    const xLabel = axis.label + (axis.unit && !axis.label.endsWith(')') ? ' (' + axis.unit + ')' : '');
    const heading = shared ? [xLabel, ...traces.map(t => t.label)] : traces.flatMap(t => [xLabel + ' [' + t.label + ']', t.label]);
    const length = Math.max(...traces.map(t => t.x.length));
    const rows = [heading.map(quote).join(',')];
    for (let i = 0; i < length; i++) {
      const row = shared ? [traces[0].x[i], ...traces.map(t => t.y[i])] : traces.flatMap(t => [t.x[i], t.y[i]]);
      rows.push(row.map(number).join(','));
    }
    download(doc.title + '-' + plot.kind + '.csv', rows.join('\n') + '\n', 'text/csv');
  };
  const deleteTraces = () => setExtra([]);
  const canEditTraces = !performance;
  const togglePerformance = () => setDialog({ kind: 'performance' });
  const contextItems = (trace?: PTrace): MenuItem[] => {
    const common: MenuItem[] = [
      { label: 'Add Trace…', run: canEditTraces ? addTrace : undefined },
      { label: 'Fit', run: fit }, { label: 'Axis Settings…', run: settings },
      { label: 'Cursor Display', run: toggleCursor, checked: cursorOn },
      { label: 'Unhide All Traces', run: unhide },
    ];
    if (!trace) return common;
    const nextSide = active.side(trace) === 'left' ? 'right' : 'left';
    return [
      { label: 'Information…', run: trace.points ? undefined : () => setDialog({ kind: 'info', trace }) },
      { label: 'Trace Property…', run: () => setDialog({ kind: 'property', trace }) },
      { label: 'Evaluate Measurement…', run: trace.points ? undefined : () => setDialog({ kind: 'measure', trace }) },
      { label: 'Move Trace to ' + (nextSide === 'right' ? 'Right' : 'Left') + ' Y Axis',
        run: activeSettings.dualY && canEditTraces ? () => updateActive(pane => ({
          ...pane, axes: { ...pane.axes, [expressionKey(trace.expr)]: nextSide },
        }), 'Probe trace axis changed') : undefined },
      { label: 'Copy Values', run: () => navigator.clipboard?.writeText(Array.from(trace.x, (value, i) => value + '\t' + trace.y[i]).join('\n')) },
      { sep: true, label: '' },
      { label: 'Cursor to Max', run: () => cursorTo('max', trace) },
      { label: 'Cursor to Min', run: () => cursorTo('min', trace) },
      { label: 'Mark Label at Cursor A1', run: () => markLabel(trace), disabled: cursors.a1 === null },
      { sep: true, label: '' },
      { label: 'Hide ' + (trace.runCount > 1 ? 'This Run' : 'Trace'), run: () => setHidden(current => ({
        ...current, [activeSettings.id]: new Set(current[activeSettings.id]).add(trace.key),
      })) },
      { label: trace.fromMarker ? 'Delete (remove the schematic marker)' : 'Delete ' + trace.exprLabel,
        run: trace.fromMarker || trace.points ? undefined : () => setExtra(extra.filter(expr => expressionKey(expr) !== expressionKey(trace.expr))) },
      { sep: true, label: '' },
      ...common,
    ];
  };

  const menus: [string, [string, (() => void) | null, boolean?][]][] = [
    ['File', [['Export CSV…', active.visible.length ? exportCSV : null], ['Export PNG…', exportPNG], ['View Simulated Netlist', () => useStore.getState().setDialog('netlist')], ['Close Probe', () => useStore.setState({ probeOpen: false })]]],
    ['Edit', [['Delete All Traces', canEditTraces ? deleteTraces : null], ['Unhide All Traces', unhide]]],
    ['View', [['Fit', fit], ['Zoom In (X)', () => zoomX(0.5)], ['Zoom Out (X)', () => zoomX(2)]]],
    ['Simulation', [['Run (F11)', () => void simulate()], ['Examine Output', () => useStore.getState().setDialog('output')]]],
    ['Trace', [['Add Trace…', canEditTraces ? addTrace : null], ['Delete All Traces', canEditTraces ? deleteTraces : null],
      ['Information…', selTrace && !selTrace.points ? () => setDialog({ kind: 'info', trace: selTrace }) : null],
      ['Trace Property…', selTrace ? () => setDialog({ kind: 'property', trace: selTrace }) : null],
      ['Evaluate Measurement…', canEditTraces && active.visible.length ? () => setDialog({ kind: 'measure', trace: selTrace }) : null],
      ['Performance Analysis', canAnalyze ? togglePerformance : null],
      ...(plot.complex && !performance ? (['db', 'mag', 'phase'] as AcMode[]).map(mode => [
        'AC: ' + (mode === 'db' ? 'Magnitude (dB)' : mode === 'mag' ? 'Magnitude' : 'Phase (deg)'),
        () => setAcMode(mode), acMode === mode,
      ] as [string, () => void, boolean]) : [])]],
    ['Plot', [['Add Plot to Window', canEditTraces ? addPlot : null],
      ['Delete Plot', canEditTraces && panes.length > 1 ? deletePlot : null],
      ['Add Y Axis', canEditTraces && !activeSettings.dualY ? () => updateActive(pane => ({ ...pane, dualY: true }), 'Probe Y axis added') : null],
      ['Fourier', plot.kind === 'tran' ? () => { setGoal(null); setFourier(!spectrum); } : null, spectrum],
      ['Axis Settings…', settings], ['Black Background', () => setDark(!dark), dark]]],
    ['Tools', [['Cursor Display', toggleCursor, cursorOn],
      ['Cursor: Max', () => cursorTo('max')], ['Cursor: Min', () => cursorTo('min')],
      ['Cursor: Peak (next)', () => cursorTo('peak')], ['Cursor: Trough (next)', () => cursorTo('trough')],
      ['Label: Mark (at cursor A1)', cursors.a1 !== null ? () => markLabel() : null],
      ['Label: Delete All Marks', activeSettings.marks.length
        ? () => updateActive(pane => ({ ...pane, marks: [] }), 'Probe marks deleted') : null]]],
  ];

  const dialogTrace = dialog && 'trace' in dialog ? dialog.trace : undefined;
  return (
    <div className="probe" onMouseDown={() => setMenu(null)}>
      <div className="menubar probe-menubar" onMouseDown={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') setMenu(null); }}>
        {menus.map(([name, items]) => (
          <div key={name} className={'menu' + (menu === name ? ' open' : '')}>
            <span className="mlabel" role="button" tabIndex={0} aria-expanded={menu === name}
              onMouseDown={() => setMenu(menu === name ? null : name)} onMouseEnter={() => menu && setMenu(name)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMenu(menu === name ? null : name); } }}><u>{name[0]}</u>{name.slice(1)}</span>
            {menu === name && <div className="dropdown" role="menu">{items.map(([label, run, checked]) => {
              const invoke = () => { if (run) { setMenu(null); run(); } };
              return <div key={label} role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                aria-disabled={!run} aria-checked={checked} tabIndex={run ? 0 : undefined}
                className={'mitem' + (run ? '' : ' disabled')} onClick={invoke}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); invoke(); } }}>
                <span className="mcheck">{checked ? '✓' : ''}</span><span className="mtext">{label}</span><span className="mkey" />
              </div>;
            })}</div>}
          </div>
        ))}
      </div>
      <div className="probe-toolbar">
        {plots.length > 1 && <select aria-label="Analysis section" value={plotIndex}
          onChange={e => { setGoal(null); setFourier(false); setPlotIdx(+e.target.value); }}>
          {plots.map((p, index) => <option key={index} value={index}>{p.title}</option>)}
        </select>}
        {plot.complex && !performance && <select aria-label="AC display" value={acMode} onChange={e => setAcMode(e.target.value as AcMode)}>
          <option value="db">Magnitude (dB)</option><option value="mag">Magnitude</option><option value="phase">Phase (deg)</option>
        </select>}
        {performance
          ? <button onClick={() => setGoal(null)}>Return to Waveforms</button>
          : <button onClick={addTrace}>Add Trace…</button>}
        {!performance && views.length > 1 && <select aria-label="Active plot" value={active.settings.id} onChange={e => {
          const id = e.target.value;
          setActiveId(id);
          canvases.current.get(id)?.scrollIntoView({ block: 'nearest' });
        }}>{views.map((pane, index) => <option key={pane.settings.id} value={pane.settings.id}>Plot {index + 1}</option>)}</select>}
        <button onClick={fit}>Fit</button>
        <button onClick={() => zoomX(0.5)}>Zoom In</button>
        <button onClick={() => zoomX(2)}>Zoom Out</button>
        <button onClick={settings}>Axis…</button>
        <button className={cursorOn ? 'on' : ''} onClick={toggleCursor}>Cursor</button>
        <button onClick={exportCSV} disabled={!active.visible.length}>CSV</button>
        <button onClick={exportPNG}>PNG</button>
        <span className="probe-hover">{hover}</span>
        {stale && <span className="stale">Schematic changed since this simulation</span>}
      </div>
      <div className="probe-stack">
        {views.map((pane, index) => <div key={pane.settings.id} className={'probe-pane' + (pane === active ? ' active' : '')}
          aria-label={performance ? 'Performance plot' : 'Plot ' + (index + 1)} onMouseDown={() => setActiveId(pane.settings.id)}>
          <WaveformCanvas pane={pane} axis={axis} x={x} showRight={anyDual} showX={index === views.length - 1}
            dark={dark} cursors={cursors} cursorOn={cursorOn} domain={domain}
            selectedKey={selected?.pane === pane.settings.id ? selected.key : undefined}
            register={element => { if (element) canvases.current.set(pane.settings.id, element); else canvases.current.delete(pane.settings.id); }}
            onCursor={(position, second) => selectCursor(pane, position, second)} onSelect={trace => selectTrace(pane, trace)}
            onContext={(e, trace) => { selectTrace(pane, trace); setCtx({ x: e.clientX, y: e.clientY, trace }); }}
            onInfo={trace => { if (!trace.points) setDialog({ kind: 'info', trace }); }}
            onHover={setHover} onZoom={zoomX} onRange={setX} />
          <TraceLegend pane={pane} selectedKey={selected?.pane === pane.settings.id ? selected.key : undefined}
            dualY={pane.settings.dualY && canEditTraces} onSelect={trace => selectTrace(pane, trace)}
            onContext={(e, trace) => { e.preventDefault(); selectTrace(pane, trace); setCtx({ x: e.clientX, y: e.clientY, trace }); }}
            onEdit={trace => { if (!trace.fromMarker && !trace.points) setDialog({ kind: 'add', edit: trace.expr }); }} />
        </div>)}
      </div>
      <div className="probe-bottom">
        <div className="probe-log" aria-label="Simulation messages">
          {(result.steps ?? [{ label: '', ok: result.ok, plots: result.plots, errors: result.errors }]).map((step, index) => (
            <div key={index}>{step.label && <b>{step.label}: </b>}{step.plots.map(p => p.title + ' (' + p.vectors[0].re.length + ' pts)').join(', ')}{!step.ok && ' — FAILED: ' + (step.errors[0] ?? '')}</div>
          ))}
          <div>Simulation complete{result.steps && ' — ' + result.steps.filter(step => step.ok).length + '/' + result.steps.length + ' parametric runs'}</div>
        </div>
        {cursorOn && <CursorTable pane={active} selected={selTrace} cursors={cursors} axis={axis} xRes={xRes} />}
        <div className="probe-info">Start = {formatPrecise(x.min, xRes, axis.unit)}{'   '}End = {formatPrecise(x.max, xRes, axis.unit)}
          {selTrace && <>{'\n'}Selected: {selTrace.exprLabel}{selTrace.step && '   ' + selTrace.step.label}{'\n'}{selTrace.x.length} data points</>}
        </div>
      </div>
      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={contextItems(ctx.trace)} onClose={() => setCtx(null)} />}
      {dialog?.kind === 'info' && dialogTrace && <SectionInfoDialog t={{ ...dialogTrace, color: colorOf(active, dialogTrace), shown: dialogTrace.x.length }}
        deck={deck} resultTime={result.time} resultTemp={result.temp} onClose={closeDialog} />}
      {dialog?.kind === 'property' && dialogTrace && <TracePropDialog t={{ ...dialogTrace, shown: dialogTrace.x.length }}
        style={activeSettings.styles[dialogTrace.key] ?? {}} onClose={closeDialog}
        onOK={style => {
          updateActive(pane => ({ ...pane, styles: { ...pane.styles, [dialogTrace.key]: style } }), 'Probe trace style changed');
          closeDialog();
        }} />}
      {dialog?.kind === 'measure' && <MeasureDialog traces={active.visible.map(t => ({ ...t, color: colorOf(active, t), shown: t.x.length }))}
        initialExpr={dialogTrace?.exprLabel} onClose={closeDialog} />}
      {dialog?.kind === 'performance' && <PerformanceDialog
        expressions={[...new Set([...active.traces.map(t => t.expr), ...groups.flatMap(group => group.items)])]}
        initial={goal ?? { name: 'Max', expr: selTrace?.expr ?? active.visible[0]?.expr ?? '', args: [] }}
        validate={expr => {
          // An expression can be unavailable in one section while remaining valid in other sweep runs.
          let error: unknown;
          for (const run of runs) {
            if (!run.plot) continue;
            try { evaluateExpr(expr, run.plot, run.devices); return; } catch (failure) { error = failure; }
          }
          throw error ?? new Error('No sweep data is available');
        }}
        onPlot={value => { setGoal(value); closeDialog(); }} onClose={closeDialog} />}
      {dialog?.kind === 'axis' && <AxisDialog x={x} y={active.y} axis={axis} units={active.units}
        right={activeSettings.dualY && canEditTraces} onClose={closeDialog}
        onOK={(nextX, nextY) => { setView({ plot, domain, x: nextX, y: { ...viewHere?.y, [activeSettings.id]: nextY } }); closeDialog(); }} />}
      {dialog?.kind === 'add' && <AddTraceDialog plot={plot} devices={devices} initial={dialog.edit ?? ''} editing={!!dialog.edit}
        onClose={closeDialog} onOK={expr => {
          const list = dialog.edit ? extra.map(old => old === dialog.edit ? expr : old) : [...extra, expr];
          setExtra(list);
          closeDialog();
        }} />}
    </div>
  );
}

function TraceLegend({ pane, selectedKey, dualY, onSelect, onEdit, onContext }: {
  pane: DisplayPane; selectedKey?: string; dualY: boolean;
  onSelect: (trace: PTrace) => void; onEdit: (trace: PTrace) => void;
  onContext: (e: React.MouseEvent, trace: PTrace) => void;
}) {
  const groups = new Map<string, PTrace[]>();
  for (const trace of pane.traces) {
    const group = groups.get(trace.expr);
    if (group) group.push(trace); else groups.set(trace.expr, [trace]);
  }
  return <div className="probe-legend" aria-label="Trace legend">
    {!pane.traces.length && !pane.errors.length && <span className="muted">Use Add Trace… to plot a signal here.</span>}
    {[...groups.values()].map(group => {
      const first = group[0], selected = group.find(t => t.key === selectedKey);
      const off = (trace: PTrace) => !pane.visible.includes(trace);
      const side = pane.side(first);
      return <span key={first.key} className={'lg' + (group.every(off) ? ' off' : '')}>
        {group.length > 1 ? <>
          {group.slice(0, 10).map(trace => <span key={trace.key}
            className={'lg-sym' + (trace === selected ? ' sel' : '') + (off(trace) ? ' off' : '')}
            style={{ color: colorOf(pane, trace) }} data-tip={trace.label + '|Click to select, right-click for Information'}
            onClick={() => onSelect(trace)} onContextMenu={e => onContext(e, trace)}>{SYMBOLS[trace.runIdx % 10]}</span>)}
          {group.length > 10 && <span className="lg-more" title="Select additional runs on the plot">…</span>}
        </> : <span className="sw" style={{ background: colorOf(pane, first) }} />}
        <span className={'lg-label' + (selected ? ' sel' : '')} onClick={() => onSelect(selected ?? first)}
          onDoubleClick={() => onEdit(first)} onContextMenu={e => onContext(e, selected ?? first)}
          data-tip={first.exprLabel + '|Right-click for trace options'}>{first.exprLabel}
          {dualY && <span title={side === 'left' ? 'Left Y axis' : 'Right Y axis'}> [{side === 'left' ? 'L' : 'R'}]</span>}
        </span>
      </span>;
    })}
    {pane.errors.map(error => <span key={error} className="trace-err">⚠ {error}</span>)}
  </div>;
}

function CursorTable({ pane, selected, cursors, axis, xRes }: {
  pane: DisplayPane; selected?: PTrace; cursors: Cursors; axis: Axis; xRes: number;
}) {
  const traces = selected && pane.visible.includes(selected) ? [selected] : pane.visible.slice(0, 12);
  return <div className="probe-cursorpane" aria-label="Probe Cursor">
    <table className="cursor-box">
      <thead><tr><th>Trace</th><th>A1</th><th>A2</th><th>dif</th></tr></thead>
      <tbody>
        {traces.map(trace => {
          const at = (x: number | null) => x !== null && inTrace(trace, x) ? interpolate(trace, x) : NaN;
          const a = at(cursors.a1), b = at(cursors.a2);
          const fmt = (y: number) => Number.isFinite(y) ? formatEng(y, 6, trace.unit) : '—';
          return <tr key={trace.key}><td style={{ color: colorOf(pane, trace) }}>{trace.label}</td>
            <td>{fmt(a)}</td><td>{fmt(b)}</td><td>{fmt(a - b)}</td></tr>;
        })}
        <tr><td>{axis.label}</td>
          <td>{cursors.a1 !== null ? formatPrecise(cursors.a1, xRes, axis.unit) : '—'}</td>
          <td>{cursors.a2 !== null ? formatPrecise(cursors.a2, xRes, axis.unit) : '—'}</td>
          <td>{cursors.a1 !== null && cursors.a2 !== null ? 'Δ=' + formatPrecise(cursors.a1 - cursors.a2, xRes, axis.unit) : '—'}</td></tr>
      </tbody>
    </table>
  </div>;
}

function WaveformCanvas({
  pane, axis, x, showRight, showX, dark, cursors, cursorOn, domain, selectedKey,
  register, onCursor, onSelect, onContext, onInfo, onHover, onZoom, onRange,
}: {
  pane: DisplayPane; axis: Axis; x: Bounds; showRight: boolean; showX: boolean; dark: boolean;
  cursors: Cursors; cursorOn: boolean; domain: string; selectedKey?: string;
  register: (element: HTMLCanvasElement | null) => void;
  onCursor: (x: number, second: boolean) => void; onSelect: (trace?: PTrace) => void;
  onContext: (e: React.MouseEvent, trace?: PTrace) => void; onInfo: (trace: PTrace) => void;
  onHover: (value: string) => void; onZoom: (factor: number, center: number) => void; onRange: (x: Bounds) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: 150 });
  const [drag, setDrag] = useState<{ x0: number; x1: number } | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      setSize(current => current.w === w && current.h === h ? current : { w, h });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    register(canvas.current);
    return () => register(null);
  }, [pane.settings.id]);

  const left = 70, top = 12;
  const pw = Math.max(1, size.w - left - (showRight ? 70 : 16));
  const ph = Math.max(1, size.h - top - (showX ? 36 : 7));
  const bottom = top + ph, right = left + pw;
  const fx = axis.log ? Math.log10 : (value: number) => value;
  const minX = fx(x.min), spanX = fx(x.max) - minX;
  const sx = (value: number) => left + (fx(value) - minX) / spanX * pw;
  const sy = (value: number, side: AxisSide) => {
    const y = pane.y[side];
    return bottom - (value - y.min) / (y.max - y.min) * ph;
  };
  const ix = (px: number) => {
    const value = minX + (px - left) / pw * spanX;
    return axis.log ? 10 ** value : value;
  };

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = size.w * dpr;
    el.height = size.h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fg = dark ? '#fff' : '#000';
    g.fillStyle = dark ? '#000' : '#fff';
    g.fillRect(0, 0, size.w, size.h);
    g.font = '11px "Courier New", Courier, monospace';
    g.fillStyle = fg;
    g.lineWidth = 1;
    g.strokeStyle = dark ? '#5a5a5a' : '#c8c8c8';
    g.setLineDash([3, 3]);
    const line = (x0: number, y0: number, x1: number, y1: number) => {
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    };
    let xt: number[] = [], labels: string[] = [];
    if (axis.log) {
      const first = Math.floor(minX), last = Math.ceil(fx(x.max));
      for (let d = first; d <= last; d++) {
        const value = 10 ** d;
        if (value >= x.min && value <= x.max) xt.push(value);
        g.globalAlpha = 0.4;
        for (let k = 2; k < 10; k++) {
          const minor = value * k;
          if (minor >= x.min && minor <= x.max) line(sx(minor), top, sx(minor), bottom);
        }
        g.globalAlpha = 1;
      }
      labels = xt.map(value => formatEng(value, 3, axis.unit));
    } else {
      let step = 0;
      for (let target = Math.max(2, Math.floor(pw / 70)); target >= 2; target--) {
        const ticks = linearTicks(x.min, x.max, target);
        xt = ticks.ticks;
        step = ticks.step;
        labels = formatTicks(xt, step, axis.unit).labels;
        const widest = Math.max(...labels.map(label => g.measureText(label).width));
        if (xt.length < 2 || widest + 12 < sx(xt[1]) - sx(xt[0])) break;
      }
      if (xt.length > 1 && step > 0) {
        const minor = step / (Math.abs(step / 10 ** Math.floor(Math.log10(step)) - 2) < 1e-10 ? 4 : 5);
        const start = xt[0] - step;
        const count = Math.ceil((x.max - start) / minor);
        g.setLineDash([1, 3]);
        g.globalAlpha = 0.55;
        for (let i = 0; i <= Math.min(count, 1000); i++) {
          const value = start + i * minor;
          if (value >= x.min && value <= x.max) line(sx(value), top, sx(value), bottom);
        }
        g.globalAlpha = 1;
        g.setLineDash([3, 3]);
      }
    }
    g.textAlign = 'center';
    xt.forEach((value, index) => {
      const px = Math.round(sx(value)) + 0.5;
      line(px, top, px, bottom);
      if (showX) {
        const half = g.measureText(labels[index]).width / 2 + 2;
        g.fillText(labels[index], Math.min(Math.max(px, half), size.w - half), bottom + 14);
      }
    });
    const drawY = (side: AxisSide) => {
      const bounds = pane.y[side];
      const ticks = linearTicks(bounds.min, bounds.max, Math.max(2, Math.floor(ph / 40)));
      const values = formatTicks(ticks.ticks, ticks.step, pane.units[side]).labels;
      g.textAlign = side === 'left' ? 'right' : 'left';
      ticks.ticks.forEach((value, index) => {
        const py = Math.round(sy(value, side)) + 0.5;
        if (side === 'left') {
          line(left, py, right, py);
          g.fillText(values[index], left - 4, py + 4);
        } else {
          line(right, py, right + 4, py);
          g.fillText(values[index], right + 7, py + 4);
        }
      });
    };
    drawY('left');
    g.setLineDash([]);
    g.strokeStyle = fg;
    if (showRight && pane.settings.dualY) drawY('right');
    g.strokeRect(left + 0.5, top + 0.5, pw, ph);
    if (showX) {
      g.textAlign = 'center';
      g.fillText(axis.label, left + pw / 2, size.h - 6);
    }
    g.save();
    g.beginPath();
    g.rect(left, top, pw, ph);
    g.clip();
    for (const t of pane.visible) {
      const style = pane.settings.styles[t.key] ?? {};
      const side = pane.side(t), color = colorOf(pane, t);
      g.strokeStyle = color;
      g.lineWidth = style.width ?? 1.5;
      g.setLineDash(style.dash === 'dash' ? [6, 4] : style.dash === 'dot' ? [1.5, 3] : []);
      g.beginPath();
      let pen = false;
      for (let i = 0; i < t.x.length; i++) {
        const px = sx(t.x[i]), py = sy(t.y[i], side);
        if (!Number.isFinite(px) || !Number.isFinite(py)) { pen = false; continue; }
        if (pen) g.lineTo(px, py); else g.moveTo(px, py);
        pen = true;
      }
      g.stroke();
      g.setLineDash([]);
      if (t.points) {
        g.fillStyle = t.key === selectedKey ? fg : color;
        t.x.forEach((value, index) => { if (Number.isFinite(t.y[index])) g.fillRect(sx(value) - 2, sy(t.y[index], side) - 2, 4, 4); });
      } else {
        g.lineWidth = 1;
        if (t.runCount > 1 && style.symbols !== false) {
          for (let px = left + 12 + (t.runIdx * 11) % 105; px < right; px += 105) {
            const value = ix(px);
            if (!inTrace(t, value)) continue;
            const py = sy(interpolate(t, value), side);
            if (Number.isFinite(py)) drawSymbol(g, t.runIdx, px, py);
          }
        }
        if (t.key === selectedKey) {
          g.fillStyle = fg;
          for (let px = left + 40; px < right; px += 80) {
            const value = ix(px);
            if (!inTrace(t, value)) continue;
            const py = sy(interpolate(t, value), side);
            if (Number.isFinite(py)) g.fillRect(px - 3, py - 3, 6, 6);
          }
        }
      }
    }
    g.textAlign = 'left';
    g.fillStyle = fg;
    g.strokeStyle = fg;
    g.lineWidth = 1;
    for (const mark of pane.settings.marks) {
      if (mark.domain !== domain || mark.x < x.min || mark.x > x.max) continue;
      const trace = pane.visible.find(t => t.key === mark.trace);
      if (!trace || !inTrace(trace, mark.x)) continue;
      const value = interpolate(trace, mark.x), px = sx(mark.x), py = sy(value, pane.side(trace));
      if (!Number.isFinite(py) || py < top || py > bottom) continue;
      const label = '(' + formatPrecise(mark.x, (x.max - x.min) / 1e5, axis.unit) + ', ' + formatEng(value, 4, trace.unit) + ')';
      const width = g.measureText(label).width;
      const up = py - 24 > top, toRight = px + 12 + width < right;
      const lx = toRight ? px + 10 : px - 10 - width, ly = up ? py - 12 : py + 20;
      g.beginPath();
      g.arc(px, py, 2.5, 0, 2 * Math.PI);
      g.fill();
      line(px, py, toRight ? lx - 2 : lx + width + 2, up ? ly + 2 : ly - 10);
      g.fillText(label, lx, ly);
    }
    if (cursorOn) {
      const cursor = (value: number | null, dash: number[]) => {
        if (value === null || value < x.min || value > x.max) return;
        g.setLineDash(dash);
        line(sx(value), top, sx(value), bottom);
        g.setLineDash([]);
      };
      cursor(cursors.a1, [4, 2]);
      cursor(cursors.a2, [1, 2]);
    }
    if (drag) {
      g.fillStyle = dark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,255,0.12)';
      g.fillRect(Math.min(drag.x0, drag.x1), top, Math.abs(drag.x1 - drag.x0), ph);
    }
    g.restore();
  }, [size, x, axis, pane, dark, selectedKey, cursors, cursorOn, domain, drag, showX, showRight]);

  const traceAt = (px: number, py: number) => {
    let best: PTrace | undefined, distance = 6;
    const value = ix(px);
    for (const trace of pane.visible) {
      if (trace.points) {
        trace.x.forEach((sample, index) => {
          const d = Math.hypot(sx(sample) - px, sy(trace.y[index], pane.side(trace)) - py);
          if (d < distance) { best = trace; distance = d; }
        });
      }
      if (!inTrace(trace, value)) continue;
      const d = Math.abs(sy(interpolate(trace, value), pane.side(trace)) - py);
      if (d < distance) { best = trace; distance = d; }
    }
    return best;
  };

  return <div className="probe-body"><div className="probe-plot" ref={wrap}>
    <canvas ref={canvas} aria-label={pane.traces[0]?.points ? 'Performance analysis plot' : 'Waveform plot'}
      style={{ width: size.w, height: size.h }}
      onMouseDown={e => {
        const px = e.nativeEvent.offsetX;
        if (cursorOn && (e.button === 0 || e.button === 2)) onCursor(ix(px), e.button === 2);
        else if (e.button === 0) setDrag({ x0: px, x1: px });
      }}
      onMouseMove={e => {
        const { offsetX: px, offsetY: py } = e.nativeEvent;
        const value = formatPrecise(ix(px), (x.max - x.min) / 1e4, axis.unit);
        const yText = (side: AxisSide) => {
          const y = pane.y[side], span = y.max - y.min;
          return formatPrecise(y.max - (py - top) / ph * span, span / 1e4, pane.units[side]);
        };
        onHover('X=' + value + (showRight && pane.settings.dualY ? '  L=' + yText('left') + '  R=' + yText('right') : '  Y=' + yText('left')));
        if (drag) setDrag({ ...drag, x1: px });
      }}
      onMouseUp={e => {
        if (!drag) return;
        const { offsetX: px, offsetY: py } = e.nativeEvent;
        if (Math.abs(px - drag.x0) <= 5) onSelect(traceAt(px, py));
        else onRange({ min: ix(Math.max(left, Math.min(px, drag.x0))), max: ix(Math.min(right, Math.max(px, drag.x0))) });
        setDrag(null);
      }}
      onMouseLeave={() => { onHover(''); setDrag(null); }}
      onContextMenu={e => {
        e.preventDefault();
        if (!cursorOn) onContext(e, traceAt(e.nativeEvent.offsetX, e.nativeEvent.offsetY));
      }}
      onDoubleClick={e => { const t = traceAt(e.nativeEvent.offsetX, e.nativeEvent.offsetY); if (t) onInfo(t); }}
      onWheel={e => {
        if (e.ctrlKey || e.metaKey) onZoom(Math.exp(e.deltaY * 0.01), ix(e.nativeEvent.offsetX));
        else if (!axis.log && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          const delta = e.deltaX / pw * (x.max - x.min);
          const shift = Math.max(axis.bounds.min - x.min, Math.min(axis.bounds.max - x.max, delta));
          if (shift) onRange({ min: x.min + shift, max: x.max + shift });
        }
      }} />
  </div></div>;
}

function AxisDialog({ x, y, axis, units, right, onOK, onClose }: {
  x: Bounds; y: YBounds; axis: Axis; units: Record<AxisSide, string>; right: boolean;
  onOK: (x: Bounds, y: YBounds) => void; onClose: () => void;
}) {
  const [values, setValues] = useState({
    x0: String(x.min), x1: String(x.max), l0: String(y.left.min), l1: String(y.left.max),
    r0: String(y.right.min), r1: String(y.right.max),
  });
  const parse = (key: keyof typeof values, unit: string) => {
    const input = values[key].trim().replace('µ', 'u');
    return parseSpiceNumber(unit && input.endsWith(unit) ? input.slice(0, -unit.length) : input);
  };
  const pair = (low: keyof typeof values, high: keyof typeof values, unit: string) => {
    const min = parse(low, unit), max = parse(high, unit);
    return { min: min.value, max: max.value, valid: min.ok && max.ok && min.value < max.value };
  };
  const xs = pair('x0', 'x1', axis.unit), left = pair('l0', 'l1', units.left), rhs = pair('r0', 'r1', units.right);
  const ok = xs.valid && (!axis.log || xs.min > 0) && left.valid && (!right || rhs.valid);
  const fields = (name: string, low: keyof typeof values, high: keyof typeof values) =>
    <fieldset><legend>{name}</legend>{([low, high] as const).map((key, index) => <div className="row" key={key}>
      <label htmlFor={'probe-bound-' + key}>{index === 0 ? 'From' : 'To'}</label>
      <input id={'probe-bound-' + key} value={values[key]} onChange={e => setValues({ ...values, [key]: e.target.value })} />
    </div>)}</fieldset>;
  return <div className="modal-back" onMouseDown={onClose}>
    <div className="dialog" role="dialog" aria-label="Axis Settings" style={{ width: 340 }} onMouseDown={e => e.stopPropagation()}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="dlg-title">Axis Settings<button className="dlg-x" aria-label="Close" onClick={onClose}>×</button></div>
      <div className="dlg-body">
        {fields('Shared X Axis' + (axis.unit ? ' (' + axis.unit + ')' : ''), 'x0', 'x1')}
        {fields((right ? 'Left ' : '') + 'Y Axis' + (units.left ? ' (' + units.left + ')' : ''), 'l0', 'l1')}
        {right && fields('Right Y Axis' + (units.right ? ' (' + units.right + ')' : ''), 'r0', 'r1')}
        {!ok && <div className="trace-err">Enter valid ranges with From &lt; To{axis.log ? ' and positive X values' : ''}.</div>}
      </div>
      <div className="dlg-buttons">
        <button className="default" disabled={!ok} onClick={() => onOK(xs, { left, right: rhs })}>OK</button>
        <button onClick={onClose}>Cancel</button>
      </div>
    </div>
  </div>;
}

const QUICK = ['+', '-', '*', '/', '(', ')', 'DB(', 'P(', 'M(', 'ABS(', 'SQRT('];

/** PSpice-style Add Traces dialog: categorized signal list + editable Trace Expression. */
function AddTraceDialog({ plot, devices, initial, editing, onOK, onClose }: {
  plot: Plot; devices: ReturnType<typeof parseDeckDevices>; initial: string; editing: boolean; onOK: (expr: string) => void; onClose: () => void;
}) {
  const [expr, setExpr] = useState(initial);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('');
  const inp = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => availableTraces(plot, devices), [plot, devices]);
  const insert = (t: string) => {
    const el = inp.current, a = el?.selectionStart ?? expr.length, b = el?.selectionEnd ?? expr.length;
    const next = expr.slice(0, a) + t + expr.slice(b);
    setExpr(next); setErr('');
    requestAnimationFrame(() => { el?.focus(); const c = a + t.length; el?.setSelectionRange(c, c); });
  };
  const submit = (e = expr) => {
    const x = e.trim().replace(/\s+/g, ' ');
    try { evaluateExpr(x, plot, devices); onOK(x); } catch (ex) { setErr((ex as Error).message); }
  };
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="dialog" role="dialog" aria-label="Add Traces" onMouseDown={e => e.stopPropagation()} style={{ width: 520 }}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <div className="dlg-title">{editing ? 'Modify Trace' : 'Add Traces'}<button className="dlg-x" onClick={onClose}>×</button></div>
        <div className="dlg-body">
          <div className="row"><label style={{ width: 60 }}>Filter:</label><input value={filter} onChange={e => setFilter(e.target.value)} placeholder="e.g. R1" style={{ flex: 1 }} /></div>
          <div className="listbox trace-list">
            {groups.map(g => {
              const items = g.items.filter(i => i.toLowerCase().includes(filter.toLowerCase()));
              return items.length ? <div key={g.title}><div className="lh">{g.title}</div>
                {items.map(i => <div key={i} className="li" data-tip={`${i}|Click: insert into the expression. Double-click: add as a trace.`} onClick={() => insert(i)} onDoubleClick={() => submit(i)}>{i}</div>)}</div> : null;
            })}
          </div>
          <div className="quick">{QUICK.map(q => <button key={q} onClick={() => insert(q)}>{q}</button>)}</div>
          <div className="row"><label style={{ width: 100 }}>Trace Expression:</label>
            <input ref={inp} autoFocus value={expr} className={err ? 'bad' : ''} style={{ flex: 1, fontFamily: 'Menlo, monospace' }}
              onChange={e => { setExpr(e.target.value); setErr(''); }} onKeyDown={e => { if (e.key === 'Enter') submit(); }} />
          </div>
          {err ? <div className="trace-err">{err}</div> : <div className="muted">Examples: V(2)-V(1) · V(R1) (across R1) · I(R1) · W(R1) (power) · DB(V(OUT)/V(IN)) · 1k*I(R1). I(x) is into pin 1 / +.</div>}
        </div>
        <div className="dlg-buttons"><button className="default" disabled={!expr.trim()} onClick={() => submit()}>OK</button><button onClick={onClose}>Cancel</button></div>
      </div>
    </div>
  );
}
