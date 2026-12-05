// Example circuits. Shared by File > Examples... and the reference test suite.
import { SchematicDoc, emptyDoc, Part, Pt, Rot, newId } from './model';
import { getDef, defaultProps, pinPositions } from './library';
import { LAB_SCHEMATIC_EXAMPLES } from './labExamples';
import { healDocWires } from './smartWiring';

export class Builder {
  doc: SchematicDoc = emptyDoc();
  part(type: string, ref: string, x: number, y: number, rot: Rot = 0, props: Record<string, string> = {}, mirror = false): Part {
    const p: Part = { id: newId('p'), type, ref, x, y, rot, mirror, props: { ...defaultProps(getDef(type)), ...props } };
    this.doc.parts.push(p); return p;
  }
  pin(p: Part, name: string): Pt { const q = pinPositions(p).find(q => q.name === name)!; return { x: q.x, y: q.y }; }
  /** Orthogonal L-route: horizontal first, then vertical. */
  wire(a: Pt, b: Pt) {
    const c = { x: b.x, y: a.y };
    if (a.x !== c.x) this.doc.wires.push({ id: newId('w'), a, b: c });
    if (c.y !== b.y) this.doc.wires.push({ id: newId('w'), a: c, b });
  }
  gnd(at: Pt) { this.part('AGND', '', at.x, at.y); }
}

/** Test A divider: V1=10V, R1=2k, R2=3k, alias OUT on divider node. */
export function divider(): Builder {
  const b = new Builder();
  const v1 = b.part('VDC', 'V1', 0, 100, 0, { DC: '10V' });
  const r1 = b.part('R', 'R1', 40, 60, 0, { VALUE: '2k' });
  const r2 = b.part('R', 'R2', 120, 60, 3, { VALUE: '3k' });
  b.wire(b.pin(v1, '+'), { x: 0, y: 60 }); b.wire({ x: 0, y: 60 }, b.pin(r1, '1'));
  b.wire(b.pin(r1, '2'), b.pin(r2, '1'));
  b.wire(b.pin(r2, '2'), { x: 120, y: 160 }); b.gnd({ x: 120, y: 160 });
  b.wire(b.pin(v1, '-'), { x: 0, y: 160 }); b.gnd({ x: 0, y: 160 });
  b.doc.labels.push({ id: newId('l'), x: 100, y: 60, text: 'OUT', kind: 'alias' });
  return b;
}

/** Series source - R - X(to ground) with a VPULSE 0->10V step. Returns builder and the shunt part. */
export function stepSeries(rVal: string, shunt: 'C' | 'L', shuntVal: string, extra?: (b: Builder, top: Pt) => Pt) {
  const b = new Builder();
  const v1 = b.part('VPULSE', 'V1', 0, 100, 0, { V1: '0', V2: '10', TD: '0', TR: '1u', TF: '1u', PW: '10', PER: '20' });
  const r1 = b.part('R', 'R1', 40, 60, 0, { VALUE: rVal });
  b.wire(b.pin(v1, '+'), { x: 0, y: 60 }); b.wire({ x: 0, y: 60 }, b.pin(r1, '1'));
  let top = b.pin(r1, '2');
  if (extra) top = extra(b, top);
  const x = b.part(shunt, `${shunt}1`, 160, 60, 3, { VALUE: shuntVal, IC: '0' });
  b.wire(top, b.pin(x, '1'));
  b.doc.labels.push({ id: newId('l'), x: 160, y: 60, text: 'OUT', kind: 'alias' });
  b.wire(b.pin(x, '2'), { x: 160, y: 160 }); b.gnd({ x: 160, y: 160 });
  b.wire(b.pin(v1, '-'), { x: 0, y: 160 }); b.gnd({ x: 0, y: 160 });
  return { b, x };
}

/** RC low-pass for AC sweep: VAC 1V, R=1k, C=1u (fc = 159.15 Hz). */
export function rcLowpass(): Builder {
  const b = divider();
  const v1 = b.doc.parts.find(p => p.ref === 'V1')!;
  v1.type = 'VAC'; v1.props = { ACMAG: '1V', ACPHASE: '0', DC: '0V' };
  b.doc.parts.find(p => p.ref === 'R1')!.props.VALUE = '1k';
  const r2 = b.doc.parts.find(p => p.ref === 'R2')!;
  r2.type = 'C'; r2.ref = 'C1'; r2.props = { VALUE: '1u', IC: '' };
  return b;
}

