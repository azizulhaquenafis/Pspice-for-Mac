// Runs a hand-written .cir deck. Applies the same PSpice IC= semantics as schematicSim.ts:
// if .TRAN has no UIC and top-level C/L lines carry IC=, the bias point is computed with those
// elements held (pass 1) and the transient starts from that state with UIC (pass 2).
import { translateDeck, PrintSpec } from '../core/deckTranslate';
import { parseSpiceNumber, spiceNum, formatEng } from '../core/units';
import { Plot, SimulationEngine, SimResult, SimStep, Vector, getVector } from './types';

/** Stack N genuine ngspice `.op` Plots across a swept parameter into one `dc` Plot. */
export function stackOpPlotsAsDcSweep(paramName: string, values: number[], ops: Plot[]): Plot {
  const xName = paramName.trim().toLowerCase();
  const n = values.length;
  const vecNames: { name: string; type: string }[] = [];
  const seen = new Set<string>();
  for (const op of ops) {
    for (const v of op.vectors) {
      const k = v.name.toLowerCase();
      if (!seen.has(k)) { seen.add(k); vecNames.push({ name: v.name, type: v.type }); }
    }
  }
  const vectors: Vector[] = [
    { name: xName, type: 'param', re: Float64Array.from(values) },
    ...vecNames.map(({ name, type }) => {
      const re = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const vec = getVector(ops[i], name);
        re[i] = vec && vec.re.length ? vec.re[0] : NaN;
      }
      return { name, type, re };
    }),
  ];
  return { title: `DC Sweep (${paramName})`, kind: 'dc', complex: false, vectors };
}

function overrideParamInDeck(deckText: string, paramName: string, value: number): string {
  const lines = deckText.split('\n');
  const nameRe = new RegExp(`(^|\\s)${paramName}\\s*=\\s*\\S+`, 'i');
  const body = lines.map((l, k) => {
    if (k === 0) return l;
    if (/^\s*\.param\b/i.test(l) && nameRe.test(l)) {
      const rest = l.replace(/^\s*\.param\s*/i, '').replace(nameRe, ' ').trim();
      return rest ? `.param ${rest}` : `* (dc-param) ${l}`;
    }
    return l;
  });
  body.splice(1, 0, `.param ${paramName}=${spiceNum(value)}`);
  return body.join('\n');
}

function makeOpOnlyDeck(deckText: string): string {
  const lines = deckText.split('\n').map((l, idx) => {
    if (idx === 0) return l;
    if (/^\s*\.(op|tran|dc|ac|meas|measure)\b/i.test(l)) return `* (dc-param-op) ${l}`;
    if (/^\s*\.end\s*$/i.test(l)) return '.op\n.end';
    return l;
  });
  return lines.join('\n');
}

async function runDcParamOnDeck(
  deckText: string, paramName: string, values: number[], engine: SimulationEngine, signal?: AbortSignal,
  onProgress?: (i: number, n: number, label: string) => void,
): Promise<{ ok: boolean; plot?: Plot; log: string; errors: string[]; elapsedMs: number }> {
  const opDeck = makeOpOnlyDeck(deckText);
  const ops: Plot[] = [];
  let log = '', elapsedMs = 0;
  for (let i = 0; i < values.length; i++) {
    if (signal?.aborted) return { ok: false, log, errors: ['Simulation cancelled'], elapsedMs };
    const v = values[i];
    onProgress?.(i + 1, values.length, `${paramName} = ${formatEng(v, 5)}`);
    const d = overrideParamInDeck(opDeck, paramName, v);
    const r = await engine.run(d, signal);
    elapsedMs += r.elapsedMs;
    if (!r.ok) return { ok: false, log: log + r.log, errors: r.errors, elapsedMs };
    const op = r.plots.find(p => p.kind === 'op');
    if (!op) return { ok: false, log: log + r.log, errors: [`DC PARAM ${paramName}=${v}: operating point failed`], elapsedMs };
    ops.push(op);
    if (i === 0) log = r.log;
  }
  return { ok: true, plot: stackOpPlotsAsDcSweep(paramName, values, ops), log, errors: [], elapsedMs };
}

export interface Measurement { name: string; value: number; step?: string }
export interface DeckRun { result: SimResult; deck: string; notes: string[]; measurements: Measurement[]; probes: string[]; prints: PrintSpec[] }

interface Reactive { idx: number; name: string; n1: string; n2: string; rest: string; ic: number | null }

type Once = { result: SimResult; deck: string; notes: string[] };

