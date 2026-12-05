// Clean-room importer for legacy MicroSim / OrCAD PSpice 9.1 / 9.2 ASCII `.sch` schematic files.
// Supports `@parts`/`*parts`, `@conn`/`*wires`, `part`/`p`, `seg`/`w`, `junc`/`j`, `a ... KEY=VAL`,
// `@markers`, and `@analysis` sections, mapping standard PSpice library symbols onto OpenSpice parts.

import { defaultProps, findDef } from './library';
import { emptyDoc, Label, Marker, newId, Part, Rot, SchematicDoc, snap, Wire } from './model';

export interface SchImportResult {
  doc: SchematicDoc;
  notes: string[];
  skippedParts: string[];
}

/** Map PSpice 9.1 / 9.2 standard library part names to OpenSpice library types. */
const PSPICE_PART_ALIASES: Record<string, string> = {
  r: 'R',
  r_var: 'R',
  c: 'C',
  c_elect: 'C',
  l: 'L',
  vdc: 'VDC',
  vsrc: 'VDC',
  idc: 'IDC',
  isrc: 'IDC',
  vac: 'VAC',
  iac: 'IAC',
  vsin: 'VSIN',
  isin: 'ISIN',
  vpulse: 'VPULSE',
  ipulse: 'IPULSE',
  vpwl: 'VPWL',
  d1n4148: 'D1N4148',
  dbreak: 'D1N4148',
  d1n4002: 'D1N4148',
  d1n750: 'DZ5V1',
  d1n751: 'DZ5V1',
  dz5v1: 'DZ5V1',
  q2n2222: 'Q2N2222',
  q2n3904: 'Q2N2222',
  qbreakn: 'Q2N2222',
  q2n2907: 'Q2N2907',
  q2n3906: 'Q2N2907',
  qbreakp: 'Q2N2907',
  mbreakn: 'MbreakN',
  mbreakn3: 'MbreakN',
  mbreakp: 'MbreakP',
  mbreakp3: 'MbreakP',
  ua741: 'uA741',
  opamp: 'uA741',
  lm741: 'uA741',
  e: 'E',
  f: 'F',
  g: 'G',
  h: 'H',
  sw_tclose: 'Sw_tClose',
  sw_topen: 'Sw_tOpen',
  k_linear: 'K_Linear',
  param: 'PARAM',
  parameters: 'PARAM',
  bubble: 'BUBBLE',
  portboth: 'BUBBLE',
  portleft: 'BUBBLE',
  portright: 'BUBBLE',
  global: 'BUBBLE',
  agnd: 'AGND',
  gnd_analog: 'AGND',
  gnd_signal: 'AGND',
  gnd: 'AGND',
  gnd_earth: 'GND_EARTH',
  '0': 'AGND',
};

function mapPspiceOrient(tok?: string): { rot: Rot; mirror: boolean } {
  if (!tok) return { rot: 0, mirror: false };
  const s = tok.trim();
  const mirror = /[fFmM]/.test(s) || s.toLowerCase() === 'h';
  const ch = s.toLowerCase().replace(/[fm]/g, '');
  if (ch === 'u' || ch === '90' || ch === '1') return { rot: 1, mirror };
  if (ch === 'l' || ch === '180' || ch === '2') return { rot: 2, mirror };
  if (ch === 'd' || ch === 'v' || ch === '270' || ch === '3') return { rot: 3, mirror };
  return { rot: 0, mirror };
}

/** Detect whether text looks like a MicroSim / OrCAD PSpice ASCII `.sch` schematic file. */
export function isPspiceSchText(text: string): boolean {
  const head = text.slice(0, 4096);
  return (
    /^\s*\*Schematics\s+Version/im.test(head) ||
    (/^\s*@(?:parts|conn|views|page|libraries)\b/im.test(head) && /^\s*(?:part|seg|junc)\s+/im.test(text)) ||
    (/^\s*\*(?:parts|wires|conn)\b/im.test(head) && /^\s*(?:p|w|j)\s+/im.test(text))
  );
}

/**
 * Parse a MicroSim / OrCAD PSpice 9.1 / 9.2 ASCII `.sch` file into an OpenSpice SchematicDoc.
 */
