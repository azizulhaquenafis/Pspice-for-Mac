import { describe, expect, it } from 'vitest';
import { Builder } from '../src/core/examples';
import { EXTENDED_LIBRARY, findDef, getDef, modelParameters } from '../src/core/library';
import { newId, Part } from '../src/core/model';
import { generateNetlist } from '../src/core/netlist';
import { deserialize, serialize } from '../src/core/serialize';
import { runSchematic } from '../src/sim/schematicSim';
import { Plot, getVector } from '../src/sim/types';
import { WasmCoreNgspiceEngine } from '../src/sim/wasmCore';

const engine = new WasmCoreNgspiceEngine();
const connect = (b: Builder, part: Part, pin: string, node: string) => {
  const point = b.pin(part, pin);
  if (node === '0') b.gnd(point);
  else b.doc.labels.push({ id: newId('l'), kind: 'alias', text: node, ...point });
};

function fixture() {
  const b = new Builder();
  let x = 100;
  const part = (type: string, ref: string, nodes: string[], props = {}) => {
    const p = b.part(type, ref, x, 100, 0, props);
    x += 140;
    getDef(type).pins.forEach((pin, index) => connect(b, p, pin.name, nodes[index]));
    return p;
  };
  const voltage = (ref: string, node: string, dc: number) => part('VDC', ref, [node, '0'], { DC: String(dc) });
  return { b, part, voltage };
}

async function simulate(b: Builder, kind: Plot['kind'] = 'op') {
  const nl = generateNetlist(b.doc);
  expect(nl.diagnostics.filter(d => d.level === 'error')).toEqual([]);
  const run = await runSchematic(b.doc, engine);
  expect(run.result.ok, run.result.errors.join('\n')).toBe(true);
  expect(run.result.errors).toEqual([]);
  return run.result.plots.find(p => p.kind === kind)!;
}

const sample = (plot: Plot, name: string) => {
  const vector = getVector(plot, name);
  expect(vector, name).toBeDefined();
  return vector!.re[0];
};

const tran = { enabled: true, printStep: '10u', finalTime: '4m', stepCeiling: '10u', noPrint: '0', uic: false };