/** Run a translated deck once (with the PSpice-style IC passes when needed). */
async function runTranslated(text: string, engine: SimulationEngine, signal?: AbortSignal): Promise<Once> {
  const tr = { text, notes: [] as string[] };
  const fail = (errors: string[], deck = tr.text): Once => ({ result: { ok: false, plots: [], log: '', errors, elapsedMs: 0 }, deck, notes: tr.notes });
  const lines = tr.text.split('\n');
  const tranIdx = lines.findIndex(l => /^\s*\.tran\b/i.test(l));
  const uic = tranIdx >= 0 && /\buic\b/i.test(lines[tranIdx]);
  const reactive: Reactive[] = [];
  let depth = 0;
  lines.forEach((l, idx) => {
    if (idx === 0) return;
    if (/^\s*\.subckt\b/i.test(l)) depth++;
    else if (/^\s*\.ends\b/i.test(l)) depth--;
    const m = depth === 0 && /^\s*([cl]\S*)\s+(\S+)\s+(\S+)\s+(.*)$/i.exec(l);
    if (!m) return;
    const icm = /\bic\s*=\s*(\S+)/i.exec(m[4]);
    const ic = icm ? parseSpiceNumber(icm[1]) : null;
    reactive.push({ idx, name: m[1], n1: m[2], n2: m[3], rest: m[4].replace(/\bic\s*=\s*\S+/i, '').trim(), ic: ic?.ok ? ic.value : null });
  });
  if (tranIdx < 0 || uic || !reactive.some(r => r.ic !== null)) {
    return { result: await engine.run(tr.text, signal), deck: tr.text, notes: [] };
  }

  const isAnalysis = (l: string) => /^\s*\.(op|tran|dc|ac)\b/i.test(l);
  const p1 = lines.map((l, idx) => {
    const r = reactive.find(r => r.idx === idx);
    if (r && r.ic !== null) {
      return /^c/i.test(r.name)
        ? `R__IC_${r.name} ${r.n1} __ic_${r.name} 0.001\nV__IC_${r.name} __ic_${r.name} ${r.n2} DC ${spiceNum(r.ic)}`
        : `I__IC_${r.name} ${r.n1} ${r.n2} DC ${spiceNum(r.ic)}`;
    }
    if (isAnalysis(l)) return `* (pass 1) ${l}`;
    if (/^\s*\.end\s*$/i.test(l)) return '.op\n.end';
    return l;
  });
  p1.splice(1, 0, '* Pass 1: bias point with IC= attributes held (PSpice semantics)');
  const p1Text = p1.join('\n');
  const r1 = await engine.run(p1Text, signal);
  const op = r1.plots.find(p => p.kind === 'op');
  if (!r1.ok || !op) return { result: { ...r1, ok: false, errors: ['Bias point with initial conditions failed', ...r1.errors] }, deck: p1Text, notes: [] };
  const volt = (n: string) => (n === '0' || n.toLowerCase() === 'gnd') ? 0 : getVector(op, `v(${n})`)?.re[0];

  let p2 = [...lines];
  for (const r of reactive) {
    let st = r.ic;
    if (st === null) st = /^c/i.test(r.name)
      ? (volt(r.n1) ?? NaN) - (volt(r.n2) ?? NaN)
      : getVector(op, `i(@${r.name.toLowerCase()}[i])`)?.re[0] ?? NaN;
    if (!isFinite(st)) return fail([`Could not determine initial state of ${r.name} from the bias point`], p1Text);
    p2[r.idx] = `${r.name} ${r.n1} ${r.n2} ${r.rest} IC=${spiceNum(st)}`;
  }
  p2[tranIdx] = `${lines[tranIdx]} UIC`;
  p2 = p2.filter(l => !/^\s*\.op\b/i.test(l));
  p2.splice(1, 0, '* Pass 2: transient from the IC-constrained bias point (UIC with computed IC= values)');
  const p2Text = p2.join('\n');
  const r2 = await engine.run(p2Text, signal);
  return {
    result: { ...r2, plots: [op, ...r2.plots.filter(p => p.kind !== 'op')], log: r1.log + '\n' + r2.log, elapsedMs: r1.elapsedMs + r2.elapsedMs },
    deck: `${p1Text}\n${p2Text}`,
    notes: ['IC= attributes applied PSpice-style (bias point with ICs held, then transient with UIC).'],
  };
}