export function importPspiceSch(text: string, fileName?: string): SchImportResult {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const doc = emptyDoc();
  doc.title = (fileName ?? 'Imported_PSpice').replace(/\.[^.]+$/, '');
  const notes: string[] = [];
  const skippedParts: string[] = [];

  let section = '';
  let currentPart: {
    rawType: string;
    x: number;
    y: number;
    rot: Rot;
    mirror: boolean;
    attrs: Record<string, string>;
  } | null = null;
  let currentWire: Wire | null = null;

  const flushPart = () => {
    if (!currentPart) return;
    const rawType = (currentPart.attrs.PART || currentPart.rawType || '').trim();
    const mappedName = PSPICE_PART_ALIASES[rawType.toLowerCase()] ?? findDef(rawType)?.name;
    if (!mappedName) {
      skippedParts.push(`${rawType || '(unknown)'} (${currentPart.attrs.REFDES || 'unnamed'})`);
      currentPart = null;
      return;
    }
    const def = findDef(mappedName)!;
    const props = { ...defaultProps(def) };
    // Map PSpice attributes onto OpenSpice properties
    for (const [k, v] of Object.entries(currentPart.attrs)) {
      const ku = k.toUpperCase();
      if (ku in props) {
        props[ku] = v;
      } else if (ku === 'VALUE' && def.valueProp) {
        props[def.valueProp] = v;
      } else if (def.isBubble && (ku === 'NAME' || ku === 'NET' || ku === 'LABEL')) {
        props.LABEL = v;
      } else if (def.isCoupling && ku === 'L1_NAME') {
        props.L1 = v;
      } else if (def.isCoupling && ku === 'L2_NAME') {
        props.L2 = v;
      }
    }
    const ref =
      def.isGround || def.isParam || def.isBubble
        ? ''
        : (currentPart.attrs.REFDES || currentPart.attrs.PKGREF || `${def.refPrefix}${doc.parts.length + 1}`).trim();

    const p: Part = {
      id: newId('p'),
      type: def.name,
      ref,
      x: snap(currentPart.x),
      y: snap(currentPart.y),
      rot: currentPart.rot,
      mirror: currentPart.mirror,
      props,
    };
    doc.parts.push(p);
    currentPart = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Section headers: @parts, @conn, @analysis, @markers, *parts, *wires, *conn
    const secMatch = /^[@*]([a-zA-Z_]+)\b/.exec(line);
    if (secMatch && (line.startsWith('@') || /^\*(parts|wires|conn|junctions|markers|analysis)\b/i.test(line))) {
      flushPart();
      currentWire = null;
      section = secMatch[1].toLowerCase();
      continue;
    }
    if (line.startsWith('*')) continue;

    // Attribute line (`a ... KEY=VALUE`) attached to current part or wire
    if (/^a\s+/i.test(line)) {
      const kv = /([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
      if (kv) {
        const key = kv[1].trim();
        const val = kv[2].trim();
        if (currentPart) {
          currentPart.attrs[key.toUpperCase()] = val;
        } else if (currentWire && key.toUpperCase() === 'LABEL' && val) {
          const lbl: Label = {
            id: newId('l'),
            x: snap((currentWire.a.x + currentWire.b.x) / 2),
            y: snap((currentWire.a.y + currentWire.b.y) / 2),
            text: val,
            kind: 'alias',
          };
          doc.labels.push(lbl);
        }
      }
      continue;
    }

    // Part instance:
    //   MicroSim 9.1/9.2: `part <id> <type> <x> <y> [orient]`
    //   Alternate form:   `p <type> <x> <y> [orient]`
    const partMatch = /^part\s+\S+\s+(\S+)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?/i.exec(line);
    const pShortMatch = !partMatch ? /^p\s+(\S+)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?/i.exec(line) : null;
    if (partMatch || pShortMatch) {
      flushPart();
      currentWire = null;
      const m = (partMatch || pShortMatch)!;
      const { rot, mirror } = mapPspiceOrient(m[4]);
      currentPart = {
        rawType: m[1],
        x: parseFloat(m[2]),
        y: parseFloat(m[3]),
        rot,
        mirror,
        attrs: {},
      };
      continue;
    }

    // Wire segment: `seg <x1> <y1> <x2> <y2>` or `w <x1> <y1> <x2> <y2>` or `wire ...`
    const segMatch = /^(?:seg|wire|w)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/i.exec(line);
    if (segMatch) {
      flushPart();
      const ax = snap(parseFloat(segMatch[1]));
      const ay = snap(parseFloat(segMatch[2]));
      const bx = snap(parseFloat(segMatch[3]));
      const by = snap(parseFloat(segMatch[4]));
      if (ax !== bx || ay !== by) {
        currentWire = { id: newId('w'), a: { x: ax, y: ay }, b: { x: bx, y: by } };
        doc.wires.push(currentWire);
      }
      continue;
    }

    // Junction: `junc <x> <y>` or `j <x> <y>`
    const juncMatch = /^(?:junc|junction|j)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/i.exec(line);
    if (juncMatch) {
      flushPart();
      currentWire = null;
      doc.junctions.push({
        id: newId('j'),
        x: snap(parseFloat(juncMatch[1])),
        y: snap(parseFloat(juncMatch[2])),
      });
      continue;
    }

    // Marker: `marker <kind> <x> <y>` or `m <kind> <x> <y>`
    const mkMatch = /^(?:marker|m)\s+(v|i|w)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/i.exec(line);
    if (mkMatch) {
      flushPart();
      const kind = mkMatch[1].toUpperCase() as Marker['kind'];
      if (kind === 'V') {
        doc.markers.push({ id: newId('m'), kind: 'V', x: snap(parseFloat(mkMatch[2])), y: snap(parseFloat(mkMatch[3])) });
      }
      continue;
    }

    // Analysis setup hints under @analysis
    if (section === 'analysis') {
      const tranM = /^\.?tran\s+(\S+)\s+(\S+)(?:\s+(\S+))?(?:\s+(\S+))?/i.exec(line);
      if (tranM) {
        doc.profile.tran = {
          enabled: true,
          printStep: tranM[1],
          finalTime: tranM[2],
          noPrint: tranM[3] ?? '0',
          stepCeiling: tranM[4] ?? '',
          uic: /\buic\b/i.test(line),
        };
      }
      const dcM = /^\.?dc\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/i.exec(line);
      if (dcM) {
        doc.profile.dc = { enabled: true, source: dcM[1], start: dcM[2], end: dcM[3], incr: dcM[4] };
      }
      const acM = /^\.?ac\s+(dec|oct|lin)\s+(\S+)\s+(\S+)\s+(\S+)/i.exec(line);
      if (acM) {
        doc.profile.ac = { enabled: true, sweep: acM[1].toLowerCase() as 'dec' | 'oct' | 'lin', points: acM[2], start: acM[3], end: acM[4] };
      }
    }
  }
  flushPart();

  if (doc.parts.length === 0 && doc.wires.length === 0) {
    throw new Error('No PSpice schematic parts or wires found in .sch file. If this is a binary OrCAD Capture (.dsn) file, export a SPICE netlist (.cir/.net) or ASCII PSpice 9.x .sch file.');
  }

  // Shift schematic neatly inside positive page coordinates if coordinates are negative or tiny
  const xs = [...doc.parts.map(p => p.x), ...doc.wires.flatMap(w => [w.a.x, w.b.x])];
  const ys = [...doc.parts.map(p => p.y), ...doc.wires.flatMap(w => [w.a.y, w.b.y])];
  if (xs.length && ys.length) {
    const minX = Math.min(...xs), minY = Math.min(...ys);
    const dx = minX < 80 ? snap(120 - minX) : 0;
    const dy = minY < 80 ? snap(120 - minY) : 0;
    if (dx || dy) {
      doc.parts = doc.parts.map(p => ({ ...p, x: p.x + dx, y: p.y + dy }));
      doc.wires = doc.wires.map(w => ({ ...w, a: { x: w.a.x + dx, y: w.a.y + dy }, b: { x: w.b.x + dx, y: w.b.y + dy } }));
      doc.junctions = doc.junctions.map(j => ({ ...j, x: j.x + dx, y: j.y + dy }));
      doc.labels = doc.labels.map(l => ({ ...l, x: l.x + dx, y: l.y + dy }));
      doc.markers = doc.markers.map(m => ({ ...m, x: m.x + dx, y: m.y + dy }));
    }
  }

  notes.push(`Imported ${doc.parts.length} part(s) and ${doc.wires.length} wire segment(s) from PSpice .sch`);
  if (skippedParts.length) {
    notes.push(`Skipped unsupported PSpice part(s): ${skippedParts.join(', ')}`);
  }

  return { doc, notes, skippedParts };
}