/**
 * Switched RL reference circuit (topology assumed — see docs/REFERENCE_CIRCUITS.md):
 *   V3 12V -> U7 Sw_tOpen(2ms) -> R2 120 -> node A;  L1 0.24H from A to ground;
 *   A -> U5 Sw_tClose(2ms) -> R5 180 -> ground;      V2 24V -> U8 Sw_tClose(2.2ms) -> R4 {Rh} -> A.
 */
export function switchedRL(): Builder {
  const b = new Builder();
  b.doc.title = 'Switched_RL';
  b.part('VDC', 'V3', 0, 100, 0, { DC: '12V' });
  b.wire({ x: 0, y: 100 }, { x: 0, y: 60 });
  b.part('Sw_tOpen', 'U7', 0, 60, 0, { TOPEN: '2ms' });
  b.part('R', 'R2', 40, 60, 0, { VALUE: '120' });
  b.wire({ x: 80, y: 60 }, { x: 120, y: 60 });
  b.part('L', 'L1', 120, 60, 3, { VALUE: '0.24H', IC: '' });
  b.part('Sw_tClose', 'U5', 120, 60, 0, { TCLOSE: '2ms' });
  b.wire({ x: 160, y: 60 }, { x: 200, y: 60 });
  b.part('R', 'R5', 200, 60, 3, { VALUE: '180' });
  b.part('VDC', 'V2', 320, 100, 0, { DC: '24V' });
  b.wire({ x: 320, y: 100 }, { x: 320, y: 20 });
  b.part('Sw_tClose', 'U8', 280, 20, 0, { TCLOSE: '2.2ms' });
  b.part('R', 'R4', 240, 20, 0, { VALUE: '{Rh}' });
  b.wire({ x: 240, y: 20 }, { x: 120, y: 20 }); b.wire({ x: 120, y: 20 }, { x: 120, y: 60 });
  for (const x of [0, 120, 200, 320]) { b.wire({ x, y: x === 0 || x === 320 ? 140 : 100 }, { x, y: 160 }); b.gnd({ x, y: 160 }); }
  b.part('PARAM', '', 200, 210, 0, { NAME1: 'Rh', VALUE1: '100' });
  b.doc.labels.push({ id: newId('l'), x: 100, y: 60, text: 'A', kind: 'alias' });
  b.doc.profile.tran = { enabled: true, printStep: '10us', finalTime: '4ms', noPrint: '0', stepCeiling: '', uic: false };
  b.doc.profile.param = { enabled: true, varType: 'global', name: 'Rh', sweep: 'list', start: '1', end: '220', incr: '1', values: '1 10 50 100 220' };
  b.doc.markers.push({ id: newId('m'), kind: 'I', x: 120, y: 60, partId: b.doc.parts.find(p => p.ref === 'L1')!.id, pin: '1' });
  return b;
}

/** Shift a whole document (used to place examples inside the page border). */
export function translateDoc(d: SchematicDoc, dx: number, dy: number): SchematicDoc {
  const m = (q: Pt) => ({ x: q.x + dx, y: q.y + dy });
  return {
    ...d,
    parts: d.parts.map(p => ({ ...p, ...m(p) })),
    wires: d.wires.map(w => ({ ...w, a: m(w.a), b: m(w.b) })),
    junctions: d.junctions.map(j => ({ ...j, ...m(j) })),
    labels: d.labels.map(l => ({ ...l, ...m(l) })),
    markers: d.markers.map(k => ({ ...k, ...m(k) })),
  };
}

export type ExampleCategory =
  | 'EEE 102 Lab 01'
  | 'EEE 102 Lab 02'
  | 'EEE 102 Lab 03'
  | 'EEE 102 Lab 04'
  | 'DC & Bias'
  | 'Dependent Sources'
  | 'Transients & Switching'
  | 'AC & Filters'
  | 'Semiconductors & Op-Amps'
  | 'Parametric';

export interface SchematicExample {
  name: string;
  category: ExampleCategory;
  analyses: string[];
  description: string;
  make: () => SchematicDoc;
}

