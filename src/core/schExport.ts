import { onWire } from './connectivity';
import { pinPositions } from './library';
import { Label, SchematicDoc } from './model';

const attribute = (key: string, value: string) => '  a 1 u 0 0 0 0 hln 100 ' + key + '=' + value.replace(/[\r\n\u0000]/g, ' ');

/** Write the parts, connectivity and analysis records understood by the PSpice 9.x ASCII importer. */
export function exportPspiceSch(doc: SchematicDoc): string {
  if (!doc.parts.length && !doc.wires.length) throw new Error('Place a part or wire before exporting a PSpice schematic.');
  const out = ['*Schematics Version 9.2', '@parts'];
  const orientation = ['r', 'u', 'l', 'd'];
  for (const [index, part] of doc.parts.entries()) {
    out.push(`part ${index + 1} ${part.type} ${part.x} ${part.y} ${orientation[part.rot]}${part.mirror ? 'f' : ''}`);
    if (part.ref) out.push(attribute('REFDES', part.ref));
    for (const [key, value] of Object.entries(part.props)) {
      if (/^[A-Z0-9_]+$/i.test(key) && value) out.push(attribute(key, value));
    }
  }
  const labels = new Map<string, Label[]>();
  let nextPart = doc.parts.length + 1;
  const pins = new Set(doc.parts.flatMap(pinPositions).map(p => `${p.x},${p.y}`));
  for (const label of doc.labels) {
    if (label.kind !== 'alias') continue;
    const wire = doc.wires.find(w => onWire(w, label));
    if (wire) labels.set(wire.id, [...labels.get(wire.id) ?? [], label]);
    else if (pins.has(`${label.x},${label.y}`)) {
      out.push(`part ${nextPart++} BUBBLE ${label.x} ${label.y} r`, attribute('LABEL', label.text));
    }
  }
  out.push('@conn');
  for (const wire of doc.wires) {
    out.push(`seg ${wire.a.x} ${wire.a.y} ${wire.b.x} ${wire.b.y}`);
    for (const label of labels.get(wire.id) ?? []) out.push(attribute('LABEL', label.text));
  }
  for (const j of doc.junctions) out.push(`junc ${j.x} ${j.y}`);
  out.push('@markers');
  for (const marker of doc.markers) if (marker.kind === 'V') out.push(`marker V ${marker.x} ${marker.y}`);
  const { tran, dc, ac } = doc.profile;
  out.push('@analysis');
  const card = (tokens: string[]) => tokens.map(token => token.trim().replace(/\s/g, '')).join(' ');
  if (tran.enabled) {
    const tokens = ['.tran', tran.printStep, tran.finalTime, tran.noPrint || '0', tran.stepCeiling || '0'];
    if (tran.uic) tokens.push('UIC');
    out.push(card(tokens));
  }
  if (dc.enabled && dc.varType !== 'param') out.push(card(['.dc', dc.source, dc.start, dc.end, dc.incr]));
  if (ac.enabled) out.push(card(['.ac', ac.sweep, ac.points, ac.start, ac.end]));
  return out.join('\n') + '\n';
}
