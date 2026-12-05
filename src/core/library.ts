// Part library: symbol geometry, pins, properties and SPICE netlist rules.
// Symbols are original drawings in the style of textbook / classic PSpice symbols.
// Local coordinates in world units (grid = 10). Pin 0 is at the part origin.

import { Part, Pt } from './model';
import { parseSpiceNumber } from './units';

export interface PropDef {
  name: string;
  default: string;
  kind: 'num' | 'text';
  unit?: string;
  optional?: boolean;   // empty value allowed (omitted from netlist)
  help?: string;
}

export interface TextAnchor { x: number; y: number; align: 'start' | 'middle' | 'end' }

export interface PartDef {
  name: string;          // library name shown in Part Browser (PSpice-like)
  description: string;
  category: string;
  refPrefix: string;     // reference designator prefix ("" = not annotated, e.g. ground)
  spiceLetter: string;
  pins: { name: string; x: number; y: number }[];
  paths: string[];       // SVG path data (stroked)
  fills?: string[];      // SVG path data (filled)
  circles?: { cx: number; cy: number; r: number }[];
  texts?: { x: number; y: number; t: string; size?: number }[]; // fixed symbol glyphs
  refPos: TextAnchor;
  valPos: TextAnchor;
  props: PropDef[];
  valueProp?: string;    // which property is shown on schematic as "value"
  isGround?: boolean;
  /** PARAMETERS block: no pins; NAMEn/VALUEn define global parameters (.param). */
  isParam?: boolean;
  /** BUBBLE: a named connector; every BUBBLE/net alias with the same LABEL is the same net. */
  isBubble?: boolean;
  /** Coupling block (K_Linear): no electrical pins; emits a SPICE K coupling card. */
  isCoupling?: boolean;
  /** Optional extra SVG CSS class for PSpice-accurate symbol coloring (e.g. 'gnd-earth'). */
  cssClass?: string;
  /** Optional polarity / pin-hint paths rendered in PSpice blue (#0000cc). */
  bluePaths?: string[];
  models?: string[];     // .model / .subckt cards this part needs
  /** v: netlist text per property (number or {expression}); num: evaluated numeric values. */
  netline?: (name: string, nodes: string[], v: Record<string, string>, part: Part, num: Record<string, number>) => string;
}

const res: PartDef = {
  name: 'R', description: 'Resistor', category: 'Passive', refPrefix: 'R', spiceLetter: 'R',
  pins: [{ name: '1', x: 0, y: 0 }, { name: '2', x: 40, y: 0 }],
  paths: ['M0 0 H8 L10 -5 L14 5 L18 -5 L22 5 L26 -5 L30 5 L32 0 H40'],
  refPos: { x: 20, y: -9, align: 'middle' }, valPos: { x: 20, y: 16, align: 'middle' },
  props: [{ name: 'VALUE', default: '1k', kind: 'num', unit: 'Ω' }], valueProp: 'VALUE',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]} ${v.VALUE}`,
};

const cap: PartDef = {
  name: 'C', description: 'Capacitor', category: 'Passive', refPrefix: 'C', spiceLetter: 'C',
  pins: [{ name: '1', x: 0, y: 0 }, { name: '2', x: 40, y: 0 }],
  paths: ['M0 0 H17 M17 -9 V9 M23 -9 V9 M23 0 H40'],
  refPos: { x: 20, y: -13, align: 'middle' }, valPos: { x: 20, y: 20, align: 'middle' },
  props: [
    { name: 'VALUE', default: '1n', kind: 'num', unit: 'F' },
    { name: 'IC', default: '', kind: 'num', unit: 'V', optional: true, help: 'Initial voltage V(1)-V(2)' },
  ], valueProp: 'VALUE',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]} ${v.VALUE}${v.IC ? ` IC=${v.IC}` : ''}`,
};

const ind: PartDef = {
  name: 'L', description: 'Inductor', category: 'Passive', refPrefix: 'L', spiceLetter: 'L',
  pins: [{ name: '1', x: 0, y: 0 }, { name: '2', x: 40, y: 0 }],
  paths: ['M0 0 H8 a3 3 0 0 1 6 0 a3 3 0 0 1 6 0 a3 3 0 0 1 6 0 a3 3 0 0 1 6 0 H40'],
  refPos: { x: 20, y: -9, align: 'middle' }, valPos: { x: 20, y: 14, align: 'middle' },
  props: [
    { name: 'VALUE', default: '10uH', kind: 'num', unit: 'H' },
    { name: 'IC', default: '', kind: 'num', unit: 'A', optional: true, help: 'Initial current from pin 1 to pin 2' },
  ], valueProp: 'VALUE',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]} ${v.VALUE}${v.IC ? ` IC=${v.IC}` : ''}`,
};

// Vertical two-terminal source body: + pin at top (0,0), - pin at bottom (0,40)
const srcBody = { paths: ['M0 0 V10 M0 30 V40'], circles: [{ cx: 0, cy: 20, r: 10 }] };
const srcText = { refPos: { x: 14, y: 14, align: 'start' as const }, valPos: { x: 14, y: 30, align: 'start' as const } };
const pm = [{ x: -6, y: 7, t: '+', size: 8 }, { x: -6, y: 37, t: '−', size: 8 }];
const dcac = (v: Record<string, string>) => `${v.DC ? ` DC ${v.DC}` : ''}${v.AC ? ` AC ${v.AC}` : ''}`;
const optDC: PropDef = { name: 'DC', default: '', kind: 'num', unit: 'V', optional: true };
const optAC: PropDef = { name: 'AC', default: '', kind: 'num', unit: 'V', optional: true, help: 'AC magnitude for AC sweep' };

const vdc: PartDef = {
  name: 'VDC', description: 'DC voltage source (PSpice battery symbol)', category: 'Sources', refPrefix: 'V', spiceLetter: 'V',
  pins: [{ name: '+', x: 0, y: 0 }, { name: '-', x: 0, y: 40 }],
  paths: [
    'M0 0 V13',
    'M-9 13 H9',
    'M-4.5 17.5 H4.5',
    'M-9 22 H9',
    'M-4.5 26.5 H4.5',
    'M0 26.5 V40',
  ],
  bluePaths: ['M-10 8 H-6 M-8 6 V10', 'M-10 33 H-6'],
  refPos: { x: 12, y: 14, align: 'start' }, valPos: { x: -12, y: 23, align: 'end' },
  props: [{ name: 'DC', default: '0V', kind: 'num', unit: 'V' }], valueProp: 'DC',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]} DC ${v.DC}`,
};