const RAW_EXAMPLES: SchematicExample[] = [
  {
    name: 'Switched RL with parametric sweep of Rh (Sw_tOpen / Sw_tClose)',
    category: 'Parametric',
    analyses: ['.OP', '.TRAN', 'Parametric'],
    description: 'Timed Sw_tOpen (2 ms) & Sw_tClose (2 ms, 2.2 ms) RL network swept over Rh = 1, 10, 50, 100, 220 Ω.',
    make: () => switchedRL().doc,
  },
  {
    name: 'Voltage divider (bias point)',
    category: 'DC & Bias',
    analyses: ['.OP'],
    description: '10 V source across 2 kΩ / 3 kΩ divider — bias point V(OUT) = 6.00 V, I = 2.00 mA.',
    make: () => { const b = divider(); b.doc.title = 'Divider'; return b.doc; },
  },
  {
    name: 'RC charging (transient)',
    category: 'Transients & Switching',
    analyses: ['.OP', '.TRAN'],
    description: '10 V step through 1 kΩ into 100 µF (τ = 0.1 s); Vc(τ) = 6.32 V.',
    make: () => {
      const { b } = stepSeries('1k', 'C', '100u');
      b.doc.title = 'RC_charge';
      b.doc.profile.tran = { enabled: true, printStep: '1m', finalTime: '0.5', noPrint: '0', stepCeiling: '0.5m', uic: false };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 160, y: 60 }, { id: newId('m'), kind: 'V', x: 20, y: 60 });
      return b.doc;
    },
  },
  {
    name: 'Series RLC, critically damped (transient)',
    category: 'Transients & Switching',
    analyses: ['.OP', '.TRAN'],
    description: 'R = 20 Ω, L = 1 H, C = 10 mF (ζ = 1) step response with zero overshoot.',
    make: () => {
      const { b } = stepSeries('20', 'C', '0.01', (bb, top) => { const l = bb.part('L', 'L1', 100, 60, 0, { VALUE: '1', IC: '0' }); bb.wire(top, bb.pin(l, '1')); return bb.pin(l, '2'); });
      b.doc.title = 'RLC_series';
      b.doc.profile.tran = { enabled: true, printStep: '1m', finalTime: '1', noPrint: '0', stepCeiling: '0.5m', uic: true };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 160, y: 60 });
      return b.doc;
    },
  },
  {
    name: 'Source-free RC with capacitor IC (1st order)',
    category: 'Transients & Switching',
    analyses: ['.OP', '.TRAN'],
    description: '100 µF charged to IC = 10 V discharging into 1 kΩ — PSpice-style two-pass IC bias.',
    make: () => {
      const b = new Builder(); b.doc.title = 'RC_sourcefree';
      b.part('C', 'C1', 100, 0, 3, { VALUE: '100u', IC: '10' });
      b.part('R', 'R1', 160, 0, 3, { VALUE: '1k' });
      b.wire({ x: 100, y: 0 }, { x: 160, y: 0 }); b.gnd({ x: 100, y: 40 }); b.gnd({ x: 160, y: 40 });
      b.doc.labels.push({ id: newId('l'), x: 130, y: 0, text: 'A', kind: 'alias' });
      b.doc.profile.tran = { enabled: true, printStep: '20ns', finalTime: '0.5', noPrint: '0', stepCeiling: '', uic: false };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 130, y: 0 });
      return b.doc;
    },
  },
  {
    name: 'Switched RC charging, Sw_tClose (1st order)',
    category: 'Transients & Switching',
    analyses: ['.OP', '.TRAN'],
    description: '10 V source switched into an RC network at t = 0 via Sw_tClose.',
    make: () => {
      const b = new Builder(); b.doc.title = 'RC_switch';
      b.part('VDC', 'V1', 0, 0, 0, { DC: '10V' });
      b.part('Sw_tClose', 'U1', 0, 0, 0, { TCLOSE: '0' });
      b.part('R', 'R1', 40, 0, 0, { VALUE: '1k' });
      b.part('C', 'C1', 80, 0, 3, { VALUE: '100u', IC: '0' });
      b.gnd({ x: 0, y: 40 }); b.gnd({ x: 80, y: 40 });
      b.doc.labels.push({ id: newId('l'), x: 80, y: 0, text: 'OUT', kind: 'alias' });
      b.doc.profile.tran = { enabled: true, printStep: '20ns', finalTime: '0.5', noPrint: '0', stepCeiling: '', uic: false };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 80, y: 0 });
      return b.doc;
    },
  },
  {
    name: 'Source-free series RLC with ICs, underdamped (2nd order)',
    category: 'Transients & Switching',
    analyses: ['.OP', '.TRAN'],
    description: 'Underdamped ringing RLC circuit with C1 IC = 10 V and L1 IC = 0 A.',
    make: () => {
      const b = new Builder(); b.doc.title = 'RLC_sourcefree';
      const c = b.part('C', 'C1', 100, 0, 3, { VALUE: '0.04', IC: '10' });
      b.part('L', 'L1', 100, 0, 0, { VALUE: '1', IC: '0' });
      b.part('R', 'R1', 140, 0, 3, { VALUE: '2' });
      b.gnd({ x: 100, y: 40 }); b.gnd({ x: 140, y: 40 });
      b.doc.labels.push({ id: newId('l'), x: 100, y: 0, text: 'A', kind: 'alias' });
      b.doc.profile.tran = { enabled: true, printStep: '20ns', finalTime: '5', noPrint: '0', stepCeiling: '', uic: false };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 100, y: 0 }, { id: newId('m'), kind: 'I', x: 100, y: 0, partId: b.doc.parts.find(p => p.ref === 'L1')!.id, pin: '1' });
      void c;
      return b.doc;
    },
  },
  {
    name: 'Divider DC sweep (-10 V to +10 V)',
    category: 'DC & Bias',
    analyses: ['.OP', '.DC'],
    description: 'Linear DC sweep of V1 from −10 V to +10 V (Vout = 0.6 · Vin).',
    make: () => {
      const b = divider(); b.doc.title = 'Divider_DC';
      b.doc.profile.dc = { enabled: true, source: 'V1', start: '-10', end: '10', incr: '1' };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 100, y: 60 }, { id: newId('m'), kind: 'V', x: 20, y: 60 });
      return b.doc;
    },
  },
  {
    name: 'RC low-pass (AC sweep)',
    category: 'AC & Filters',
    analyses: ['.OP', '.AC'],
    description: '1 kΩ / 1 µF RC low-pass filter (fc = 159.15 Hz, −3.01 dB & −45° at fc) with Bode plot & AC branch currents.',
    make: () => {
      const b = rcLowpass(); b.doc.title = 'RC_lowpass';
      b.doc.profile.ac = { enabled: true, sweep: 'dec', points: '50', start: '1', end: '100k' };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 100, y: 60 });
      return b.doc;
    },
  },
  {
    name: 'Lab 02 Ex 1 (Fig. 2): VCVS dependent source (E1, GAIN=3)',
    category: 'EEE 102 Lab 02',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 02 Exercise 1 (Fig. 2): V(1)=20.00V, V(2)=-271.60V, V(3)=-563.50V, V(4)=311.30V, I(E1)=155.65A, I(R3)=58.35A.',
    make: () => {
      const b = new Builder(); b.doc.title = 'VCVS_E1';
      const r3 = b.part('R', 'R3', 140, 20, 0, { VALUE: '10' });
      const r1 = b.part('R', 'R1', 60, 120, 0, { VALUE: '3' });
      const r2 = b.part('R', 'R2', 200, 120, 0, { VALUE: '3' });
      const i1 = b.part('IDC', 'I1', 160, 240, 2, { DC: '0.1A' });
      const v1 = b.part('VDC', 'V1', 280, 180, 0, { DC: '20V' });
      const e1 = b.part('E', 'E1', 60, 190, 3, { GAIN: '3' });
      const r4 = b.part('R', 'R4', 80, 280, 0, { VALUE: '2' });
      b.wire({ x: 40, y: 20 }, b.pin(r3, '1'));
      b.wire(b.pin(r3, '2'), { x: 280, y: 20 });
      b.wire({ x: 280, y: 20 }, { x: 280, y: 120 });
      b.wire({ x: 280, y: 120 }, b.pin(v1, '+'));
      b.wire({ x: 40, y: 20 }, { x: 40, y: 120 });
      b.wire({ x: 40, y: 120 }, b.pin(r1, '1'));
      b.wire(b.pin(r1, '2'), { x: 160, y: 120 });
      b.wire({ x: 160, y: 120 }, b.pin(r2, '1'));
      b.wire(b.pin(r2, '2'), { x: 280, y: 120 });
      b.wire({ x: 160, y: 120 }, b.pin(i1, '-'));
      b.wire(b.pin(e1, 'C-'), { x: 30, y: -10 });
      b.wire({ x: 30, y: -10 }, { x: 280, y: -10 });
      b.wire({ x: 280, y: -10 }, { x: 280, y: 20 });
      b.wire(b.pin(e1, 'C+'), { x: 50, y: 160 });
      b.wire({ x: 50, y: 160 }, { x: 140, y: 160 });
      b.wire({ x: 140, y: 160 }, { x: 140, y: 120 });
      b.wire(b.pin(e1, '+'), { x: 50, y: 260 });
      b.wire({ x: 50, y: 260 }, { x: 80, y: 260 });
      b.wire({ x: 80, y: 260 }, { x: 80, y: 170 });
      b.wire({ x: 80, y: 170 }, { x: 40, y: 170 });
      b.wire({ x: 40, y: 170 }, { x: 40, y: 120 });
      b.wire(b.pin(e1, '-'), { x: 30, y: 280 });
      b.wire({ x: 30, y: 280 }, b.pin(r4, '1'));
      b.wire(b.pin(r4, '2'), { x: 160, y: 280 });
      b.wire(b.pin(i1, '+'), { x: 160, y: 280 });
      b.wire(b.pin(v1, '-'), { x: 280, y: 280 });
      b.wire({ x: 160, y: 280 }, { x: 280, y: 280 });
      b.part('GND_EARTH', '', 160, 280, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 280, y: 140, text: '1', kind: 'alias' },
        { id: newId('l'), x: 180, y: 120, text: '2', kind: 'alias' },
        { id: newId('l'), x: 40, y: 70, text: '3', kind: 'alias' },
      );
      return b.doc;
    },
  },
  {
    name: 'CCCS & CCVS dependent sources (F1 & H1)',
    category: 'Dependent Sources',
    analyses: ['.OP'],
    description: 'Current-controlled current source F1 (gain 2) and voltage source H1 (gain 1 kΩ) with 2 mA input control branch.',
    make: () => {
      const b = new Builder(); b.doc.title = 'CCCS_CCVS';
      const v1 = b.part('VDC', 'V1', 0, 100, 0, { DC: '2V' });
      const r1 = b.part('R', 'R1', 40, 60, 0, { VALUE: '1k' });
      const f1 = b.part('F', 'F1', 100, 50, 0, { GAIN: '2' });   // C+(100,60), C-(100,80), +(160,60), -(160,80)
      const rf = b.part('R', 'R2', 200, 60, 3, { VALUE: '1k' });
      const h1 = b.part('H', 'H1', 100, 150, 0, { GAIN: '1k' }); // C+(100,160), C-(100,180), +(160,160), -(160,180)
      const rh = b.part('R', 'R3', 200, 160, 3, { VALUE: '1k' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 60 }); b.wire({ x: 0, y: 60 }, b.pin(r1, '1'));
      b.wire(b.pin(r1, '2'), b.pin(f1, 'C+'));
      b.wire(b.pin(f1, 'C-'), b.pin(h1, 'C+')); // same 2 mA flows through both F1 and H1 control loops
      b.wire(b.pin(h1, 'C-'), { x: 100, y: 220 }); b.part('GND_EARTH', '', 100, 220, 0);
      b.wire(b.pin(v1, '-'), { x: 0, y: 220 }); b.part('GND_EARTH', '', 0, 220, 0);
      b.wire(b.pin(f1, '+'), b.pin(rf, '1'));
      b.wire(b.pin(f1, '-'), { x: 160, y: 110 }); b.wire({ x: 160, y: 110 }, { x: 200, y: 110 });
      b.wire(b.pin(rf, '2'), { x: 200, y: 110 }); b.part('GND_EARTH', '', 200, 110, 0);
      b.wire(b.pin(h1, '+'), b.pin(rh, '1'));
      b.wire(b.pin(h1, '-'), { x: 160, y: 220 }); b.wire({ x: 160, y: 220 }, { x: 200, y: 220 });
      b.wire(b.pin(rh, '2'), { x: 200, y: 220 }); b.part('GND_EARTH', '', 200, 220, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 180, y: 60, text: 'VF', kind: 'alias' },
        { id: newId('l'), x: 180, y: 160, text: 'VH', kind: 'alias' },
      );
      return b.doc;
    },
  },
  {
    name: 'Diode half-wave rectifier with filter (D1N4148)',
    category: 'Semiconductors & Op-Amps',
    analyses: ['.OP', '.TRAN'],
    description: '5 Vpeak 1 kHz sine wave rectified by D1N4148 into a 1 kΩ || 10 µF RC load.',
    make: () => {
      const b = new Builder(); b.doc.title = 'HalfWave_Rectifier';
      const v1 = b.part('VSIN', 'V1', 0, 80, 0, { VOFF: '0', VAMPL: '5', FREQ: '1k' });
      const d1 = b.part('D1N4148', 'D1', 40, 40, 0);
      const c1 = b.part('C', 'C1', 120, 40, 3, { VALUE: '10u', IC: '0' });
      const r1 = b.part('R', 'R1', 180, 40, 3, { VALUE: '1k' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(d1, 'A'));
      b.wire(b.pin(d1, 'K'), b.pin(c1, '1')); b.wire(b.pin(c1, '1'), b.pin(r1, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 140 });
      b.wire(b.pin(c1, '2'), { x: 120, y: 140 });
      b.wire(b.pin(r1, '2'), { x: 180, y: 140 });
      b.wire({ x: 0, y: 140 }, { x: 180, y: 140 });
      b.part('GND_EARTH', '', 120, 140, 0);
      b.doc.labels.push({ id: newId('l'), x: 20, y: 40, text: 'VIN', kind: 'alias' }, { id: newId('l'), x: 150, y: 40, text: 'VOUT', kind: 'alias' });
      b.doc.profile.tran = { enabled: true, printStep: '20u', finalTime: '5m', noPrint: '0', stepCeiling: '20u', uic: false };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 20, y: 40 }, { id: newId('m'), kind: 'V', x: 150, y: 40 });
      return b.doc;
    },
  },
  {
    name: 'Zener voltage regulator (DZ5V1, DC sweep)',
    category: 'Semiconductors & Op-Amps',
    analyses: ['.OP', '.DC'],
    description: '5.1 V Zener diode regulator swept from Vin = 0 V to 12 V showing regulation knee at ~5.1 V.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Zener_Regulator';
      const v1 = b.part('VDC', 'V1', 0, 80, 0, { DC: '12V' });
      const r1 = b.part('R', 'R1', 40, 40, 0, { VALUE: '470' });
      const dz = b.part('DZ5V1', 'D1', 120, 100, 1); // rot=1 -> A at (120,100) GND, K at (120,60) OUT
      const rl = b.part('R', 'R2', 180, 40, 3, { VALUE: '2k' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(r1, '1'));
      b.wire(b.pin(r1, '2'), { x: 120, y: 40 }); b.wire({ x: 120, y: 40 }, b.pin(dz, 'K'));
      b.wire({ x: 120, y: 40 }, b.pin(rl, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 140 });
      b.wire(b.pin(dz, 'A'), { x: 120, y: 140 });
      b.wire(b.pin(rl, '2'), { x: 180, y: 140 });
      b.wire({ x: 0, y: 140 }, { x: 180, y: 140 });
      b.part('GND_EARTH', '', 120, 140, 0);
      b.doc.labels.push({ id: newId('l'), x: 150, y: 40, text: 'VOUT', kind: 'alias' });
      b.doc.profile.dc = { enabled: true, source: 'V1', start: '0', end: '12', incr: '0.2' };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 150, y: 40 });
      return b.doc;
    },
  },
  {
    name: 'Common-emitter BJT amplifier (Q2N2222, OP + AC)',
    category: 'Semiconductors & Op-Amps',
    analyses: ['.OP', '.AC'],
    description: 'Voltage-divider biased 2N2222 NPN common-emitter stage with AC coupling capacitors.',
    make: () => {
      const b = new Builder(); b.doc.title = 'BJT_CE_Amp';
      const vcc = b.part('VDC', 'VCC', 260, 80, 0, { DC: '12V' });
      const vin = b.part('VAC', 'V1', 0, 140, 0, { DC: '0', ACMAG: '10m', ACPHASE: '0' });
      const cin = b.part('C', 'C1', 40, 120, 0, { VALUE: '10u' });
      const rb1 = b.part('R', 'R1', 100, 40, 3, { VALUE: '33k' });
      const rb2 = b.part('R', 'R2', 100, 140, 3, { VALUE: '6.8k' });
      const q1 = b.part('Q2N2222', 'Q1', 140, 100, 0); // C(160,100), B(140,120), E(160,140)
      const rc = b.part('R', 'R3', 160, 40, 3, { VALUE: '2.2k' });
      const re = b.part('R', 'R4', 160, 150, 3, { VALUE: '470' });
      const ce = b.part('C', 'C2', 210, 150, 3, { VALUE: '100u' });
      b.wire(b.pin(vin, '+'), { x: 0, y: 120 }); b.wire({ x: 0, y: 120 }, b.pin(cin, '1'));
      b.wire(b.pin(cin, '2'), { x: 100, y: 120 }); b.wire({ x: 100, y: 120 }, b.pin(q1, 'B'));
      b.wire({ x: 100, y: 40 }, { x: 260, y: 40 }); b.wire({ x: 260, y: 40 }, b.pin(vcc, '+'));
      b.wire(b.pin(rb1, '2'), { x: 100, y: 120 }); b.wire({ x: 100, y: 120 }, b.pin(rb2, '1'));
      b.wire(b.pin(rc, '2'), b.pin(q1, 'C'));
      b.wire(b.pin(q1, 'E'), b.pin(re, '1')); b.wire(b.pin(re, '1'), { x: 210, y: 150 });
      b.wire(b.pin(vin, '-'), { x: 0, y: 210 });
      b.wire(b.pin(rb2, '2'), { x: 100, y: 210 });
      b.wire(b.pin(re, '2'), { x: 160, y: 210 });
      b.wire(b.pin(ce, '2'), { x: 210, y: 210 });
      b.wire(b.pin(vcc, '-'), { x: 260, y: 210 });
      b.wire({ x: 0, y: 210 }, { x: 260, y: 210 });
      b.part('GND_EARTH', '', 160, 210, 0);
      b.doc.labels.push({ id: newId('l'), x: 160, y: 90, text: 'VOUT', kind: 'alias' });
      b.doc.profile.ac = { enabled: true, sweep: 'dec', points: '30', start: '10', end: '1Meg' };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 160, y: 90 });
      return b.doc;
    },
  },
  {
    name: 'NMOS common-source inverter (MbreakN, DC sweep)',
    category: 'Semiconductors & Op-Amps',
    analyses: ['.OP', '.DC'],
    description: 'NMOS Level-1 transistor (VTO=1 V) with 1 kΩ drain load; DC transfer curve VOUT vs VGS.',
    make: () => {
      const b = new Builder(); b.doc.title = 'NMOS_Inverter';
      const vg = b.part('VDC', 'V1', 0, 100, 0, { DC: '3V' });
      const vdd = b.part('VDC', 'VDD', 160, 80, 0, { DC: '5V' });
      const rd = b.part('R', 'R1', 100, 40, 3, { VALUE: '1k' });
      const m1 = b.part('MbreakN', 'M1', 80, 80, 0, { W: '20u', L: '1u' }); // D(100,80), G(80,100), S(100,120)
      b.wire(b.pin(vg, '+'), b.pin(m1, 'G'));
      b.wire({ x: 100, y: 40 }, { x: 160, y: 40 }); b.wire({ x: 160, y: 40 }, b.pin(vdd, '+'));
      b.wire(b.pin(vg, '-'), { x: 0, y: 150 });
      b.wire(b.pin(m1, 'S'), { x: 100, y: 150 });
      b.wire(b.pin(vdd, '-'), { x: 160, y: 150 });
      b.wire({ x: 0, y: 150 }, { x: 160, y: 150 });
      b.part('GND_EARTH', '', 100, 150, 0);
      b.doc.labels.push({ id: newId('l'), x: 100, y: 80, text: 'VOUT', kind: 'alias' });
      b.doc.profile.dc = { enabled: true, source: 'V1', start: '0', end: '5', incr: '0.1' };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 100, y: 80 });
      return b.doc;
    },
  },
  {
    name: 'Inverting op-amp amplifier (uA741, gain = −10)',
    category: 'Semiconductors & Op-Amps',
    analyses: ['.OP', '.AC'],
    description: 'uA741 inverting amplifier (Rin = 1 kΩ, Rf = 10 kΩ): DC Vout = −10.00 V, AC gain = +20 dB with 100 kHz −3 dB bandwidth.',
    make: () => {
      const b = new Builder(); b.doc.title = 'OpAmp_Inverting';
      const v1 = b.part('VAC', 'V1', 0, 100, 0, { DC: '1V', ACMAG: '1V', ACPHASE: '0' });
      const rin = b.part('R', 'R1', 40, 100, 0, { VALUE: '1k' });
      const rf = b.part('R', 'R2', 120, 40, 0, { VALUE: '10k' });
      const u1 = b.part('uA741', 'U1', 120, 70, 0); // +(120,80), -(120,100), OUT(160,90)
      b.wire(b.pin(v1, '+'), b.pin(rin, '1'));
      b.wire(b.pin(rin, '2'), b.pin(u1, '-'));
      b.wire({ x: 100, y: 100 }, { x: 100, y: 40 }); b.wire({ x: 100, y: 40 }, b.pin(rf, '1'));
      b.wire(b.pin(rf, '2'), { x: 180, y: 40 }); b.wire({ x: 180, y: 40 }, { x: 180, y: 90 });
      b.wire(b.pin(u1, 'OUT'), { x: 180, y: 90 });
      b.part('GND_EARTH', '', 0, 140, 0);
      b.part('GND_EARTH', '', 120, 80, 0);
      b.doc.labels.push({ id: newId('l'), x: 180, y: 90, text: 'VOUT', kind: 'alias' });
      b.doc.profile.ac = { enabled: true, sweep: 'dec', points: '30', start: '100', end: '10Meg' };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 180, y: 90 });
      return b.doc;
    },
  },
  {
    name: 'Coupled-inductor transformer (K_Linear, 1:2 step-up)',
    category: 'AC & Filters',
    analyses: ['.OP', '.AC'],
    description: 'L1 = 10 mH coupled to L2 = 40 mH via K_Linear (k = 0.99) — 1:2 voltage step-up (+6 dB).',
    make: () => {
      const b = new Builder(); b.doc.title = 'Transformer_K';
      const v1 = b.part('VAC', 'V1', 0, 80, 0, { DC: '0', ACMAG: '1V', ACPHASE: '0' });
      const rs = b.part('R', 'R1', 40, 40, 0, { VALUE: '10' });
      const l1 = b.part('L', 'L1', 100, 60, 3, { VALUE: '10m' });
      const l2 = b.part('L', 'L2', 180, 60, 3, { VALUE: '40m' });
      const rl = b.part('R', 'R2', 240, 60, 3, { VALUE: '1k' });
      b.part('K_Linear', 'K1', 140, 40, 0, { L1: 'L1', L2: 'L2', COUPLING: '0.99' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(rs, '1'));
      b.wire(b.pin(rs, '2'), { x: 100, y: 40 }); b.wire({ x: 100, y: 40 }, b.pin(l1, '1'));
      b.wire(b.pin(l2, '1'), b.pin(rl, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 130 });
      b.wire(b.pin(l1, '2'), { x: 100, y: 130 });
      b.wire(b.pin(l2, '2'), { x: 180, y: 130 });
      b.wire(b.pin(rl, '2'), { x: 240, y: 130 });
      b.wire({ x: 0, y: 130 }, { x: 240, y: 130 });
      b.part('GND_EARTH', '', 100, 130, 0);
      b.doc.labels.push({ id: newId('l'), x: 210, y: 60, text: 'VSEC', kind: 'alias' });
      b.doc.profile.ac = { enabled: true, sweep: 'dec', points: '30', start: '100', end: '100k' };
      b.doc.markers.push({ id: newId('m'), kind: 'V', x: 210, y: 60 });
      return b.doc;
    },
  },
];

export const EXAMPLES: SchematicExample[] = [...RAW_EXAMPLES, ...LAB_SCHEMATIC_EXAMPLES].map(e => ({
  ...e,
  make: () => {
    const d = translateDoc(e.make(), 200, 200);
    return { ...d, wires: healDocWires(d, d.wires) };
  },
}));
