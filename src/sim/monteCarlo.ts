import { SchematicDoc } from '../core/model';
import { isBraced, unbrace } from '../core/params';
import { MAX_SWEEP_RUNS } from '../core/sweep';
import { parseSpiceNumber, spiceNum } from '../core/units';
import { runSchematic } from './schematicSim';
import { SimResult, SimStep, SimulationEngine } from './types';

export const isMonteCarloPart = (type: string) => ['R', 'C', 'L', 'C_elect'].includes(type);

export function devPercent(text: string) {
  return parseSpiceNumber(text.trim().replace(/%$/, ''));
}

/** A reproducible stream of independent uniform deviates in [0, 1). */
function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let z = Math.imul(state ^ (state >>> 15), state | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 0x100000000;
  };
}

export async function runMonteCarlo(
  doc: SchematicDoc, engine: SimulationEngine, signal?: AbortSignal,
  onProgress?: (i: number, n: number, label: string) => void,
): Promise<{ result: SimResult; deck: string }> {
  const setup = doc.profile.monteCarlo;
  const steps: SimStep[] = [];
  const decks: string[] = [], logs: string[] = [];
  let elapsedMs = 0;
  const finish = (errors: string[], ok = false) => ({
    result: { ok, errors, elapsedMs, plots: ok ? steps.find(step => step.ok)?.plots ?? [] : [], log: logs.join('\n'), steps },
    deck: decks.join('\n'),
  });
  if (!setup?.enabled || !Number.isInteger(setup.runs) || setup.runs < 1 || setup.runs > MAX_SWEEP_RUNS) {
    return finish([`Monte Carlo requires 1 to ${MAX_SWEEP_RUNS} runs`]);
  }
  if (!Number.isInteger(setup.seed) || setup.seed < 0 || setup.seed > 0xffffffff) {
    return finish(['Monte Carlo seed must be an unsigned 32-bit integer']);
  }
  const deviations = new Map<string, number>();
  for (const part of doc.parts) {
    if (!isMonteCarloPart(part.type)) continue;
    const text = setup.dev?.[part.id] ?? part.props.DEV ?? '';
    if (!text.trim()) continue;
    const dev = devPercent(text);
    if (!dev.ok || dev.value < 0 || dev.value >= 100) return finish([`${part.ref}: DEV must be from 0 to less than 100 percent`]);
    if (dev.value) deviations.set(part.id, dev.value / 100);
  }
  if (!deviations.size) return finish(['Set a non-zero DEV tolerance on at least one resistor, capacitor or inductor']);

  const random = seededRandom(setup.seed);
  for (let i = 1; i <= setup.runs; i++) {
    if (signal?.aborted) return finish(['Simulation cancelled']);
    const label = `Trial ${i}`;
    onProgress?.(i, setup.runs, label);
    const parts = doc.parts.map(part => {
      const dev = deviations.get(part.id);
      if (dev === undefined) return part;
      const value = (part.props.VALUE ?? '').trim();
      const factor = 1 + dev * (2 * random() - 1);
      const scaled = isBraced(value) ? `{(${unbrace(value)})*${spiceNum(factor)}}` : spiceNum(parseSpiceNumber(value).value * factor);
      return { ...part, props: { ...part.props, VALUE: scaled } };
    });
    const run = await runSchematic({ ...doc, parts }, engine, signal);
    if (signal?.aborted) return finish(['Simulation cancelled']);
    const { result, deck } = run;
    const temp = /^\s*\.temp\s+(\S+)/im.exec(deck);
    logs.push(`===== ${label} =====\n${result.log}`);
    decks.push(`* ===== ${label} (seed ${setup.seed}) =====\n${deck}`);
    elapsedMs += result.elapsedMs;
    steps.push({
      label, value: i, sweep: { kind: 'param', name: 'Trial' }, ok: result.ok, plots: result.plots,
      errors: result.errors, temp: temp ? Number(temp[1]) : undefined, time: Date.now(), deck,
    });
  }
  return finish(steps.flatMap(step => step.errors.map(error => `${step.label}: ${error}`)), steps.some(step => step.ok));
}