const idc: PartDef = {
  name: 'IDC', description: 'DC current source (current flows + → − through the source)', category: 'Sources',
  refPrefix: 'I', spiceLetter: 'I',
  pins: [{ name: '+', x: 0, y: 0 }, { name: '-', x: 0, y: 40 }],
  paths: ['M0 0 V9 M0 31 V40', 'M0 12 V27'],
  circles: [{ cx: 0, cy: 20, r: 11 }],
  fills: ['M-3.5 22 L3.5 22 L0 28.5 Z'],
  bluePaths: ['M-10 7 H-6 M-8 5 V9', 'M-10 34 H-6'],
  refPos: { x: 14, y: 15, align: 'start' }, valPos: { x: 14, y: 31, align: 'start' },
  props: [{ name: 'DC', default: '0A', kind: 'num', unit: 'A' }], valueProp: 'DC',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]} DC ${v.DC}`,
};

const iac: PartDef = {
  name: 'IAC', description: 'AC current source (AC sweep)', category: 'Sources', refPrefix: 'I', spiceLetter: 'I',
  pins: [{ name: '+', x: 0, y: 0 }, { name: '-', x: 0, y: 40 }],
  paths: ['M0 0 V9 M0 31 V40', 'M0 12 V27'],
  circles: [{ cx: 0, cy: 20, r: 11 }],
  fills: ['M-3 22 L3 22 L0 28 Z'],
  bluePaths: ['M-10 7 H-6 M-8 5 V9', 'M-10 34 H-6'],
  refPos: { x: 14, y: 15, align: 'start' }, valPos: { x: 14, y: 31, align: 'start' },
  props: [
    { name: 'ACMAG', default: '1A', kind: 'num', unit: 'A' },
    { name: 'ACPHASE', default: '0', kind: 'num', unit: '°' },
    { name: 'DC', default: '0A', kind: 'num', unit: 'A' },
  ], valueProp: 'ACMAG',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]} DC ${v.DC} AC ${v.ACMAG} ${v.ACPHASE}`,
};

const isin: PartDef = {
  name: 'ISIN', description: 'Sinusoidal current source', category: 'Sources', refPrefix: 'I', spiceLetter: 'I',
  pins: [{ name: '+', x: 0, y: 0 }, { name: '-', x: 0, y: 40 }],
  paths: ['M0 0 V9 M0 31 V40', 'M-6 20 C-4 14 -2 14 0 20 C2 26 4 26 6 20'],
  circles: [{ cx: 0, cy: 20, r: 11 }],
  fills: ['M-2.5 25.5 L2.5 25.5 L0 29.5 Z'],
  bluePaths: ['M-10 7 H-6 M-8 5 V9', 'M-10 34 H-6'],
  refPos: { x: 14, y: 15, align: 'start' }, valPos: { x: 14, y: 31, align: 'start' },
  props: [
    { name: 'IOFF', default: '0', kind: 'num', unit: 'A' },
    { name: 'IAMPL', default: '1m', kind: 'num', unit: 'A' },
    { name: 'FREQ', default: '1k', kind: 'num', unit: 'Hz' },
    { name: 'TD', default: '0', kind: 'num', unit: 's' },
    { name: 'DF', default: '0', kind: 'num', unit: '1/s' },
    { name: 'PHASE', default: '0', kind: 'num', unit: '°' },
    { name: 'DC', default: '', kind: 'num', unit: 'A', optional: true },
    { name: 'AC', default: '', kind: 'num', unit: 'A', optional: true },
  ], valueProp: 'IAMPL',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]}${dcac(v)} SIN(${v.IOFF} ${v.IAMPL} ${v.FREQ} ${v.TD} ${v.DF} ${v.PHASE})`,
};

const ipulse: PartDef = {
  name: 'IPULSE', description: 'Pulse current source', category: 'Sources', refPrefix: 'I', spiceLetter: 'I',
  pins: [{ name: '+', x: 0, y: 0 }, { name: '-', x: 0, y: 40 }],
  paths: ['M0 0 V9 M0 31 V40', 'M-6 23 H-3 V16 H3 V23 H6'],
  circles: [{ cx: 0, cy: 20, r: 11 }],
  fills: ['M-2.5 25.5 L2.5 25.5 L0 29.5 Z'],
  bluePaths: ['M-10 7 H-6 M-8 5 V9', 'M-10 34 H-6'],
  refPos: { x: 14, y: 15, align: 'start' }, valPos: { x: 14, y: 31, align: 'start' },
  props: [
    { name: 'I1', default: '0', kind: 'num', unit: 'A' },
    { name: 'I2', default: '1m', kind: 'num', unit: 'A' },
    { name: 'TD', default: '0', kind: 'num', unit: 's' },
    { name: 'TR', default: '1n', kind: 'num', unit: 's' },
    { name: 'TF', default: '1n', kind: 'num', unit: 's' },
    { name: 'PW', default: '500n', kind: 'num', unit: 's' },
    { name: 'PER', default: '1u', kind: 'num', unit: 's' },
    { name: 'DC', default: '', kind: 'num', unit: 'A', optional: true },
    { name: 'AC', default: '', kind: 'num', unit: 'A', optional: true },
  ], valueProp: 'I2',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]}${dcac(v)} PULSE(${v.I1} ${v.I2} ${v.TD} ${v.TR} ${v.TF} ${v.PW} ${v.PER})`,
};