describe('Partition C extended library', () => {
  it('registers 24 distinct symbols with SVG geometry', () => {
    expect(EXTENDED_LIBRARY).toHaveLength(24);
    const names = EXTENDED_LIBRARY.map(def => def.name);
    expect(new Set(names).size).toBe(24);
    expect(EXTENDED_LIBRARY.every(def => def.paths.length && def.pins.length >= 2)).toBe(true);
    for (const name of names) expect(findDef(name.toLowerCase())?.name).toBe(name);
  });

  it.each([
    ['D1N4002', 12e-9, 1.8, 0.034],
    ['D1N5819', 31e-6, 1.05, 0.055],
    ['LED', 1e-16, 2, 10],
  ] as const)('%s matches its nominal forward diode equation at 1 mA', async (type, saturation, ideality, rs) => {
    const { b, part } = fixture();
    part(type, 'D1', ['OUT', '0']);
    part('IDC', 'I1', ['0', 'OUT'], { DC: '1m' });
    const expected = ideality * 0.0258649 * Math.log1p(0.001 / saturation) + 0.001 * rs;
    expect(sample(await simulate(b), 'v(out)')).toBeCloseTo(expected, 3);
  });

  it.each([
    ['Q2N3904', 1], ['Q2N3906', -1], ['J2N3819', 1], ['J2N5460', -1], ['IRF150', 1],
  ] as const)('%s conducts with the expected polarity and responds to base/gate bias', async (type, sign) => {
    const { b, part, voltage } = fixture();
    part(type, getDef(type).refPrefix + '1', ['DRAIN', 'CTRL', '0']);
    voltage('VD', 'DRAIN', sign * 5);
    const control = voltage('VG', 'CTRL', type.startsWith('Q') ? sign * 0.65 : type.startsWith('J') ? 0 : 5);
    const on = -sign * sample(await simulate(b), 'i(vd)');
    expect(on).toBeGreaterThan(type.startsWith('Q') ? 1e-5 : 0.001);
    control.props.DC = String(type.startsWith('J') ? -sign * 4 : 0);
    const off = Math.abs(sample(await simulate(b), 'i(vd)'));
    expect(off).toBeLessThan(on / 100);
  });

  it.each(['LM324', 'TL081', 'OPAMP'])('%s drives a follower and powered models limit the output swing', async type => {
    const { b, part, voltage } = fixture();
    const powered = type !== 'OPAMP';
    part(type, 'U1', powered ? ['IN', 'OUT', 'OUT', 'VP', 'VN'] : ['IN', 'OUT', 'OUT']);
    if (powered) {
      voltage('VP', 'VP', 5);
      voltage('VN', 'VN', -5);
    }
    const input = voltage('VIN', 'IN', 1);
    part('R', 'RL', ['OUT', '0'], { VALUE: '10k' });
    expect(sample(await simulate(b), 'v(out)')).toBeCloseTo(1, 3);
    if (powered) {
      input.props.DC = '4.5';
      expect(sample(await simulate(b), 'v(out)')).toBeCloseTo(3.5 / 1.005, 3);
    }
  });

  it.each(['EVALUE', 'GVALUE', 'EPOLY', 'FPOLY', 'GPOLY', 'HPOLY'])('%s evaluates its control and coefficients', async type => {
    const { b, part, voltage } = fixture();
    const currentControl = type[0] === 'F' || type[0] === 'H';
    const currentOut = type[0] === 'F' || type[0] === 'G';
    const isValue = type.endsWith('VALUE');
    if (currentControl) part('IDC', 'I1', ['0', 'CTRL'], { DC: '1m' });
    else voltage('VIN', 'CTRL', 2);
    part(type, type[0] + '1', ['OUT', '0', 'CTRL', '0'], isValue ? { GAIN: '0.5', OFFSET: '0.25' }
      : currentControl ? { P1: '2', P2: '1k' } : { P1: '0.5', P2: '0.25' });
    part('R', 'RL', ['OUT', '0'], { VALUE: '1' });
    const expected = (isValue ? 1.25 : currentControl ? 0.003 : 2) * (currentOut ? -1 : 1);
    expect(sample(await simulate(b), 'v(out)')).toBeCloseTo(expected, 6);
  });

  it('R_var divides its full resistance at a fractional setting and at the endpoints', async () => {
    const { b, part, voltage } = fixture();
    voltage('V1', 'IN', 10);
    const pot = part('R_var', 'R1', ['IN', '0', 'OUT'], { SET: '0.25' });
    expect(sample(await simulate(b), 'v(out)')).toBeCloseTo(7.5, 8);
    pot.props.SET = '0';
    expect(sample(await simulate(b), 'v(out)')).toBeCloseTo(10, 8);
    pot.props.SET = '1';
    expect(sample(await simulate(b), 'v(out)')).toBeCloseTo(0, 8);
  });

  it('XFRM_LINEAR transforms an AC waveform using the winding ratio', async () => {
    const { b, part } = fixture();
    part('VAC', 'V1', ['SOURCE', '0'], { ACMAG: '1' });
    part('R', 'RS', ['SOURCE', 'IN'], { VALUE: '1' });
    part('XFRM_LINEAR', 'T1', ['IN', '0', 'OUT', '0']);
    part('R', 'RL', ['OUT', '0'], { VALUE: '10k' });
    b.doc.profile.ac = { enabled: true, sweep: 'lin', points: '1', start: '1k', end: '1k' };
    const p = await simulate(b, 'ac');
    const mag = (name: string) => {
      const v = getVector(p, name)!;
      return Math.hypot(v.re[0], v.im![0]);
    };
    expect(mag('v(out)') / mag('v(in)')).toBeCloseTo(1.98, 3);
  });

  it('C_elect charges with its specified RC time constant', async () => {
    const { b, part, voltage } = fixture();
    voltage('V1', 'IN', 1);
    part('R', 'R1', ['IN', 'OUT'], { VALUE: '1k' });
    part('C_elect', 'C1', ['OUT', '0'], { VALUE: '1u', IC: '0' });
    b.doc.profile.tran = { ...tran, uic: true };
    const p = await simulate(b, 'tran');
    const i = p.vectors[0].re.findIndex(t => t >= 0.001);
    expect(getVector(p, 'v(out)')!.re[i]).toBeCloseTo(1 - Math.exp(-p.vectors[0].re[i] / 0.001), 3);
  });

  it.each(['VEXP', 'VSFFM', 'IEXP', 'IPWL'])('%s follows its transient waveform equation', async type => {
    const { b, part } = fixture();
    const current = type[0] === 'I';
    part(type, type[0] + '1', ['OUT', '0']);
    part('R', 'RL', ['OUT', '0'], { VALUE: current ? '1k' : '1' });
    b.doc.profile.tran = tran;
    const p = await simulate(b, 'tran');
    const i = p.vectors[0].re.findIndex(t => t >= 0.0014);
    const t = p.vectors[0].re[i];
    const expected = type === 'IPWL' ? -1 : type === 'VSFFM'
      ? Math.sin(2 * Math.PI * 10000 * t + Math.sin(2 * Math.PI * 1000 * t))
      : (1 - Math.exp(-(t - 0.001) / 0.0002)) * (current ? -1 : 1);
    expect(getVector(p, 'v(out)')!.re[i]).toBeCloseTo(expected, 4);
  });

  it('isolates MODEL_OVERRIDE to one instance and round-trips it in .osch', async () => {
    const { b, part } = fixture();
    part('D1N4002', 'D1', ['A', '0'], { MODEL_OVERRIDE: 'Is=1u N=1 Rs=0.034' });
    part('D1N4002', 'D2', ['B', '0']);
    part('IDC', 'I1', ['0', 'A'], { DC: '1m' });
    part('IDC', 'I2', ['0', 'B'], { DC: '1m' });
    b.doc = deserialize(serialize(b.doc));
    const deck = generateNetlist(b.doc).text;
    expect(deck).toMatch(/^\.model OSMOD_D1 D\(/m);
    expect(deck).toMatch(/^D2 .* D1N4002$/m);
    const plot = await simulate(b);
    expect(sample(plot, 'v(a)')).toBeCloseTo(0.0258649 * Math.log1p(1000) + 0.000034, 3);
    expect(sample(plot, 'v(b)')).toBeGreaterThan(0.5);
    expect(modelParameters('Is=1u\n.control')).toBeNull();
  });
});
