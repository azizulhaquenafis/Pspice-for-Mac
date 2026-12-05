// Authentic PSpice 9.2 style ASCII Output File (.out) generator.
// Every single numeric value comes strictly from genuine ngspice simulation vectors.

import { PrintSpec } from '../core/deckTranslate';
import { evaluateExpr, parseDeckDevices } from './expr';
import { Measurement } from './netlistSim';
import { Plot, SimResult, getVector } from './types';
import { parseSpiceNumber } from '../core/units';

const BAR = '*'.repeat(78);
function deckTemperature(deck: string): number | undefined {
  const arg = /^[ \t]*\.temp[ \t]+(\S+)/im.exec(deck)?.[1];
  if (arg) {
    const parsed = parseSpiceNumber(arg);
    if (parsed.ok) return parsed.value;
  }
}

/** Format a number in classic PSpice 9.2 scientific notation, e.g. 2.000E+01, -2.000E+00, 1.333E-03. */
export function fmtPspiceSci(v: number): string {
  if (!Number.isFinite(v)) return '       NaN';
  if (Math.abs(v) < 1e-30) v = 0;
  const s = v.toExponential(3).toUpperCase();
  // Ensure 2-digit exponent like PSpice (E+01, E-03, E+00)
  return s.replace(/E([+-])(\d)$/, 'E$10$2');
}

/** Format a bias-point node voltage in PSpice 9.2 style (fixed 4 decimals or sci for tiny/huge). */
function fmtBiasV(v: number): string {
  if (!Number.isFinite(v)) return 'NaN';
  if (Math.abs(v) < 1e-30) return '0.0000';
  if (Math.abs(v) >= 1e-3 && Math.abs(v) < 1e5) return v.toFixed(4);
  return fmtPspiceSci(v);
}

function pspiceStamp(ts: number): string {
  const d = new Date(ts);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${p2(d.getMonth() + 1)}/${p2(d.getDate())}/${p2(d.getFullYear() % 100)} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}

function headerBanner(stamp: string, title: string, section: string, temp: number): string[] {
  return [
    `**** ${stamp} ********* OpenSpice 9.2 (ngspice-46) ******** ID# 0 ********`,
    '',
    ` ${title}`,
    '',
    ` ****     ${section.padEnd(36)}TEMPERATURE = ${temp.toFixed(3).padStart(8)} DEG C`,
    '',
    BAR,
    '',
  ];
}

function sweepVarLabel(plot: Plot, deck: string): string {
  if (plot.kind === 'tran') return 'TIME';
  if (plot.kind === 'ac') return 'FREQ';
  if (plot.kind === 'dc') {
    if (plot.vectors[0]?.type === 'param') return plot.vectors[0].name.toUpperCase();
    const m = /^\s*\.dc\s+(?:lin\s+)?(\S+)/im.exec(deck);
    if (m && !/^param$/i.test(m[1])) return m[1];
    const vn = plot.vectors[0]?.name ?? 'SWEEP';
    return vn.replace(/^v\((.+)-sweep\)$/i, '$1').replace(/^v-sweep$/i, 'V_SWEEP');
  }
  return plot.vectors[0]?.name ?? 'X';
}