const vsin: PartDef = {
  name: 'VSIN', description: 'Sinusoidal voltage source', category: 'Sources', refPrefix: 'V', spiceLetter: 'V',
  pins: [{ name: '+', x: 0, y: 0 }, { name: '-', x: 0, y: 40 }],
  ...srcBody, ...srcText, texts: pm,
  paths: [...srcBody.paths, 'M-6 20 C-4 12 -2 12 0 20 C2 28 4 28 6 20'],
  props: [
    { name: 'VOFF', default: '0', kind: 'num', unit: 'V' },
    { name: 'VAMPL', default: '1', kind: 'num', unit: 'V' },
    { name: 'FREQ', default: '1k', kind: 'num', unit: 'Hz' },
    { name: 'TD', default: '0', kind: 'num', unit: 's' },
    { name: 'DF', default: '0', kind: 'num', unit: '1/s', help: 'Damping factor' },
    { name: 'PHASE', default: '0', kind: 'num', unit: '°' },
    optDC, optAC,
  ], valueProp: 'VAMPL',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]}${dcac(v)} SIN(${v.VOFF} ${v.VAMPL} ${v.FREQ} ${v.TD} ${v.DF} ${v.PHASE})`,
};

const vpulse: PartDef = {
  name: 'VPULSE', description: 'Pulse voltage source', category: 'Sources', refPrefix: 'V', spiceLetter: 'V',
  pins: [{ name: '+', x: 0, y: 0 }, { name: '-', x: 0, y: 40 }],
  ...srcBody, ...srcText, texts: pm,
  paths: [...srcBody.paths, 'M-6 24 H-3 V15 H3 V24 H6'],
  props: [
    { name: 'V1', default: '0', kind: 'num', unit: 'V', help: 'Initial voltage' },
    { name: 'V2', default: '5', kind: 'num', unit: 'V', help: 'Pulsed voltage' },
    { name: 'TD', default: '0', kind: 'num', unit: 's', help: 'Delay' },
    { name: 'TR', default: '1n', kind: 'num', unit: 's', help: 'Rise time' },
    { name: 'TF', default: '1n', kind: 'num', unit: 's', help: 'Fall time' },
    { name: 'PW', default: '500n', kind: 'num', unit: 's', help: 'Pulse width' },
    { name: 'PER', default: '1u', kind: 'num', unit: 's', help: 'Period' },
    optDC, optAC,
  ], valueProp: 'V2',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]}${dcac(v)} PULSE(${v.V1} ${v.V2} ${v.TD} ${v.TR} ${v.TF} ${v.PW} ${v.PER})`,
};

const vac: PartDef = {
  name: 'VAC', description: 'AC voltage source (AC sweep)', category: 'Sources', refPrefix: 'V', spiceLetter: 'V',
  pins: [{ name: '+', x: 0, y: 0 }, { name: '-', x: 0, y: 40 }],
  ...srcBody, ...srcText, texts: pm,
  paths: [...srcBody.paths, 'M-5 20 C-3 15 -1 15 0 20 C1 25 3 25 5 20'],
  props: [
    { name: 'ACMAG', default: '1V', kind: 'num', unit: 'V' },
    { name: 'ACPHASE', default: '0', kind: 'num', unit: '°' },
    { name: 'DC', default: '0V', kind: 'num', unit: 'V' },
  ], valueProp: 'ACMAG',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]} DC ${v.DC} AC ${v.ACMAG} ${v.ACPHASE}`,
};

const vpwl: PartDef = {
  name: 'VPWL', description: 'Piecewise-linear voltage source', category: 'Sources', refPrefix: 'V', spiceLetter: 'V',
  pins: [{ name: '+', x: 0, y: 0 }, { name: '-', x: 0, y: 40 }],
  ...srcBody, ...srcText, texts: pm,
  paths: [...srcBody.paths, 'M-6 25 L-2 15 L2 22 L6 15'],
  props: [{ name: 'POINTS', default: '0 0 1m 1 2m 1', kind: 'text', help: 'Time/value pairs: t1 v1 t2 v2 ...' }],
  valueProp: 'POINTS',
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]} PWL(${v.POINTS})`,
};

const diode: PartDef = {
  name: 'D1N4148', description: 'Small-signal diode (generic 1N4148-style model)', category: 'Semiconductors',
  refPrefix: 'D', spiceLetter: 'D',
  pins: [{ name: 'A', x: 0, y: 0 }, { name: 'K', x: 40, y: 0 }],
  paths: ['M0 0 H14 M26 0 H40 M26 -8 V8'], fills: ['M14 -8 L14 8 L26 0 Z'],
  refPos: { x: 20, y: -12, align: 'middle' }, valPos: { x: 20, y: 20, align: 'middle' },
  props: [], models: ['.model D1N4148 D(Is=2.682n N=1.836 Rs=.5664 Ikf=44.17m Cjo=4p M=.3333 Vj=.5 Bv=100 Ibv=100u Tt=11.54n)'],
  netline: (n, N) => `${n} ${N[0]} ${N[1]} D1N4148`,
};

const zener: PartDef = {
  name: 'DZ5V1', description: '5.1 V Zener diode (D1N751-style)', category: 'Semiconductors',
  refPrefix: 'D', spiceLetter: 'D',
  pins: [{ name: 'A', x: 0, y: 0 }, { name: 'K', x: 40, y: 0 }],
  paths: ['M0 0 H14 M26 0 H40 M23 -8 H26 V8 H29'], fills: ['M14 -8 L14 8 L26 0 Z'],
  refPos: { x: 20, y: -12, align: 'middle' }, valPos: { x: 20, y: 20, align: 'middle' },
  props: [], models: ['.model DZ5V1 D(Is=1e-14 N=1 Rs=8 Bv=5.1 Ibv=5m Cjo=50p)'],
  netline: (n, N) => `${n} ${N[0]} ${N[1]} DZ5V1`,
};

const npn2n2222: PartDef = {
  name: 'Q2N2222', description: 'NPN bipolar junction transistor (2N2222)', category: 'Semiconductors',
  refPrefix: 'Q', spiceLetter: 'Q',
  pins: [{ name: 'C', x: 20, y: 0 }, { name: 'B', x: 0, y: 20 }, { name: 'E', x: 20, y: 40 }],
  paths: ['M0 20 H11 M11 9 V31 M11 15 L20 6 V0 M11 25 L20 34 V40'],
  fills: ['M16 32.5 L20 34 L18.5 30 Z'],
  circles: [{ cx: 15, cy: 20, r: 14 }],
  refPos: { x: 31, y: 12, align: 'start' }, valPos: { x: 31, y: 28, align: 'start' },
  props: [],
  models: ['.model Q2N2222 NPN(Is=14.34f Xti=3 Eg=1.11 Vaf=74.03 Bf=255.9 Ne=1.307 Ise=14.34f Ikf=.2847 Xtb=1.5 Br=6.092 Nc=2 Rc=1 Cjc=7.306p Mjc=.3416 Vjc=.75 Fc=.5 Cje=22.01p Mje=.377 Vje=.75 Tr=46.91n Tf=411.1p Rb=10)'],
  netline: (n, N) => `${n} ${N[0]} ${N[1]} ${N[2]} Q2N2222`,
};

