import { describe, expect, it } from 'vitest';
import { divider } from '../src/core/examples';
import { newId } from '../src/core/model';
import { exportPspiceSch } from '../src/core/schExport';
import { importPspiceSch, isPspiceSchText } from '../src/core/schImport';
import { deserialize, serialize } from '../src/core/serialize';
import { runSchematic } from '../src/sim/schematicSim';
import { getVector } from '../src/sim/types';
import { WasmCoreNgspiceEngine } from '../src/sim/wasmCore';
import { addGraphic, annotateSchematic, findSchematic } from '../src/state/actions';
import { useStore } from '../src/state/store';

describe('Partition D schematic tools', () => {
  it('exports a divider to .sch, imports it and simulates the same circuit', async () => {
    const { doc } = divider();
    doc.profile.dc = { enabled: true, source: 'V1', start: '0', end: '10', incr: '5' };
    const text = exportPspiceSch(doc);
    expect(isPspiceSchText(text)).toBe(true);
    const imported = importPspiceSch(text, 'Divider.sch');
    expect(imported.skippedParts).toEqual([]);
    expect(imported.doc.title).toBe('Divider');
    expect(imported.doc.parts.map(p => [p.type, p.ref, p.rot, p.mirror])).toEqual(doc.parts.map(p => [p.type, p.ref, p.rot, p.mirror]));
    expect(imported.doc.labels.map(label => label.text)).toEqual(['OUT']);
    const run = await runSchematic(imported.doc, new WasmCoreNgspiceEngine());
    expect(run.result.errors).toEqual([]);
    const op = run.result.plots.find(p => p.kind === 'op')!;
    expect(getVector(op, 'v(out)')!.re[0]).toBeCloseTo(6, 9);
    const dc = run.result.plots.find(p => p.kind === 'dc')!;
    expect([...getVector(dc, 'v(out)')!.re]).toEqual([0, 3, 6]);
  });

  it('finds reference, value and net alias case-insensitively', () => {
    const { doc } = divider();
    expect(findSchematic(doc, ' r1 ').map(hit => hit.id)).toEqual([doc.parts.find(p => p.ref === 'R1')!.id]);
    expect(findSchematic(doc, '2K')[0]?.text).toBe('R1 · 2k');
    expect(findSchematic(doc, 'out')[0]?.kind).toBe('labels');
    expect(findSchematic(doc, ' ')).toEqual([]);
  });

  it('annotates in page order as a single undoable command and remaps source references', () => {
    const { doc } = divider();
    const r1 = doc.parts.find(p => p.ref === 'R1')!, r2 = doc.parts.find(p => p.ref === 'R2')!;
    r1.ref = 'R9';
    r2.ref = 'R6';
    doc.parts.find(p => p.ref === 'V1')!.ref = 'V7';
    doc.probeTraces = ['I(R9)'];
    doc.profile.dc.source = 'V7';
    const state = useStore.getState();
    state.loadText(serialize(doc), 'annotate.osch');
    state.commit(annotateSchematic, 'Annotated');
    const result = useStore.getState().doc;
    expect(result.parts.find(p => p.id === r1.id)?.ref).toBe('R1');
    expect(result.parts.find(p => p.id === r2.id)?.ref).toBe('R2');
    expect(result.profile.dc.source).toBe('V1');
    expect(result.probeTraces).toEqual(['I(R1)']);
    expect(result.wires).toEqual(doc.wires);
    state.undo();
    expect(useStore.getState().doc.parts.find(p => p.id === r1.id)?.ref).toBe('R9');
    state.redo();
    expect(useStore.getState().doc.parts.find(p => p.id === r1.id)?.ref).toBe('R1');
  });

  it('round-trips version-1 page metadata and four graphics, with undo and validation', () => {
    const { doc } = divider();
    doc.pageSize = 'A3';
    doc.titleBlock = { documentNumber: 'EE-102', revision: '2' };
    const a = { x: 10, y: 20 }, b = { x: 30, y: 40 }, c = { x: 50, y: 20 };
    doc.graphics = [
      { id: newId('g'), kind: 'box', points: [a, b] },
      { id: newId('g'), kind: 'arc', points: [a, b, c] },
      { id: newId('g'), kind: 'polyline', points: [a, b, c] },
    ];
    const state = useStore.getState();
    state.loadText(serialize(doc), 'graphics.osch');
    addGraphic('circle', [a, c]);
    const withGraphic = useStore.getState().doc;
    const copy = deserialize(serialize(withGraphic));
    expect(copy.graphics).toEqual(withGraphic.graphics);
    expect(copy.graphics).toHaveLength(4);
    expect(copy.pageSize).toBe('A3');
    expect(copy.titleBlock).toEqual(doc.titleBlock);
    expect(() => deserialize(JSON.stringify({ ...doc, pageSize: 'Z' }))).toThrow('Invalid schematic page size');
    expect(() => deserialize(JSON.stringify({ ...doc, graphics: [{ id: 'bad', kind: 'arc', points: [a] }] }))).toThrow('Invalid schematic graphic');
    state.undo();
    expect(useStore.getState().doc.graphics).toHaveLength(3);
  });
});