function formatBiasSection(op: Plot, deck: string, stamp: string, title: string, temp: number): string[] {
  const lines = headerBanner(stamp, title, 'SMALL SIGNAL BIAS SOLUTION', temp);
  const devices = parseDeckDevices(deck);

  // 1. Node voltages (4 pairs per row, matching PSpice 9.2)
  const nodes = op.vectors
    .filter(v => /^v\(/i.test(v.name) && !v.name.includes('__'))
    .map(v => ({
      name: v.name.replace(/^v\((.*)\)$/i, '$1').toUpperCase(),
      val: v.re[0],
    }));

  if (nodes.length > 0) {
    lines.push(' NODE   VOLTAGE     NODE   VOLTAGE     NODE   VOLTAGE     NODE   VOLTAGE');
    lines.push('');
    for (let i = 0; i < nodes.length; i += 4) {
      const cells = nodes.slice(i, i + 4).map(n => {
        const tag = `(${n.name})`.padStart(6);
        const val = fmtBiasV(n.val).padStart(10);
        return `${tag} ${val}`;
      });
      lines.push(cells.join('  '));
    }
    lines.push('');
  }

  // 2. Independent voltage source currents & total DC power dissipation
  const vSources: { name: string; current: number; vDrop: number }[] = [];
  const iSources: { name: string; current: number; vDrop: number }[] = [];
  const nodeV = (node: string) => {
    if (node === '0' || node.toLowerCase() === 'gnd') return 0;
    return getVector(op, `v(${node})`)?.re[0] ?? 0;
  };

  for (const d of devices.values()) {
    const letter = d.name[0].toLowerCase();
    if (letter === 'v') {
      const iv = getVector(op, `i(${d.name.toLowerCase()})`);
      if (iv) {
        vSources.push({
          name: d.name,
          current: iv.re[0],
          vDrop: nodeV(d.nodes[0]) - nodeV(d.nodes[1]),
        });
      }
    } else if (letter === 'i') {
      const ii = getVector(op, `i(@${d.name.toLowerCase()}[current])`);
      if (ii) {
        iSources.push({
          name: d.name,
          current: ii.re[0],
          vDrop: nodeV(d.nodes[0]) - nodeV(d.nodes[1]),
        });
      }
    }
  }

  if (vSources.length > 0) {
    lines.push('');
    lines.push('    VOLTAGE SOURCE CURRENTS');
    lines.push('    NAME         CURRENT');
    lines.push('');
    for (const s of vSources) {
      lines.push(`    ${s.name.padEnd(10)} ${fmtPspiceSci(s.current).padStart(12)}`);
    }
  }

  let totalPower = 0;
  for (const s of vSources) totalPower += -s.vDrop * s.current;
  for (const s of iSources) totalPower += -s.vDrop * s.current;
  if (vSources.length > 0 || iSources.length > 0) {
    lines.push('');
    lines.push(`    TOTAL POWER DISSIPATION   ${fmtPspiceSci(totalPower)}  WATTS`);
  }

  // 3. Branch currents summary (R/C/L/D/I/E/F/G/H/S) for quick verification
  const branches: { name: string; current: number }[] = [];
  for (const d of devices.values()) {
    const l = d.name[0].toLowerCase();
    if (l === 'v') continue;
    const vecName =
      l === 'i' ? `i(@${d.name.toLowerCase()}[current])`
        : l === 'd' ? `i(@${d.name.toLowerCase()}[id])`
          : l === 'e' || l === 'h' ? `i(${d.name.toLowerCase()})`
            : `i(@${d.name.toLowerCase()}[i])`;
    const vec = getVector(op, vecName);
    if (vec) branches.push({ name: d.name, current: vec.re[0] });
  }
  if (branches.length > 0) {
    lines.push('');
    lines.push('    BRANCH CURRENTS (INTO PIN 1 / +)');
    lines.push('    NAME         CURRENT');
    lines.push('');
    for (const b of branches) {
      lines.push(`    ${b.name.padEnd(10)} ${fmtPspiceSci(b.current).padStart(12)}`);
    }
  }

  lines.push('');
  return lines;
}

const MAX_PRINT_ROWS = 2000;

function formatPrintTable(
  plot: Plot,
  deck: string,
  exprs: string[],
  stamp: string,
  title: string,
  temp: number,
  stepLabel?: string,
): string[] {
  const section =
    plot.kind === 'dc' ? 'DC TRANSFER CURVES'
      : plot.kind === 'tran' ? 'TRANSIENT ANALYSIS'
        : plot.kind === 'ac' ? 'AC ANALYSIS'
          : 'OPERATING POINT';
  const devices = parseDeckDevices(deck);
  const xs = plot.vectors[0].re;
  const xHeader = sweepVarLabel(plot, deck);
  const colW = 13;

  // Split into PSpice-style blocks of up to 4 value columns (+ 1 sweep column = 5 columns = ~70 chars)
  const out: string[] = [];
  for (let start = 0; start < exprs.length; start += 4) {
    const chunk = exprs.slice(start, start + 4);
    out.push(...headerBanner(stamp, stepLabel ? `${title}   [${stepLabel}]` : title, section, temp));

    const evaluated = chunk.map(expr => {
      try {
        const val = evaluateExpr(expr, plot, devices);
        // If complex (raw V(x) in AC without VM/VP), print magnitude like PSpice default
        const arr = val.im
          ? Float64Array.from(val.re, (r, idx) => Math.hypot(r, val.im![idx]))
          : val.re;
        return { expr, arr, err: null as string | null };
      } catch (e) {
        return { expr, arr: null as Float64Array | null, err: (e as Error).message };
      }
    });

    const headerRow = [
      xHeader.padEnd(colW),
      ...evaluated.map(c => c.expr.padStart(colW)),
    ].join(' ');
    out.push(' ' + headerRow);
    out.push('');

    const errs = evaluated.filter(c => c.err);
    for (const e of errs) out.push(` * Warning: cannot evaluate ${e.expr}: ${e.err}`);

    const nRows = Math.min(xs.length, MAX_PRINT_ROWS);
    for (let i = 0; i < nRows; i++) {
      const row = [
        fmtPspiceSci(xs[i]).padStart(colW),
        ...evaluated.map(c => (c.arr ? fmtPspiceSci(c.arr[Math.min(i, c.arr.length - 1)]) : '      ERROR').padStart(colW)),
      ].join(' ');
      out.push(' ' + row);
    }
    if (xs.length > MAX_PRINT_ROWS) {
      out.push(` ... (${xs.length - MAX_PRINT_ROWS} additional rows truncated; view full waveform in Probe)`);
    }
    out.push('');
  }
  return out;
}

export interface PspiceOutInput {
  title: string;
  sourceDeck: string;
  result: SimResult;
  prints?: PrintSpec[];
  measurements?: Measurement[];
  notes?: string[];
}

/** Generate a complete PSpice 9.2 style .OUT text report from real ngspice simulation results. */
export function generatePspiceOut(input: PspiceOutInput): string {
  const { sourceDeck, result, prints = [], measurements = [], notes = [] } = input;
  const deckLines = sourceDeck.replace(/\r\n?/g, '\n').split('\n');
  const title = (deckLines[0]?.trim() || input.title || 'OpenSpice Circuit').replace(/^\*\s*/, '');
  const stamp = pspiceStamp(result.time ?? Date.now());
  const temp = result.temp ?? deckTemperature(sourceDeck) ?? 27;

  const lines: string[] = [
    `**** ${stamp} ********* OpenSpice 9.2 (ngspice-46) ******** ID# 0 ********`,
    '',
    ` ${title}`,
    '',
    ' ****     CIRCUIT DESCRIPTION',
    '',
    BAR,
    '',
    ...deckLines.map(l => (l.length ? l : '')),
    '',
  ];

  if (notes.length > 0) {
    lines.push(' ****     TRANSLATION / RUN NOTES');
    lines.push('');
    for (const n of notes) lines.push(` * ${n}`);
    lines.push('');
  }

  if (!result.ok || result.errors.length > 0) {
    lines.push(' ****     SIMULATION ERRORS');
    lines.push('');
    for (const e of result.errors) lines.push(` ERROR -- ${e}`);
    lines.push('');
  }

  const runEntries = result.steps?.length
    ? result.steps.filter(s => s.ok).map(s => ({
        label: s.label,
        temp: (s.deck ? deckTemperature(s.deck) : undefined) ?? s.temp ?? temp,
        deck: s.deck ?? sourceDeck,
        plots: s.plots,
      }))
    : result.ok
      ? [{ label: undefined as string | undefined, temp, deck: sourceDeck, plots: result.plots }]
      : [];

  for (const entry of runEntries) {
    const heading = entry.label ? `${title}   [${entry.label}]` : title;
    const op = entry.plots.find(p => p.kind === 'op');
    if (op) {
      lines.push(...formatBiasSection(op, entry.deck, stamp, heading, entry.temp));
    }
    for (const plot of entry.plots) {
      const bare = (name: string) => name.replace(/^[vi]\((.*)\)$/i, '$1');
      const scalar = (name: string, value: number) => ` ${name.padEnd(38)} ${fmtPspiceSci(value)}`;
      if (plot.title === 'Transfer Function') {
        lines.push(...headerBanner(stamp, heading, 'SMALL-SIGNAL TRANSFER FUNCTION', entry.temp));
        for (const vector of plot.vectors) {
          const name = bare(vector.name);
          const label = name === 'transfer_function' ? 'Transfer function (gain)'
            : /input_impedance/i.test(name) ? 'Input resistance (ohms)'
              : /output_impedance/i.test(name) ? 'Output resistance (ohms)' : name;
          lines.push(scalar(label, vector.re[0]));
        }
      } else if (plot.title === 'Sensitivity Analysis' && !plot.complex) {
        lines.push(...headerBanner(stamp, heading, 'DC SENSITIVITY ANALYSIS', entry.temp), ' ELEMENT / PARAMETER                     SENSITIVITY');
        for (const vector of plot.vectors) lines.push(scalar(bare(vector.name).toUpperCase(), vector.re[0]));
      } else if (plot.title === 'Noise Spectral Density Curves') {
        const frequency = getVector(plot, 'frequency'), output = getVector(plot, 'onoise_spectrum'), input = getVector(plot, 'inoise_spectrum');
        if (frequency && output && input) {
          const unit = (type: string) => type === 'current-density' ? 'A/√Hz' : 'V/√Hz';
          lines.push(...headerBanner(stamp, heading, 'NOISE SPECTRAL DENSITY', entry.temp),
            ` ${'FREQUENCY (Hz)'.padEnd(19)} ${('ONOISE (' + unit(output.type) + ')').padEnd(19)} INOISE (${unit(input.type)})`);
          for (let i = 0; i < frequency.re.length; i++) {
            lines.push([frequency.re[i], output.re[i], input.re[i]].map(v => fmtPspiceSci(v).padStart(17)).join(' '));
          }
        }
      } else if (plot.title === 'Integrated Noise') {
        lines.push(...headerBanner(stamp, heading, 'TOTAL INTEGRATED NOISE', entry.temp));
        for (const vector of plot.vectors) lines.push(scalar(bare(vector.name).toUpperCase(), vector.re[0]));
      }
    }

    // Emit one formatted table for each .PRINT directive matching a simulated plot
    const printedKinds = new Set<string>();
    for (const ps of prints) {
      const matching = entry.plots.filter(p => p.kind === ps.analysis);
      for (const plot of matching) {
        printedKinds.add(plot.kind);
        lines.push(...formatPrintTable(plot, entry.deck, ps.exprs, stamp, title, entry.temp, entry.label));
      }
    }

    // If a single-point DC transfer curve ran with NO explicit .PRINT DC (e.g. `.DC Vs 20 20 1`),
    // automatically show all node voltages & branch currents so the user always sees their values.
    for (const plot of entry.plots) {
      if (plot.kind === 'dc' && !printedKinds.has('dc') && plot.vectors[0].re.length <= 25) {
        const autoExprs = plot.vectors
          .slice(1)
          .filter(v => !v.name.includes('__'))
          .map(v => {
            const vm = /^v\((.*)\)$/i.exec(v.name);
            if (vm) return `V(${vm[1].toUpperCase()})`;
            const im = /^i\(@?([^[)]+).*$/i.exec(v.name);
            if (im) return `I(${im[1].toUpperCase()})`;
            return null;
          })
          .filter((x): x is string => !!x);
        if (autoExprs.length > 0) {
          lines.push(...formatPrintTable(plot, entry.deck, autoExprs, stamp, title, entry.temp, entry.label));
        }
      }
    }
  }

  if (measurements.length > 0) {
    lines.push(' ****     .MEAS RESULTS');
    lines.push('');
    lines.push(BAR);
    lines.push('');
    for (const m of measurements) {
      const prefix = m.step ? `[${m.step}] ` : '';
      lines.push(` ${prefix}${m.name.toUpperCase().padEnd(18)} = ${fmtPspiceSci(m.value)}`);
    }
    lines.push('');
  }

  lines.push('');
  lines.push('          JOB CONCLUDED');
  lines.push('');
  lines.push(`          TOTAL JOB TIME ${(result.elapsedMs / 1000).toFixed(2).padStart(12)}`);
  lines.push('');

  return lines.join('\n');
}