const pnp2n2907: PartDef = {
  name: 'Q2N2907', description: 'PNP bipolar junction transistor (2N2907)', category: 'Semiconductors',
  refPrefix: 'Q', spiceLetter: 'Q',
  pins: [{ name: 'C', x: 20, y: 40 }, { name: 'B', x: 0, y: 20 }, { name: 'E', x: 20, y: 0 }],
  paths: ['M0 20 H11 M11 9 V31 M11 15 L20 6 V0 M11 25 L20 34 V40'],
  fills: ['M14.5 14 L11 15 L12.5 11.5 Z'],
  circles: [{ cx: 15, cy: 20, r: 14 }],
  refPos: { x: 31, y: 12, align: 'start' }, valPos: { x: 31, y: 28, align: 'start' },
  props: [],
  models: ['.model Q2N2907 PNP(Is=650.6e-18 Xti=3 Eg=1.11 Vaf=115.7 Bf=231.7 Ne=1.829 Ise=54.81f Ikf=1.079 Xtb=1.5 Br=3.563 Nc=2 Rc=.715 Cjc=14.76p Mjc=.5383 Vjc=.75 Fc=.5 Cje=19.82p Mje=.3357 Vje=.75 Tr=111.3n Tf=603.7p Rb=10)'],
  netline: (n, N) => `${n} ${N[0]} ${N[1]} ${N[2]} Q2N2907`,
};