export async function runDeck(text: string, engine: SimulationEngine, signal?: AbortSignal,
  onProgress?: (i: number, n: number, label: string) => void): Promise<DeckRun> {
  const tr = translateDeck(text);
  if (tr.errors.length) return { result: { ok: false, plots: [], log: '', errors: tr.errors, elapsedMs: 0 }, deck: tr.text, notes: tr.notes, measurements: [], probes: tr.probes, prints: tr.prints };
  const measure = (log: string, step?: string): Measurement[] => tr.measures.flatMap(name => {
    const m = new RegExp(`^\\s*${name}\\s*=\\s*([-+]?[\\d.]+(?:e[-+]?\\d+)?)`, 'im').exec(log);
    return m ? [{ name, value: parseFloat(m[1]), step }] : [];
  });
  if (!tr.step) {
    const hasOtherAn = tr.text.split('\n').some((l, idx) => idx > 0 && /^\s*\.(op|tran|dc|ac)\b/i.test(l));
    let basePlots: Plot[] = [], baseLog = '', baseDeck = tr.text, baseElapsed = 0, baseNotes: string[] = [];
    if (hasOtherAn) {
      const r = await runTranslated(tr.text, engine, signal);
      if (!r.result.ok) {
        return { result: { ...r.result, errors: mapErrors(r.result.errors, text) }, deck: r.deck, notes: [...tr.notes, ...r.notes], measurements: measure(r.result.log), probes: tr.probes, prints: tr.prints };
      }
      basePlots = r.result.plots; baseLog = r.result.log; baseDeck = r.deck; baseElapsed = r.result.elapsedMs; baseNotes = r.notes;
    }
    if (tr.dcParam) {
      const dp = await runDcParamOnDeck(tr.text, tr.dcParam.name, tr.dcParam.values, engine, signal, onProgress);
      if (!dp.ok || !dp.plot) {
        return { result: { ok: false, plots: basePlots, log: baseLog + '\n' + dp.log, errors: mapErrors(dp.errors, text), elapsedMs: baseElapsed + dp.elapsedMs }, deck: baseDeck, notes: [...tr.notes, ...baseNotes], measurements: measure(baseLog), probes: tr.probes, prints: tr.prints };
      }
      return {
        result: { ok: true, plots: [...basePlots, dp.plot], log: (baseLog ? baseLog + '\n' : '') + dp.log, errors: [], elapsedMs: baseElapsed + dp.elapsedMs },
        deck: baseDeck, notes: [...tr.notes, ...baseNotes], measurements: measure(baseLog), probes: tr.probes, prints: tr.prints,
      };
    }
    return {
      result: { ok: true, plots: basePlots, log: baseLog, errors: [], elapsedMs: baseElapsed },
      deck: baseDeck, notes: [...tr.notes, ...baseNotes], measurements: measure(baseLog), probes: tr.probes, prints: tr.prints,
    };
  }
  // .STEP: one independent ngspice run per value
  const st = tr.step;
  const steps: SimStep[] = [], measurements: Measurement[] = [];
  let log = '', deck = '', elapsed = 0;
  const notes = [...tr.notes];
  for (let i = 0; i < st.values.length; i++) {
    if (signal?.aborted) break;
    const v = st.values[i];
    const label = st.kind === 'temp' ? `TEMP = ${formatEng(v, 5)}` : `${st.name} = ${formatEng(v, 5)}`;
    onProgress?.(i + 1, st.values.length, label);
    const lines = tr.text.split('\n');
    const nameRe = new RegExp(`(^|\\s)${st.kind === 'temp' ? '' : st.name}\\s*=\\s*\\S+`, 'i');
    const body = lines.map((l, k) => {
      if (k === 0) return l;
      if (st.kind === 'temp' && /^\s*\.temp\b/i.test(l)) return `* (stepped) ${l}`;
      if (st.kind === 'param' && /^\s*\.param\b/i.test(l) && nameRe.test(l)) {
        const rest = l.replace(/^\s*\.param\s*/i, '').replace(nameRe, ' ').trim();
        return rest ? `.param ${rest}` : `* (stepped) ${l}`;
      }
      return l;
    });
    body.splice(1, 0, st.kind === 'temp' ? `.temp ${spiceNum(v)}` : `.param ${st.name}=${spiceNum(v)}`);
    const r = await runTranslated(body.join('\n'), engine, signal);
    if (i === 0) notes.push(...r.notes);
    const tempLine = /^\s*\.temp\s+(\S+)/im.exec(body.join('\n'));
    steps.push({ label, value: v, ok: r.result.ok, plots: r.result.plots, errors: mapErrors(r.result.errors, text),
      sweep: { kind: st.kind, name: st.kind === 'temp' ? 'TEMP' : st.name },
      temp: st.kind === 'temp' ? v : tempLine ? parseFloat(tempLine[1]) : 27, time: Date.now(), deck: r.deck });
    measurements.push(...measure(r.result.log, label));
    log += `\n===== Run ${i + 1}/${st.values.length}: ${label} =====\n${r.result.log}`;
    deck += `* ===== Run ${i + 1}/${st.values.length}: ${label} =====\n${r.deck}\n`;
    elapsed += r.result.elapsedMs;
  }
  const first = steps.find(s => s.ok);
  const errors = signal?.aborted ? ['Simulation cancelled'] : steps.filter(s => !s.ok).map(s => `${s.label}: ${s.errors[0] ?? 'failed'}`);
  return { result: { ok: !!first && !signal?.aborted, plots: first?.plots ?? [], log, errors, elapsedMs: elapsed, steps }, deck, notes, measurements, probes: tr.probes, prints: tr.prints };
}

/** Prefix ngspice errors with the editor line they refer to, when the offending line can be found. */
export function mapErrors(errors: string[], text: string): string[] {
  const lines = text.split('\n').map(l => l.trim().toLowerCase());
  return errors.map(e => {
    const m = /(?:line \d+[^:]*:|:)\s*(.+)$/i.exec(e);
    const snippet = m?.[1]?.trim().toLowerCase();
    if (snippet && snippet.length > 3) {
      const idx = lines.findIndex((l, i) => i > 0 && l && (l === snippet || l.startsWith(snippet) || snippet.startsWith(l.split(/\s+/).slice(0, 3).join(' '))));
      if (idx > 0 && !/^line \d+:/i.test(e)) return `Line ${idx + 1}: ${e}`;
    }
    return e;
  });
}