const nmos: PartDef = {
  name: 'MbreakN', description: 'N-channel enhancement MOSFET (Level 1)', category: 'Semiconductors',
  refPrefix: 'M', spiceLetter: 'M',
  pins: [{ name: 'D', x: 20, y: 0 }, { name: 'G', x: 0, y: 20 }, { name: 'S', x: 20, y: 40 }],
  paths: ['M0 20 H10 V30 M10 10 V30 M13 9 V15 M13 17 V23 M13 25 V31 M13 12 H20 V0 M13 28 H20 V40 M13 20 H20 V28'],
  fills: ['M13 20 L17 18 L17 22 Z'],
  refPos: { x: 25, y: 14, align: 'start' }, valPos: { x: 25, y: 28, align: 'start' },
  props: [
    { name: 'W', default: '10u', kind: 'num', unit: 'm' },
    { name: 'L', default: '1u', kind: 'num', unit: 'm' },
  ],
  valueProp: 'W',
  models: ['.model MbreakN NMOS(LEVEL=1 VTO=1 KP=200u LAMBDA=0.02)'],
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]} ${N[2]} ${N[2]} MbreakN W=${v.W} L=${v.L}`,
};

const pmos: PartDef = {
  name: 'MbreakP', description: 'P-channel enhancement MOSFET (Level 1)', category: 'Semiconductors',
  refPrefix: 'M', spiceLetter: 'M',
  pins: [{ name: 'D', x: 20, y: 40 }, { name: 'G', x: 0, y: 20 }, { name: 'S', x: 20, y: 0 }],
  paths: ['M0 20 H10 V30 M10 10 V30 M13 9 V15 M13 17 V23 M13 25 V31 M13 12 H20 V0 M13 28 H20 V40 M13 20 H20 V12'],
  fills: ['M19 20 L15 18 L15 22 Z'],
  refPos: { x: 25, y: 14, align: 'start' }, valPos: { x: 25, y: 28, align: 'start' },
  props: [
    { name: 'W', default: '20u', kind: 'num', unit: 'm' },
    { name: 'L', default: '1u', kind: 'num', unit: 'm' },
  ],
  valueProp: 'W',
  models: ['.model MbreakP PMOS(LEVEL=1 VTO=-1 KP=100u LAMBDA=0.02)'],
  netline: (n, N, v) => `${n} ${N[0]} ${N[1]} ${N[2]} ${N[2]} MbreakP W=${v.W} L=${v.L}`,
};

const opamp741: PartDef = {
  name: 'uA741', description: 'General-purpose op-amp macromodel (100k gain, 1 MHz GBW)', category: 'Analog IC',
  refPrefix: 'U', spiceLetter: 'X',
  pins: [{ name: '+', x: 0, y: 10 }, { name: '-', x: 0, y: 30 }, { name: 'OUT', x: 40, y: 20 }],
  paths: ['M0 10 H8 M0 30 H8 M8 0 L34 20 L8 40 Z M34 20 H40'],
  bluePaths: ['M10.5 10 H14.5 M12.5 8 V12', 'M10.5 30 H14.5'],
  refPos: { x: 18, y: -4, align: 'middle' }, valPos: { x: 18, y: 49, align: 'middle' },
  props: [],
  models: [
    '.subckt uA741 inp inn out\nRin inp inn 2Meg\nEgain int 0 inp inn 100k\nRp int p1 1k\nCp p1 0 15.915u\nEbuf b1 0 p1 0 1\nRout b1 out 75\n.ends',
  ],
  netline: (n, N) => `${n} ${N[0]} ${N[1]} ${N[2]} uA741`,
};

/**
 * Dependent sources in the exact PSpice 9.2 Schematics ANALOG.SLB style:
 * True 40x40 square box (`x=10..50, y=0..40`) with 10-unit pin stubs spaced 20 units apart:
 *   C+ (0,10), C- (0,30) on the control side; + (60,10), - (60,30) on the output side.
 * When rotated 90° CW (`rot=3`), control pins sit at top (C- left, C+ right) and output circle
 * sits at bottom (- left, + right) — matching classic PSpice 9.2 schematics pixel-for-pixel.
 */
const ctrlSrc = (letter: 'E' | 'F' | 'G' | 'H', desc: string, unit: string): PartDef => {
  const currentControlled = letter === 'F' || letter === 'H';
  const currentOutput = letter === 'G' || letter === 'F';
  const outPlusMinus = ['M37 15.5 H41 M39 13.5 V17.5', 'M37 24.5 H41'];             // crisp blue + / − inside r=9 circle
  const outArrowDown = ['M39 13.5 V25.5'];
  return {
    name: letter, description: desc, category: 'Controlled sources', refPrefix: letter, spiceLetter: letter,
    pins: [{ name: '+', x: 60, y: 10 }, { name: '-', x: 60, y: 30 }, { name: 'C+', x: 0, y: 10 }, { name: 'C-', x: 0, y: 30 }],
    paths: [
      'M10 0 H50 V40 H10 Z',                                                        // exact 40x40 PSpice square body
      currentControlled ? 'M0 10 H18 V30 H0' : 'M0 10 H10 M0 30 H10',               // control stubs / F,H current loop
      'M60 10 H39 V11 M39 29 V30 H60',                                              // output stubs entering circle sides
      ...(currentOutput ? outArrowDown : []),
    ],
    fills: [
      ...(currentControlled ? ['M15.5 17.5 L18 23.5 L20.5 17.5 Z'] : []),           // ↓ sense arrow for F/H
      ...(currentOutput ? ['M36.5 22 L39 26.5 L41.5 22 Z'] : []),                   // ↓ output arrow for G/F
    ],
    bluePaths: [
      ...(!currentControlled ? ['M13 10 H18 M15.5 7.5 V12.5', 'M13 30 H18'] : []),  // crisp blue + / − control signs
      ...(!currentOutput ? outPlusMinus : []),                                       // crisp blue + / − inside circle
    ],
    circles: [{ cx: 39, cy: 20, r: 9 }],
    refPos: { x: 30, y: -5, align: 'middle' }, valPos: { x: 30, y: 50, align: 'middle' },
    props: [{ name: 'GAIN', default: '1', kind: 'num', unit, help: { E: 'Vout/Vcontrol', G: 'Iout/Vcontrol (S)', F: 'Iout/Icontrol', H: 'Vout/Icontrol (Ω)' }[letter] }],
    valueProp: 'GAIN',
    netline: (n, N, v) => currentControlled
      ? [`V__SENSE_${n} ${N[2]} ${N[3]} 0`, `${n} ${N[0]} ${N[1]} V__SENSE_${n} ${v.GAIN}`].join('\n')
      : `${n} ${N[0]} ${N[1]} ${N[2]} ${N[3]} ${v.GAIN}`,
  };
};

// Time-controlled switches (PSpice Sw_tClose / Sw_tOpen behaviour): an ngspice voltage-controlled
// switch driven by a private PWL control source. Bias point: tClose is open, tOpen is closed.
//
// Canonical geometry (local units, pins at (0,0) and (40,0)): leads to two contact circles at
// x=13 and x=27 (r=2); the blade pivots on the left contact. Sw_tClose is drawn OPEN (blade raised,
// arrow swinging down = closes); Sw_tOpen is drawn CLOSED (blade on the right contact, arrow swinging
// up = opens). The arrow is an arc around the pivot computed from angles, so it never crosses the blade.
const r2 = (v: number) => Math.round(v * 100) / 100;
function arcArrow(cx: number, cy: number, r: number, fromDeg: number, toDeg: number): string[] {
  const pt = (deg: number) => [cx + r * Math.cos((deg * Math.PI) / 180), cy - r * Math.sin((deg * Math.PI) / 180)];
  const [x0, y0] = pt(fromDeg), [x1, y1] = pt(toDeg);
  const ccw = toDeg > fromDeg; // counter-clockwise on screen when the angle increases
  const arc = `M${r2(x0)} ${r2(y0)} A${r} ${r} 0 0 ${ccw ? 0 : 1} ${r2(x1)} ${r2(y1)}`;
  // tangent at the tip in the direction of travel (screen coordinates, y down)
  const t = (toDeg * Math.PI) / 180, s = ccw ? 1 : -1;
  const dx = -Math.sin(t) * s, dy = -Math.cos(t) * s;
  const back = Math.atan2(-dy, -dx), L = 3.2, spread = (28 * Math.PI) / 180;
  const b1 = [x1 + L * Math.cos(back + spread), y1 + L * Math.sin(back + spread)];
  const b2 = [x1 + L * Math.cos(back - spread), y1 + L * Math.sin(back - spread)];
  return [arc, `M${r2(b1[0])} ${r2(b1[1])} L${r2(x1)} ${r2(y1)} L${r2(b2[0])} ${r2(b2[1])}`];
}

const swTime = (closing: boolean): PartDef => ({
  name: closing ? 'Sw_tClose' : 'Sw_tOpen',
  description: closing ? 'Time-controlled switch: open, closes at TCLOSE' : 'Time-controlled switch: closed, opens at TOPEN',
  category: 'Switches', refPrefix: 'U', spiceLetter: 'S',
  pins: [{ name: '1', x: 0, y: 0 }, { name: '2', x: 40, y: 0 }],
  paths: [
    'M0 0 H11 M29 0 H40',
    closing ? 'M14.6 -1.2 L26 -9.5' : 'M14.7 -1.0 L27.5 -2.2',
    ...(closing ? arcArrow(13, 0, 15, 62, 22) : arcArrow(13, 0, 15, 22, 62)),
  ],
  circles: [{ cx: 13, cy: 0, r: 2 }, { cx: 27, cy: 0, r: 2 }],
  refPos: { x: 4, y: -10, align: 'start' }, valPos: { x: 20, y: 12, align: 'middle' },
  props: [
    { name: closing ? 'TCLOSE' : 'TOPEN', default: '0', kind: 'num', unit: 's', help: closing ? 'Time the switch closes' : 'Time the switch opens' },
    { name: 'TTRAN', default: '1u', kind: 'num', unit: 's', help: 'Transition time' },
    { name: 'RCLOSED', default: '0.01', kind: 'num', unit: 'Ω' },
    { name: 'ROPEN', default: '1Meg', kind: 'num', unit: 'Ω' },
  ], valueProp: closing ? 'TCLOSE' : 'TOPEN',
  netline: (n, N, v, _p, num) => {
    const t = num[closing ? 'TCLOSE' : 'TOPEN'], tt = Math.max(num.TTRAN, 1e-12);
    const [a, b] = closing ? [0, 1] : [1, 0];
    const f = (x: number) => +x.toPrecision(12);
    const pwl = t > 0 ? `0 ${a} ${f(t)} ${a} ${f(t + tt)} ${b}` : `0 ${a} ${f(tt)} ${b}`;
    const ctl = `__sw_${n}`;
    return [`${n} ${N[0]} ${N[1]} ${ctl} 0 SW_${n}`, `V${ctl} ${ctl} 0 PWL(${pwl})`,
      `.model SW_${n} SW(Ron=${v.RCLOSED} Roff=${v.ROPEN} Vt=0.5 Vh=0)`].join('\n');
  },
});

/** PSpice BUBBLE (port library): connects nets by name without drawing wires. Pin at the circle's edge. */
const bubble: PartDef = {
  name: 'BUBBLE', description: 'Bubble: connects every pin/wire with the same LABEL (no wire needed)', category: 'Connectors',
  refPrefix: '', spiceLetter: '', isBubble: true,
  pins: [{ name: '1', x: 0, y: 0 }],
  paths: ['M0 0 H6'], circles: [{ cx: 10, cy: 0, r: 4 }],                     // pin — stub — bubble (Ctrl+R to turn it)
  refPos: { x: 6, y: -7, align: 'start' }, valPos: { x: 6, y: -7, align: 'start' },
  props: [{ name: 'LABEL', default: '', kind: 'text', help: 'Net name — bubbles with the same LABEL are connected ("0" = ground)' }],
  valueProp: 'LABEL',
};

export const PARAM_SLOTS = 3;
const paramBlock: PartDef = {
  name: 'PARAM', description: 'PARAMETERS block: global parameters for {expressions} and parametric sweeps',
  category: 'Special', refPrefix: '', spiceLetter: '', pins: [], paths: [], isParam: true,
  refPos: { x: 0, y: 0, align: 'start' }, valPos: { x: 0, y: 0, align: 'start' },
  props: Array.from({ length: PARAM_SLOTS }, (_, i) => [
    { name: `NAME${i + 1}`, default: '', kind: 'text' as const, optional: true, help: 'Parameter name, e.g. Rh' },
    { name: `VALUE${i + 1}`, default: '', kind: 'text' as const, optional: true, help: 'Value (1k) or {expression}' },
  ]).flat(),
};

const kLinear: PartDef = {
  name: 'K_Linear', description: 'Magnetic coupling between two inductors (K L1 L2 k)', category: 'Special',
  refPrefix: 'K', spiceLetter: 'K', isCoupling: true, pins: [],
  paths: ['M-6 -10 H6 M-6 -7 H6', 'M-10 -4 C-14 0 -14 8 -10 12', 'M10 -4 C14 0 14 8 10 12'],
  texts: [{ x: 0, y: 6, t: 'K', size: 10 }],
  refPos: { x: 18, y: -2, align: 'start' }, valPos: { x: 18, y: 10, align: 'start' },
  props: [
    { name: 'L1', default: 'L1', kind: 'text', help: 'First inductor reference (e.g. L1)' },
    { name: 'L2', default: 'L2', kind: 'text', help: 'Second inductor reference (e.g. L2)' },
    { name: 'COUPLING', default: '0.99', kind: 'num', help: 'Coupling factor k (0 < k < 1)' },
  ],
  valueProp: 'COUPLING',
  netline: (n, _N, v) => `${n} ${v.L1} ${v.L2} ${v.COUPLING}`,
};

const agnd: PartDef = {
  name: 'AGND', description: 'Analog ground (SPICE node 0)', category: 'Ground', refPrefix: '', spiceLetter: '',
  pins: [{ name: 'GND', x: 0, y: 0 }],
  paths: ['M0 0 V10 M-10 10 H10 L0 20 Z'],
  texts: [], refPos: { x: 14, y: 20, align: 'start' }, valPos: { x: 14, y: 20, align: 'start' },
  props: [], isGround: true,
};

const gndEarth: PartDef = {
  name: 'GND_EARTH', description: 'Earth ground (SPICE node 0)', category: 'Ground', refPrefix: '', spiceLetter: '',
  cssClass: 'gnd-earth',
  pins: [{ name: 'GND', x: 0, y: 0 }],
  paths: ['M0 0 V10 M-10 10 H10 M-6 14 H6 M-2 18 H2'],
  refPos: { x: 14, y: 20, align: 'start' }, valPos: { x: 14, y: 20, align: 'start' },
  props: [], isGround: true,
};

export const LIBRARY: PartDef[] = [
  res, cap, ind, vdc, idc, vsin, vpulse, vac, vpwl, iac, isin, ipulse,
  diode, zener, npn2n2222, pnp2n2907, nmos, pmos, opamp741,
  ctrlSrc('E', 'Voltage-controlled voltage source (VCVS)', 'V/V'),
  ctrlSrc('F', 'Current-controlled current source (CCCS)', 'A/A'),
  ctrlSrc('G', 'Voltage-controlled current source (VCCS)', 'A/V'),
  ctrlSrc('H', 'Current-controlled voltage source (CCVS)', 'V/A'),
  swTime(true), swTime(false), kLinear, paramBlock, bubble,
  agnd, gndEarth,
];

function namedDiode(name: string, description: string, params: string, led = false): PartDef {
  return {
    ...diode, name, description,
    paths: [...diode.paths, ...(led ? ['M23 -10 L35 -22 H30 M35 -22 V-17 M29 -7 L41 -19 H36 M41 -19 V-14'] : [])],
    models: ['.model ' + name + ' D(' + params + ')'],
    netline: (n, pins) => [n, ...pins, name].join(' '),
  };
}

function namedBjt(name: string, polarity: 'NPN' | 'PNP', params: string): PartDef {
  return {
    ...(polarity === 'NPN' ? npn2n2222 : pnp2n2907), name, description: polarity + ' general-purpose bipolar transistor',
    models: ['.model ' + name + ' ' + polarity + '(' + params + ')'],
    netline: (n, pins) => [n, ...pins, name].join(' '),
  };
}

function jfet(name: string, channel: 'NJF' | 'PJF', params: string): PartDef {
  return {
    name, description: channel === 'NJF' ? 'N-channel junction FET' : 'P-channel junction FET',
    category: 'Semiconductors', refPrefix: 'J', spiceLetter: 'J', props: [],
    pins: [{ name: 'D', x: 20, y: 0 }, { name: 'G', x: 0, y: 20 }, { name: 'S', x: 20, y: 40 }],
    paths: ['M0 20 H11 M13 8 V32 M13 11 H20 V0 M13 29 H20 V40'],
    fills: [channel === 'NJF' ? 'M13 20 L7 17 L7 23 Z' : 'M6 20 L12 17 L12 23 Z'],
    circles: [{ cx: 15, cy: 20, r: 14 }],
    refPos: { x: 30, y: 13, align: 'start' }, valPos: { x: 30, y: 30, align: 'start' },
    models: ['.model ' + name + ' ' + channel + '(' + params + ')'],
    netline: (n, pins) => [n, ...pins, name].join(' '),
  };
}

const irf150: PartDef = {
  ...nmos, name: 'IRF150', description: 'N-channel power MOSFET (nominal Level 1 model)',
  props: [{ name: 'W', default: '1', kind: 'num' }, { name: 'L', default: '1', kind: 'num' }],
  models: ['.model IRF150 NMOS(Level=1 Vto=3.2 Kp=2.8 Lambda=0.014 Rd=0.035 Rs=0.02 Cbd=700p CgsO=1.2n CgdO=350p)'],
  netline: (n, [d, g, s], v) => [n, d, g, s, s, 'IRF150', 'W=' + v.W, 'L=' + v.L].join(' '),
};

const idealOpamp: PartDef = {
  ...opamp741, name: 'OPAMP', description: 'Ideal three-pin op-amp approximation with high open-loop gain',
  props: [{ name: 'GAIN', default: '1Meg', kind: 'num' }], models: undefined,
  netline: (n, [a, b, out], v) => ['E_' + n, out, '0', a, b, v.GAIN].join(' '),
};

function poweredOpamp(name: string, gain: number, gbw: number, inputR: string, upperHeadroom: number, lowerHeadroom: number): PartDef {
  const poleCap = gain / (2 * Math.PI * gbw * 1000);
  return {
    ...opamp741, name, description: 'Single op-amp section with supply pins and a dominant-pole model',
    pins: [...opamp741.pins, { name: 'V+', x: 20, y: 0 }, { name: 'V-', x: 20, y: 40 }],
    paths: [...opamp741.paths, 'M20 0 V9 M20 31 V40'],
    refPos: { x: 29, y: 1, align: 'start' }, valPos: { x: 29, y: 40, align: 'start' },
    models: [
      [
        '.subckt ' + name + ' inp inn out vp vn',
        'Rin inp inn ' + inputR,
        'Eamp drive 0 inp inn ' + gain,
        'Rp drive pole 1k',
        'Cp pole 0 ' + poleCap,
        // Shunt the pole node at the rails so the in-range feedback path stays linear.
        'Bhi pole 0 I=1e7*max(V(pole,vp)+' + upperHeadroom + ',0)',
        'Blo pole 0 I=1e7*min(V(pole,vn)-' + lowerHeadroom + ',0)',
        'Ebuf buf 0 pole 0 1',
        'Rout buf out 50',
        '.ends ' + name,
      ].join('\n'),
    ],
    netline: (n, pins) => [n, ...pins, name].join(' '),
  };
}

const potentiometer: PartDef = {
  ...res, name: 'R_var', description: 'Three-terminal potentiometer with fractional wiper position',
  pins: [...res.pins, { name: 'W', x: 20, y: -20 }],
  paths: [...res.paths, 'M20 -20 V-7 M17 -11 L20 -7 L23 -11'],
  refPos: { x: 7, y: -12, align: 'middle' },
  props: [...res.props, { name: 'SET', default: '0.5', kind: 'num', help: 'Fraction from terminal 1 toward terminal 2 (0 to 1)' }],
  netline: (n, [a, b, w], _v, _p, values) => {
    const set = Math.min(1, Math.max(0, values.SET));
    return [
      [n + '_1', a, w, Math.max(1e-9, values.VALUE * set)].join(' '),
      [n + '_2', w, b, Math.max(1e-9, values.VALUE * (1 - set))].join(' '),
    ].join('\n');
  },
};

const transformer: PartDef = {
  name: 'XFRM_LINEAR', description: 'Four-terminal linear coupled transformer', category: 'Passive',
  refPrefix: 'T', spiceLetter: 'X',
  pins: [{ name: '1', x: 0, y: 0 }, { name: '2', x: 0, y: 40 }, { name: '3', x: 60, y: 0 }, { name: '4', x: 60, y: 40 }],
  paths: [
    'M0 0 H16 V6 C29 6 29 15 16 15 C29 15 29 24 16 24 C29 24 29 33 16 33 V40 H0',
    'M60 0 H44 V6 C31 6 31 15 44 15 C31 15 31 24 44 24 C31 24 31 33 44 33 V40 H60',
    'M28 4 V36 M32 4 V36',
  ],
  fills: ['M9 5 a1.5 1.5 0 1 0 3 0 a1.5 1.5 0 1 0 -3 0', 'M48 5 a1.5 1.5 0 1 0 3 0 a1.5 1.5 0 1 0 -3 0'],
  refPos: { x: 30, y: -7, align: 'middle' }, valPos: { x: 30, y: 53, align: 'middle' },
  props: [{ name: 'L1', default: '10m', kind: 'num', unit: 'H' }, { name: 'L2', default: '40m', kind: 'num', unit: 'H' },
    { name: 'COUPLING', default: '0.99', kind: 'num' }],
  valueProp: 'COUPLING',
  netline: (n, [a, b, c, d], v) => [
    ['L__pri_' + n, a, b, v.L1], ['L__sec_' + n, c, d, v.L2],
    ['K__' + n, 'L__pri_' + n, 'L__sec_' + n, v.COUPLING],
  ].map(line => line.join(' ')).join('\n'),
};

const polarizedCap: PartDef = {
  ...cap, name: 'C_elect', description: 'Polarized capacitor',
  paths: ['M0 0 H17 M17 -9 V9 M40 0 H24 M26 -9 Q19 0 26 9'],
  texts: [{ x: 10, y: -4, t: '+', size: 8 }],
  props: [{ ...cap.props[0], default: '10u' }, cap.props[1]],
};

const ipwl: PartDef = {
  ...vpwl, name: 'IPWL', description: 'Piecewise-linear current source', refPrefix: 'I', spiceLetter: 'I',
  props: [{ name: 'POINTS', default: '0 0 1m 1m 2m 1m', kind: 'text', help: 'Time/current pairs' }],
};

function waveformProp(name: string, defaultValue: string): PropDef {
  return { name, default: defaultValue, kind: 'num' };
}

function expSource(letter: 'V' | 'I'): PartDef {
  const keys = [letter + '1', letter + '2', 'TD1', 'TAU1', 'TD2', 'TAU2'];
  return {
    ...vpwl, name: letter + 'EXP', description: 'Exponential ' + (letter === 'V' ? 'voltage' : 'current') + ' source',
    refPrefix: letter, spiceLetter: letter,
    paths: [...srcBody.paths, 'M-7 25 C-4 12 1 15 2 16 C3 22 6 24 7 24'],
    props: [waveformProp(keys[0], '0'), waveformProp(keys[1], letter === 'V' ? '1' : '1m'),
      waveformProp('TD1', '1m'), waveformProp('TAU1', '0.2m'), waveformProp('TD2', '3m'), waveformProp('TAU2', '0.3m')],
    valueProp: keys[1],
    netline: (n, pins, v) => [n, ...pins, 'EXP(' + keys.map(key => v[key]).join(' ') + ')'].join(' '),
  };
}

const sffm: PartDef = {
  ...vpwl, name: 'VSFFM', description: 'Single-frequency frequency-modulated voltage source',
  paths: [...srcBody.paths, 'M-8 20 Q-4 8 0 20 Q2 30 4 20 Q5 13 7 20'],
  props: [waveformProp('VOFF', '0'), waveformProp('VAMPL', '1'), waveformProp('FC', '10k'),
    waveformProp('MOD', '1'), waveformProp('FS', '1k')],
  valueProp: 'VAMPL',
  netline: (n, pins, v) => [n, ...pins, 'SFFM(' + [v.VOFF, v.VAMPL, v.FC, v.MOD, v.FS].join(' ') + ')'].join(' '),
};

function polynomial(letter: 'E' | 'F' | 'G' | 'H'): PartDef {
  const base = ctrlSrc(letter, 'Single-input PSpice polynomial controlled source', '');
  const currentControl = letter === 'F' || letter === 'H';
  const props = [waveformProp('P0', '0'), waveformProp('P1', '1'), ...['P2', 'P3', 'P4'].map(name => waveformProp(name, '0'))];
  return {
    ...base, name: letter + 'POLY', props, valueProp: 'P1',
    netline: (n, [out, ground, a, b], _v, _p, values) => {
      const sense = 'V__sense_' + n;
      const control = currentControl ? 'I(' + sense + ')' : 'V(' + a + ',' + b + ')';
      // The bundled WASM has no XSPICE code models. A B source evaluates the same polynomial.
      const expr = props.reduceRight((tail, p) => tail ? values[p.name] + '+' + control + '*(' + tail + ')' : String(values[p.name]), '');
      const source = ['B_' + n, out, ground, (letter === 'E' || letter === 'H' ? 'V=' : 'I=') + expr].join(' ');
      return currentControl ? [sense, a, b, '0'].join(' ') + '\n' + source : source;
    },
  };
}

function behavioralSource(letter: 'E' | 'G'): PartDef {
  return {
    ...ctrlSrc(letter, 'Behavioral source controlled by the differential input voltage', ''),
    name: letter + 'VALUE',
    props: [waveformProp('GAIN', '1'), waveformProp('OFFSET', '0')],
    valueProp: 'GAIN',
    netline: (n, [out, ground, a, b], v) =>
      ['B_' + n, out, ground, (letter === 'E' ? 'V=' : 'I=') + v.GAIN + '*V(' + a + ',' + b + ')+' + v.OFFSET].join(' '),
  };
}

export const EXTENDED_LIBRARY: PartDef[] = [
  behavioralSource('E'), behavioralSource('G'), polynomial('E'), polynomial('F'), polynomial('G'), polynomial('H'),
  namedDiode('D1N4002', 'General-purpose silicon rectifier', 'Is=12n N=1.8 Rs=0.034 Bv=100 Ibv=10u Cjo=35p Tt=2u'),
  namedDiode('D1N5819', 'Schottky rectifier', 'Is=31u N=1.05 Rs=0.055 Bv=40 Ibv=1m Cjo=110p'),
  namedDiode('LED', 'Red light-emitting diode', 'Is=1e-16 N=2 Rs=10 Cjo=12p Eg=1.8', true),
  namedBjt('Q2N3904', 'NPN', 'Is=6.734f Bf=200 Vaf=74 Ikf=0.066 Cje=4.49p Cjc=3.64p Tf=300p Tr=240n'),
  namedBjt('Q2N3906', 'PNP', 'Is=1.41f Bf=180 Vaf=18.7 Ikf=0.08 Cje=8.1p Cjc=9.5p Tf=500p Tr=33n'),
  jfet('J2N3819', 'NJF', 'Vto=-3 Beta=1.3m Lambda=0.02 Rd=5 Rs=5 Cgs=3p Cgd=2p'),
  jfet('J2N5460', 'PJF', 'Vto=-2.5 Beta=0.5m Lambda=0.02 Rd=10 Rs=10 Cgs=4p Cgd=3p'),
  irf150, poweredOpamp('LM324', 100000, 1000000, '20Meg', 1.5, 0.02),
  poweredOpamp('TL081', 200000, 3000000, '1T', 1.5, 1.5), idealOpamp, potentiometer, transformer, polarizedCap,
  expSource('V'), sffm, expSource('I'), ipwl,
];

export const PART_CATALOG = [...LIBRARY, ...EXTENDED_LIBRARY];

export function modelCard(line: string) {
  const match = /^\.model[ \t]+([\w]+)[ \t]+([\w]+)[ \t]*\((.*)\)[ \t]*$/i.exec(line);
  return match ? { name: match[1], type: match[2], parameters: match[3] } : undefined;
}

export function modelParameters(text: string): string | null {
  const inputs = text.trim().replace(/[ \t]*=[ \t]*/g, '=').split(/[\s,]+/).filter(Boolean);
  if (!inputs.length) return '';
  return inputs.every(input => {
    const match = /^([A-Za-z]\w*)=([+-]?[\d.][\d.A-Za-z+-]*)$/.exec(input);
    return !!match && parseSpiceNumber(match[2]).ok;
  }) ? inputs.join(' ') : null;
}

export function editablePartModel(part: Part) {
  const def = getDef(part.type);
  const first = def.models?.map(modelCard).find(Boolean);
  if (first) return first;
  if (def.spiceLetter === 'S') return {
    name: 'SW_' + part.ref, type: 'SW',
    parameters: 'Ron=' + (part.props.RCLOSED ?? '0.01') + ' Roff=' + (part.props.ROPEN ?? '1Meg') + ' Vt=0.5 Vh=0',
  };
  return undefined;
}

export const PART_MAP: Record<string, PartDef> = Object.fromEntries(PART_CATALOG.map(d => [d.name, d]));
export const findDef = (name: string): PartDef | undefined => PART_MAP[name] ?? PART_CATALOG.find(d => d.name.toLowerCase() === name.toLowerCase());
export const getDef = (type: string): PartDef => {
  const d = PART_MAP[type];
  if (!d) throw new Error(`Unknown part type ${type}`);
  return d;
};

/** Transform local symbol point to world coordinates (rotation CCW on screen, mirror about local Y axis first). */
export function xf(p: Part, lx: number, ly: number): Pt {
  let x = p.mirror ? -lx : lx, y = ly;
  for (let i = 0; i < p.rot; i++) { const t = x; x = y; y = -t; }
  return { x: p.x + x, y: p.y + y };
}

export function pinPositions(p: Part): { name: string; x: number; y: number }[] {
  return getDef(p.type).pins.map(pin => ({ name: pin.name, ...xf(p, pin.x, pin.y) }));
}

export function svgTransform(p: Part): string {
  return `translate(${p.x} ${p.y}) rotate(${-90 * p.rot}) scale(${p.mirror ? -1 : 1} 1)`;
}

export function defaultProps(def: PartDef): Record<string, string> {
  return Object.fromEntries(def.props.map(pr => [pr.name, pr.default]));
}
