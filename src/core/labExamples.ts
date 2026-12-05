// BUET EEE 102 (Electrical Circuits I Laboratory) — Experiments 01, 02, 03 & 04
// Complete set of every lab example, practice problem, and exercise in Schematic Mode.
// Every circuit is verified mathematically and simulated against genuine ngspice-46 WASM.

import { newId } from './model';
import { Builder, SchematicExample } from './examples';

/** Shared helper for Lab 03 Fig. 1 base network (nodes 1, 2, 3, 4, 5 & GND 0). */
function lab03Fig1Base(opts: { v1: string; i1: string; title: string }) {
  const b = new Builder();
  b.doc.title = opts.title;
  const v1 = b.part('VDC', 'V1', 0, 120, 0, { DC: opts.v1 });
  const r1 = b.part('R', 'R1', 0, 60, 3, { VALUE: '5' });
  const r2 = b.part('R', 'R2', 80, 60, 3, { VALUE: '5' });
  const r3 = b.part('R', 'R3', 80, 120, 3, { VALUE: '10' });
  // G1 = 2*Vx pointing UP from GND (0) to node 3: rot=2 => +(160-60=100? no: origin 220,150 => +(160,140), -(160,120), C+(220,140), C-(220,120))
  const g1 = b.part('G', 'G1', 220, 150, 2, { GAIN: '2' }); // +(160,140) GND, -(160,120) node 3, arrow UP! C+(220,140), C-(220,120)
  const r4 = b.part('R', 'R4', 270, 60, 3, { VALUE: '20' });
  const i1 = b.part('IDC', 'I1', 270, 160, 2, { DC: opts.i1 }); // +(270,160) GND, -(270,120) node 4, arrow UP
  const r5 = b.part('R', 'R5', 300, 40, 0, { VALUE: '10' });

  b.wire(b.pin(v1, '+'), b.pin(r1, '2'));
  b.wire(b.pin(r1, '1'), { x: 0, y: 40 });
  b.wire({ x: 0, y: 40 }, b.pin(r5, '1')); // top bus = node 3
  b.wire({ x: 80, y: 40 }, b.pin(r2, '1'));
  b.wire(b.pin(r2, '2'), b.pin(r3, '1')); // node 2 (Vx)
  b.wire({ x: 160, y: 40 }, b.pin(g1, '-')); // node 3 into G1(-) (arrow UP 0->3)
  b.wire({ x: 270, y: 40 }, b.pin(r4, '1'));
  b.wire(b.pin(r4, '2'), b.pin(i1, '-')); // node 4

  // Connect G1 control inputs via clean BUBBLEs so zero wire clutter
  b.part('BUBBLE', '', 80, 110, 0, { LABEL: '2' });
  b.wire(b.pin(g1, 'C+'), { x: 230, y: 140 });
  b.part('BUBBLE', '', 230, 140, 0, { LABEL: '2' });
  b.wire(b.pin(g1, 'C-'), { x: 230, y: 120 });
  b.part('BUBBLE', '', 230, 120, 0, { LABEL: '0' });

  // Ground bus at y = 180
  b.wire(b.pin(v1, '-'), { x: 0, y: 180 });
  b.wire(b.pin(r3, '2'), { x: 80, y: 180 });
  b.wire(b.pin(g1, '+'), { x: 160, y: 180 });
  b.wire(b.pin(i1, '+'), { x: 270, y: 180 });
  b.wire({ x: 0, y: 180 }, { x: 380, y: 180 });
  b.part('GND_EARTH', '', 160, 180, 0);

  b.doc.labels.push(
    { id: newId('l'), x: 0, y: 110, text: '1', kind: 'alias' },
    { id: newId('l'), x: 80, y: 110, text: '2', kind: 'alias' },
    { id: newId('l'), x: 160, y: 40, text: '3', kind: 'alias' },
    { id: newId('l'), x: 270, y: 110, text: '4', kind: 'alias' },
    { id: newId('l'), x: 360, y: 40, text: '5', kind: 'alias' },
  );
  return { b, r5 };
}

/** Shared helper for Lab 03 Ex (2) Fig. 3 base network (terminals a & b). */
function lab03Fig3Base(vsVal: string, title: string) {
  const b = new Builder();
  b.doc.title = title;
  // Left vertical branch: Vs (node 1 -> node 2), R1=1 (node 2 -> node 3)
  const vs = b.part('VDC', 'Vs', 0, 40, 0, { DC: vsVal }); // +(0,40) node 1, -(0,80) node 2
  const r1 = b.part('R', 'R1', 0, 110, 3, { VALUE: '1' }); // 1=(0,110) node 2, 2=(0,150) node 3
  // R2 = 4 ohm (+ Vx -) between node 2 and node 4
  const r2 = b.part('R', 'R2', 40, 100, 0, { VALUE: '4' }); // 1=(40,100) node 2, 2=(80,100) node 4
  // R4 = 5 ohm carries Ix downward from node 1 to node 4 (sensed by F1 via BUBBLE ix_s)
  const r4 = b.part('R', 'R4', 120, 40, 3, { VALUE: '5' }); // 1=(120,40) node 1, 2=(120,80) -> ix_s
  // R3 = 5 ohm from node 4 to GND
  const r3 = b.part('R', 'R3', 120, 120, 3, { VALUE: '5' }); // 1=(120,120) node 4, 2=(120,160) GND
  // F1 = 4*Ix pushing RIGHT from node 3 to GND: rot=3 => +(60,10)->(50,160), wait use rot=1:
  // rot=1 at (40, 220): C+(50,220), C-(70,220), +(50,160) node 3, -(70,160) GND! Arrow points RIGHT (+ -> -)!!
  const f1 = b.part('F', 'F1', 40, 220, 1, { GAIN: '4' }); // +(50,160) node 3, -(70,160) GND, C+(50,220) ix_s, C-(70,220) node 4
  // E1 = 3*Vx (+ on LEFT at node 1, - on RIGHT at terminal a): rot=1 at (170, 80) -> +(180,20) node 1, -(200,20) node a, C+(180,80) node 2, C-(200,80) node 4
  const e1 = b.part('E', 'E1', 170, 80, 1, { GAIN: '3' });
  // R5 = 4.8 ohm from GND to terminal b
  const r5 = b.part('R', 'R5', 180, 160, 0, { VALUE: '4.8' }); // 1=(180,160) GND, 2=(220,160) node b

  // Node 1 (top bus): Vs(+), R4(1), E1(+)
  b.wire(b.pin(vs, '+'), { x: 0, y: 20 });
  b.wire({ x: 0, y: 20 }, b.pin(e1, '+'));
  b.wire({ x: 120, y: 20 }, b.pin(r4, '1'));
  // Node 2: Vs(-), R1(1), R2(1)
  b.wire(b.pin(vs, '-'), b.pin(r1, '1'));
  b.wire({ x: 0, y: 100 }, b.pin(r2, '1'));
  b.part('BUBBLE', '', 20, 100, 0, { LABEL: 'n2' });
  // Node 3: R1(2), F1(+)
  b.wire(b.pin(r1, '2'), { x: 0, y: 160 });
  b.wire({ x: 0, y: 160 }, b.pin(f1, '+'));
  // Ix sensing: R4(2) -> BUBBLE ix_s -> F1:C+ -> F1:C- -> BUBBLE n4 -> node 4
  b.part('BUBBLE', '', 120, 80, 0, { LABEL: 'ix_s' });
  b.part('BUBBLE', '', 50, 220, 0, { LABEL: 'ix_s' });
  b.part('BUBBLE', '', 70, 220, 0, { LABEL: 'n4' });
  // Node 4: R2(2), R3(1), BUBBLE n4
  b.wire(b.pin(r2, '2'), { x: 120, y: 100 });
  b.wire({ x: 120, y: 100 }, b.pin(r3, '1'));
  b.part('BUBBLE', '', 120, 100, 0, { LABEL: 'n4' });
  // E1 control inputs: C+ = n2, C- = n4 (so Vx = V(n2) - V(n4))
  b.part('BUBBLE', '', 180, 80, 0, { LABEL: 'n2' });
  b.part('BUBBLE', '', 200, 80, 0, { LABEL: 'n4' });
  // Ground bus: F1(-), R3(2), R5(1)
  b.wire(b.pin(f1, '-'), b.pin(r5, '1'));
  b.part('GND_EARTH', '', 120, 160, 0);
  // Terminals a & b extended to x=270
  b.wire(b.pin(e1, '-'), { x: 270, y: 20 });
  b.wire(b.pin(r5, '2'), { x: 270, y: 160 });

  b.doc.labels.push(
    { id: newId('l'), x: 260, y: 20, text: 'a', kind: 'alias' },
    { id: newId('l'), x: 260, y: 160, text: 'b', kind: 'alias' },
  );
  return b;
}

export const LAB_SCHEMATIC_EXAMPLES: SchematicExample[] = [
  // ===================== EEE 102 LAB 01 =====================
  {
    name: 'Lab 01 Ex 2: DC Bias Circuit (Vs=20V, Is=2mA)',
    category: 'EEE 102 Lab 01',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 01 Circuit Example 2: V(1)=20.00V, V(2)=13.33V, V(3)=-2.00V; I(Ra)=1.333mA, I(Rb)=3.333mA, I(Rc)=2.000mA.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab01_Ex2_DC_Bias';
      const vs = b.part('VDC', 'Vs', 0, 80, 0, { DC: '20V' });
      const ra = b.part('R', 'Ra', 40, 40, 0, { VALUE: '5k' });
      const rb = b.part('R', 'Rb', 120, 80, 3, { VALUE: '4k' });
      const is = b.part('IDC', 'Is', 200, 40, 3, { DC: '2mA' }); // rot=3: +(200,40) node 3, -(160,40) node 2, arrow LEFT
      const rc = b.part('R', 'Rc', 240, 80, 3, { VALUE: '1k' });
      b.wire(b.pin(vs, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(ra, '1'));
      b.wire(b.pin(ra, '2'), b.pin(is, '-'));
      b.wire({ x: 120, y: 40 }, b.pin(rb, '1'));
      b.wire(b.pin(is, '+'), { x: 240, y: 40 }); b.wire({ x: 240, y: 40 }, b.pin(rc, '1'));
      b.wire(b.pin(vs, '-'), { x: 0, y: 140 });
      b.wire(b.pin(rb, '2'), { x: 120, y: 140 });
      b.wire(b.pin(rc, '2'), { x: 240, y: 140 });
      b.wire({ x: 0, y: 140 }, { x: 240, y: 140 });
      b.part('GND_EARTH', '', 120, 140, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 20, y: 40, text: '1', kind: 'alias' },
        { id: newId('l'), x: 120, y: 40, text: '2', kind: 'alias' },
        { id: newId('l'), x: 220, y: 40, text: '3', kind: 'alias' },
      );
      return b.doc;
    },
  },
  {
    name: 'Lab 01 Practice 1: Supernode DC Circuit (6V, 2V, 1A)',
    category: 'EEE 102 Lab 01',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 01 Practice Problem 1 (p.6): V(1)=13.09V, V(2)=7.09V, V(3)=2.00V; I(R1)=727.3mA, I(R2)=141.8mA, I(R3)=130.9mA.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab01_Practice1';
      const i1 = b.part('IDC', 'I1', 0, 120, 2, { DC: '1A' }); // +(0,120) GND, -(0,80) node 1, arrow UP
      const r3 = b.part('R', 'R3', 60, 80, 3, { VALUE: '100ohm' });
      const v1 = b.part('VDC', 'V1', 100, 40, 1, { DC: '6V' }); // rot=1: +(100,40) LEFT, -(140,40) RIGHT
      const r2 = b.part('R', 'R2', 180, 80, 3, { VALUE: '50ohm' });
      const r1 = b.part('R', 'R1', 220, 40, 0, { VALUE: '7ohm' });
      const v2 = b.part('VDC', 'V2', 300, 80, 0, { DC: '2V' });
      b.wire(b.pin(i1, '-'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(v1, '+'));
      b.wire({ x: 60, y: 40 }, b.pin(r3, '1'));
      b.wire(b.pin(v1, '-'), b.pin(r1, '1'));
      b.wire({ x: 180, y: 40 }, b.pin(r2, '1'));
      b.wire(b.pin(r1, '2'), { x: 300, y: 40 }); b.wire({ x: 300, y: 40 }, b.pin(v2, '+'));
      b.wire(b.pin(i1, '+'), { x: 0, y: 140 });
      b.wire(b.pin(r3, '2'), { x: 60, y: 140 });
      b.wire(b.pin(r2, '2'), { x: 180, y: 140 });
      b.wire(b.pin(v2, '-'), { x: 300, y: 140 });
      b.wire({ x: 0, y: 140 }, { x: 300, y: 140 });
      b.part('GND_EARTH', '', 180, 140, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 60, y: 40, text: '1', kind: 'alias' },
        { id: newId('l'), x: 180, y: 40, text: '2', kind: 'alias' },
        { id: newId('l'), x: 280, y: 40, text: '3', kind: 'alias' },
      );
      return b.doc;
    },
  },
  {
    name: 'Lab 01 Practice 2: Multi-Branch Network (3A, -25A)',
    category: 'EEE 102 Lab 01',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 01 Practice Problem 2 (p.11): V(1)=0V, V(2)=6.26V, V(3)=43.68V; I(1Ω)=6.26A, I(5Ω)=8.74A.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab01_Practice2';
      const v1 = b.part('VDC', 'V1', 0, 120, 0, { DC: '0V' });
      const i1 = b.part('IDC', 'I1', 80, 20, 1, { DC: '3A' }); // rot=1: +(80,20) LEFT, -(120,20) RIGHT, arrow RIGHT
      const r1 = b.part('R', 'R1', 80, 70, 0, { VALUE: '3ohm' });
      const r2 = b.part('R', 'R2', 80, 120, 0, { VALUE: '4ohm' });
      const r3 = b.part('R', 'R3', 160, 140, 3, { VALUE: '1ohm' });
      const r4 = b.part('R', 'R4', 200, 70, 0, { VALUE: '7ohm' });
      const i2 = b.part('IDC', 'I2', 280, 140, 0, { DC: '-25A' }); // arrow DOWN (-25A = 25A UP)
      const r5 = b.part('R', 'R5', 340, 110, 3, { VALUE: '5ohm' });
      // Node 1
      b.wire(b.pin(v1, '+'), { x: 0, y: 70 }); b.wire({ x: 0, y: 70 }, b.pin(r1, '1'));
      b.wire({ x: 40, y: 70 }, { x: 40, y: 20 }); b.wire({ x: 40, y: 20 }, b.pin(i1, '+'));
      b.wire({ x: 40, y: 70 }, { x: 40, y: 120 }); b.wire({ x: 40, y: 120 }, b.pin(r2, '1'));
      // Node 2 (vertical wire x=160 crosses R2 horizontal wire at y=120 with NO junction!)
      b.wire(b.pin(i1, '-'), { x: 140, y: 20 }); b.wire({ x: 140, y: 20 }, { x: 140, y: 70 });
      b.wire(b.pin(r1, '2'), b.pin(r4, '1'));
      b.wire({ x: 160, y: 70 }, b.pin(r3, '1'));
      // Node 3
      b.wire(b.pin(r4, '2'), { x: 340, y: 70 }); b.wire({ x: 340, y: 70 }, b.pin(r5, '1'));
      b.wire({ x: 280, y: 70 }, b.pin(i2, '+'));
      b.wire(b.pin(r2, '2'), { x: 280, y: 120 }); // ends on node 3 vertical wire
      // Ground bus
      b.wire(b.pin(v1, '-'), { x: 0, y: 200 });
      b.wire(b.pin(r3, '2'), { x: 160, y: 200 });
      b.wire(b.pin(i2, '-'), { x: 280, y: 200 });
      b.wire(b.pin(r5, '2'), { x: 340, y: 200 });
      b.wire({ x: 0, y: 200 }, { x: 340, y: 200 });
      b.part('GND_EARTH', '', 160, 200, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 20, y: 70, text: '1', kind: 'alias' },
        { id: newId('l'), x: 160, y: 70, text: '2', kind: 'alias' },
        { id: newId('l'), x: 280, y: 70, text: '3', kind: 'alias' },
      );
      return b.doc;
    },
  },

  // ===================== EEE 102 LAB 02 =====================
  {
    name: 'Lab 02 Fig. 1(b) / Fig. 8: VCVS (E1 = 0.5 Vab)',
    category: 'EEE 102 Lab 02',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 02 VCVS example (Fig. 1b / Fig. 8): V(2)=6.03V, V(5)=1.21V, V(3)=5.43V, V(4)=1.55V.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab02_Fig1b_VCVS';
      const v1 = b.part('VDC', 'V1', 0, 120, 0, { DC: '10V' });
      const r1 = b.part('R', 'R1', 40, 40, 0, { VALUE: '8' });
      const r3 = b.part('R', 'R3', 120, 70, 3, { VALUE: '16' });
      const r4 = b.part('R', 'R4', 120, 140, 3, { VALUE: '4' });
      const e1 = b.part('E', 'E1', 160, 100, 1, { GAIN: '0.5' }); // +(170,40), -(190,40), C+(170,100), C-(190,100)
      const r2 = b.part('R', 'R2', 220, 40, 0, { VALUE: '20' });
      const r5 = b.part('R', 'R5', 300, 100, 3, { VALUE: '8' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(r1, '1'));
      b.wire(b.pin(r1, '2'), b.pin(e1, '+'));
      b.wire({ x: 120, y: 40 }, b.pin(r3, '1'));
      b.wire(b.pin(r3, '2'), b.pin(r4, '1'));
      b.wire({ x: 120, y: 120 }, { x: 170, y: 120 }); b.wire({ x: 170, y: 120 }, b.pin(e1, 'C+'));
      b.wire(b.pin(e1, '-'), b.pin(r2, '1'));
      b.wire(b.pin(r2, '2'), { x: 300, y: 40 }); b.wire({ x: 300, y: 40 }, b.pin(r5, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 200 });
      b.wire(b.pin(r4, '2'), { x: 120, y: 200 });
      b.wire(b.pin(e1, 'C-'), { x: 190, y: 200 });
      b.wire(b.pin(r5, '2'), { x: 300, y: 200 });
      b.wire({ x: 0, y: 200 }, { x: 300, y: 200 });
      b.part('GND_EARTH', '', 120, 200, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 20, y: 40, text: '1', kind: 'alias' },
        { id: newId('l'), x: 120, y: 40, text: '2', kind: 'alias' },
        { id: newId('l'), x: 205, y: 40, text: '3', kind: 'alias' },
        { id: newId('l'), x: 280, y: 40, text: '4', kind: 'alias' },
        { id: newId('l'), x: 120, y: 120, text: '5', kind: 'alias' },
      );
      return b.doc;
    },
  },
  {
    name: 'Lab 02 Fig. 11: VCVS with BUBBLE Connectors (a, b)',
    category: 'EEE 102 Lab 02',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 02 Fig. 11: Same VCVS circuit wired cleanly with BUBBLE connectors a (GND) and b (node 5).',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab02_Fig11_VCVS_Bubble';
      const v1 = b.part('VDC', 'V1', 0, 120, 0, { DC: '10V' });
      const r1 = b.part('R', 'R1', 40, 40, 0, { VALUE: '8' });
      const r3 = b.part('R', 'R3', 120, 70, 3, { VALUE: '16' });
      const r4 = b.part('R', 'R4', 120, 140, 3, { VALUE: '4' });
      const e1 = b.part('E', 'E1', 160, 100, 1, { GAIN: '0.5' });
      const r2 = b.part('R', 'R2', 220, 40, 0, { VALUE: '20' });
      const r5 = b.part('R', 'R5', 300, 100, 3, { VALUE: '8' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(r1, '1'));
      b.wire(b.pin(r1, '2'), b.pin(e1, '+'));
      b.wire({ x: 120, y: 40 }, b.pin(r3, '1'));
      b.wire(b.pin(r3, '2'), b.pin(r4, '1'));
      b.wire(b.pin(e1, '-'), b.pin(r2, '1'));
      b.wire(b.pin(r2, '2'), { x: 300, y: 40 }); b.wire({ x: 300, y: 40 }, b.pin(r5, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 200 });
      b.wire(b.pin(r4, '2'), { x: 120, y: 200 });
      b.wire(b.pin(r5, '2'), { x: 300, y: 200 });
      b.wire({ x: 0, y: 200 }, { x: 300, y: 200 });
      b.part('GND_EARTH', '', 120, 200, 0);
      // BUBBLE b (node 5) and a (GND) matching Fig. 11
      b.part('BUBBLE', '', 120, 120, 0, { LABEL: 'b' });
      b.wire(b.pin(e1, 'C+'), { x: 170, y: 120 }); b.part('BUBBLE', '', 170, 120, 3, { LABEL: 'b' });
      b.wire(b.pin(e1, 'C-'), { x: 190, y: 120 }); b.part('BUBBLE', '', 190, 120, 3, { LABEL: 'a' });
      b.part('BUBBLE', '', 190, 200, 1, { LABEL: 'a' });
      b.doc.labels.push(
        { id: newId('l'), x: 20, y: 40, text: '1', kind: 'alias' },
        { id: newId('l'), x: 120, y: 40, text: '2', kind: 'alias' },
        { id: newId('l'), x: 205, y: 40, text: '3', kind: 'alias' },
        { id: newId('l'), x: 280, y: 40, text: '4', kind: 'alias' },
      );
      return b.doc;
    },
  },
  {
    name: 'Lab 02 Fig. 3(b) / Fig. 10: VCCS (G1 = 0.5 Vab)',
    category: 'EEE 102 Lab 02',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 02 VCCS example (Fig. 3b / Fig. 10): V(2)=16.67V, V(5)=3.33V, V(3)=-46.67V, V(4)=-13.33V, I(G1)=1.67A.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab02_Fig3b_VCCS';
      const v1 = b.part('VDC', 'V1', 0, 120, 0, { DC: '10V' });
      const r1 = b.part('R', 'R1', 40, 40, 0, { VALUE: '8' });
      const r3 = b.part('R', 'R3', 120, 70, 3, { VALUE: '16' });
      const r4 = b.part('R', 'R4', 120, 140, 3, { VALUE: '4' });
      // rot=3, mirror=true => +(190,40) node 3, -(170,40) node 2 (arrow LEFT 3->2), C+(190,100) node 5, C-(170,100) GND
      const g1 = b.part('G', 'G1', 200, 100, 3, { GAIN: '0.5' }, true);
      const r2 = b.part('R', 'R2', 220, 40, 0, { VALUE: '20' });
      const r5 = b.part('R', 'R5', 300, 100, 3, { VALUE: '8' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(r1, '1'));
      b.wire(b.pin(r1, '2'), b.pin(g1, '-'));
      b.wire({ x: 120, y: 40 }, b.pin(r3, '1'));
      b.wire(b.pin(r3, '2'), b.pin(r4, '1'));
      b.wire({ x: 120, y: 120 }, { x: 190, y: 120 }); b.wire({ x: 190, y: 120 }, b.pin(g1, 'C+'));
      b.wire(b.pin(g1, '+'), b.pin(r2, '1'));
      b.wire(b.pin(r2, '2'), { x: 300, y: 40 }); b.wire({ x: 300, y: 40 }, b.pin(r5, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 200 });
      b.wire(b.pin(r4, '2'), { x: 120, y: 200 });
      b.wire(b.pin(g1, 'C-'), { x: 170, y: 200 });
      b.wire(b.pin(r5, '2'), { x: 300, y: 200 });
      b.wire({ x: 0, y: 200 }, { x: 300, y: 200 });
      b.part('GND_EARTH', '', 120, 200, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 20, y: 40, text: '1', kind: 'alias' },
        { id: newId('l'), x: 120, y: 40, text: '2', kind: 'alias' },
        { id: newId('l'), x: 205, y: 40, text: '3', kind: 'alias' },
        { id: newId('l'), x: 280, y: 40, text: '4', kind: 'alias' },
        { id: newId('l'), x: 120, y: 120, text: '5', kind: 'alias' },
      );
      return b.doc;
    },
  },
  {
    name: 'Lab 02 Fig. 4(b) / Fig. 12: CCCS (F1 = 0.5 I1 via BUBBLEs)',
    category: 'EEE 102 Lab 02',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 02 Fig. 4b / Fig. 12: CCCS controlled by R1 current I1=263.2mA via BUBBLEs b→a; V(2)=7.89V, V(3)=-3.68V, V(4)=-1.05V.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab02_Fig4b_CCCS';
      const v1 = b.part('VDC', 'V1', 0, 120, 0, { DC: '10V' });
      const r1 = b.part('R', 'R1', 40, 40, 0, { VALUE: '8' });
      const r3 = b.part('R', 'R3', 120, 70, 3, { VALUE: '16' });
      const r4 = b.part('R', 'R4', 120, 140, 3, { VALUE: '4' });
      // rot=3, mirror=true => +(190,40) node 3, -(170,40) node 2 (arrow LEFT 3->2), C+(190,100) bubble b, C-(170,100) bubble a
      const f1 = b.part('F', 'F1', 200, 100, 3, { GAIN: '0.5' }, true);
      const r2 = b.part('R', 'R2', 220, 40, 0, { VALUE: '20' });
      const r5 = b.part('R', 'R5', 300, 100, 3, { VALUE: '8' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(r1, '1'));
      // Break between R1(2) and node 2 so I1 flows through b -> F1(C+ -> C-) -> a -> node 2
      b.part('BUBBLE', '', 80, 40, 0, { LABEL: 'b' });
      b.part('BUBBLE', '', 120, 40, 2, { LABEL: 'a' });
      b.wire({ x: 120, y: 40 }, b.pin(f1, '-'));
      b.wire({ x: 120, y: 40 }, b.pin(r3, '1'));
      b.wire(b.pin(r3, '2'), b.pin(r4, '1'));
      b.wire(b.pin(f1, 'C+'), { x: 190, y: 120 }); b.part('BUBBLE', '', 190, 120, 3, { LABEL: 'b' });
      b.wire(b.pin(f1, 'C-'), { x: 170, y: 120 }); b.part('BUBBLE', '', 170, 120, 3, { LABEL: 'a' });
      b.wire(b.pin(f1, '+'), b.pin(r2, '1'));
      b.wire(b.pin(r2, '2'), { x: 300, y: 40 }); b.wire({ x: 300, y: 40 }, b.pin(r5, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 200 });
      b.wire(b.pin(r4, '2'), { x: 120, y: 200 });
      b.wire(b.pin(r5, '2'), { x: 300, y: 200 });
      b.wire({ x: 0, y: 200 }, { x: 300, y: 200 });
      b.part('GND_EARTH', '', 120, 200, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 20, y: 40, text: '1', kind: 'alias' },
        { id: newId('l'), x: 140, y: 40, text: '2', kind: 'alias' },
        { id: newId('l'), x: 205, y: 40, text: '3', kind: 'alias' },
        { id: newId('l'), x: 280, y: 40, text: '4', kind: 'alias' },
        { id: newId('l'), x: 120, y: 120, text: '5', kind: 'alias' },
      );
      return b.doc;
    },
  },
  {
    name: 'Lab 02 Ex 2 & 4(a) (Fig. 5): CCCS Controlled by 16Ω Current',
    category: 'EEE 102 Lab 02',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 02 Exercise 2 & 4(a): V(2)=8.33V, V(3)=-5.83V, V(2,3)=14.17V, I1=416.7mA, I(F1)=208.3mA; ΣP=5.035W.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab02_Ex2_CCCS';
      const v1 = b.part('VDC', 'V1', 0, 120, 0, { DC: '10V' });
      const r1 = b.part('R', 'R1', 40, 40, 0, { VALUE: '8' });
      const r3 = b.part('R', 'R3', 120, 60, 3, { VALUE: '16' }); // 1=(120,60), 2=(120,100)
      const r4 = b.part('R', 'R4', 120, 140, 3, { VALUE: '4' }); // 1=(120,140), 2=(120,180)
      const f1 = b.part('F', 'F1', 200, 100, 3, { GAIN: '0.5' }, true); // +(190,40) node 3, -(170,40) node 2, C+(190,100), C-(170,100)
      const r2 = b.part('R', 'R2', 220, 40, 0, { VALUE: '20' });
      const r5 = b.part('R', 'R5', 300, 100, 3, { VALUE: '8' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(r1, '1'));
      b.wire(b.pin(r1, '2'), b.pin(f1, '-'));
      b.wire({ x: 120, y: 40 }, b.pin(r3, '1'));
      // Insert F1 sense loop cleanly in series between R3(2) and R4(1) via BUBBLEs s1/s2
      b.part('BUBBLE', '', 120, 100, 0, { LABEL: 's1' });
      b.part('BUBBLE', '', 120, 140, 0, { LABEL: 's2' });
      b.wire(b.pin(f1, 'C+'), { x: 190, y: 120 }); b.part('BUBBLE', '', 190, 120, 3, { LABEL: 's1' });
      b.wire(b.pin(f1, 'C-'), { x: 170, y: 120 }); b.part('BUBBLE', '', 170, 120, 3, { LABEL: 's2' });
      b.wire(b.pin(f1, '+'), b.pin(r2, '1'));
      b.wire(b.pin(r2, '2'), { x: 300, y: 40 }); b.wire({ x: 300, y: 40 }, b.pin(r5, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 200 });
      b.wire(b.pin(r4, '2'), { x: 120, y: 200 });
      b.wire(b.pin(r5, '2'), { x: 300, y: 200 });
      b.wire({ x: 0, y: 200 }, { x: 300, y: 200 });
      b.part('GND_EARTH', '', 120, 200, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 20, y: 40, text: '1', kind: 'alias' },
        { id: newId('l'), x: 120, y: 40, text: '2', kind: 'alias' },
        { id: newId('l'), x: 205, y: 40, text: '3', kind: 'alias' },
        { id: newId('l'), x: 280, y: 40, text: '4', kind: 'alias' },
      );
      return b.doc;
    },
  },
  {
    name: 'Lab 02 Ex 3 & 4(b) (Fig. 6b): VCCS (10v1) + CCVS (10I1)',
    category: 'EEE 102 Lab 02',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 02 Exercise 3 & 4(b): V(2)=2.86V, V(3)=1.90V, v1=0.952V, I1=190.5mA, I(G1)=9.52A, I(H1)=0A; ΣP=1851.25W.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab02_Ex3_CCVS';
      const v1 = b.part('VDC', 'V1', 0, 140, 0, { DC: '100V' });
      const r1 = b.part('R', 'R1', 0, 60, 3, { VALUE: '10' });
      const r2 = b.part('R', 'R2', 140, 40, 0, { VALUE: '5' }); // v1 = V(2) - V(3)
      const r3 = b.part('R', 'R3', 100, 60, 3, { VALUE: '10' });
      const g1 = b.part('G', 'G1', 40, 130, 0, { GAIN: '10' }); // +(100,140) node 4, -(100,160) GND, C+(40,140) n2, C-(40,160) n3
      const r5 = b.part('R', 'R5', 260, 60, 3, { VALUE: '5' });
      const h1 = b.part('H', 'H1', 200, 130, 0, { GAIN: '10' }); // +(260,140) node 5, -(260,160) GND, C+(200,140) i1a, C-(200,160) i1b
      const r4 = b.part('R', 'R4', 320, 110, 3, { VALUE: '10' }); // carries I1 downward
      // Left & top bus
      b.wire(b.pin(v1, '+'), b.pin(r1, '2'));
      b.wire(b.pin(r1, '1'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(r2, '1')); // node 2
      b.wire({ x: 100, y: 40 }, b.pin(r3, '1'));
      b.wire(b.pin(r3, '2'), b.pin(g1, '+')); // node 4
      // Node 3 bus
      b.wire(b.pin(r2, '2'), { x: 320, y: 40 });
      b.wire({ x: 260, y: 40 }, b.pin(r5, '1'));
      b.wire(b.pin(r5, '2'), b.pin(h1, '+')); // node 5
      // Sense I1 in far-right branch via BUBBLE i1a -> H1(C+->C-) -> i1b -> R4(1)
      b.wire({ x: 320, y: 40 }, { x: 320, y: 70 });
      b.part('BUBBLE', '', 320, 70, 3, { LABEL: 'i1a' });
      b.part('BUBBLE', '', 320, 110, 1, { LABEL: 'i1b' });
      b.part('BUBBLE', '', 200, 140, 2, { LABEL: 'i1a' });
      b.part('BUBBLE', '', 200, 160, 2, { LABEL: 'i1b' });
      // G1 voltage control v1 = V(2) - V(3) via BUBBLEs 2 & 3
      b.part('BUBBLE', '', 40, 140, 2, { LABEL: '2' });
      b.part('BUBBLE', '', 40, 160, 2, { LABEL: '3' });
      // Ground bus
      b.wire(b.pin(v1, '-'), { x: 0, y: 200 });
      b.wire(b.pin(g1, '-'), { x: 100, y: 200 });
      b.wire(b.pin(h1, '-'), { x: 260, y: 200 });
      b.wire(b.pin(r4, '2'), { x: 320, y: 200 });
      b.wire({ x: 0, y: 200 }, { x: 320, y: 200 });
      b.part('GND_EARTH', '', 160, 200, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 0, y: 120, text: '1', kind: 'alias' },
        { id: newId('l'), x: 100, y: 40, text: '2', kind: 'alias' },
        { id: newId('l'), x: 220, y: 40, text: '3', kind: 'alias' },
        { id: newId('l'), x: 100, y: 120, text: '4', kind: 'alias' },
        { id: newId('l'), x: 260, y: 120, text: '5', kind: 'alias' },
      );
      return b.doc;
    },
  },

  // ===================== EEE 102 LAB 03 =====================
  {
    name: 'Lab 03 Fig. 1 Part A: Equivalent Resistance Rth (9.0625 Ω)',
    category: 'EEE 102 Lab 03',
    analyses: ['.OP'],
    description: 'BUET EEE 102 Lab 03 Part A: Independent sources inactivated (V1=0, I1=0), IL=1A applied at node 5 ⇒ V(5)=Rth=9.0625 Ω.',
    make: () => {
      const { b, r5 } = lab03Fig1Base({ v1: '0V', i1: '0A', title: 'Lab03_Fig1_PartA_Rth' });
      const il = b.part('IDC', 'IL', 380, 140, 2, { DC: '1A' }); // +(380,140) GND, -(380,100) node 5, arrow UP
      b.wire(b.pin(r5, '2'), { x: 380, y: 40 });
      b.wire({ x: 380, y: 40 }, b.pin(il, '-'));
      b.wire(b.pin(il, '+'), { x: 380, y: 180 });
      return b.doc;
    },
  },
  {
    name: 'Lab 03 Fig. 1 Part B: Current Source Sweep (I1: 0→5A)',
    category: 'EEE 102 Lab 03',
    analyses: ['.OP', '.DC'],
    description: 'BUET EEE 102 Lab 03 Part B (Steps 6–10): RL=10Ω, sweep I1 from 0A to 5A; at I1=1A: V(3)=-2.951V, V(5)=-1.475V, I(R5)=-147.5mA.',
    make: () => {
      const { b, r5 } = lab03Fig1Base({ v1: '10V', i1: '1A', title: 'Lab03_Fig1_PartB_SrcSweep' });
      const rl = b.part('R', 'RL', 380, 90, 3, { VALUE: '10' });
      b.wire(b.pin(r5, '2'), { x: 380, y: 40 });
      b.wire({ x: 380, y: 40 }, b.pin(rl, '1'));
      b.wire(b.pin(rl, '2'), { x: 380, y: 180 });
      b.doc.profile.dc = { enabled: true, varType: 'source', source: 'I1', start: '0', end: '5', incr: '1' };
      b.doc.markers.push(
        { id: newId('m'), kind: 'V', x: 160, y: 40 },
        { id: newId('m'), kind: 'V', x: 360, y: 40 },
        { id: newId('m'), kind: 'I', x: b.pin(r5, '1').x, y: b.pin(r5, '1').y, partId: r5.id, pin: '1' },
      );
      return b.doc;
    },
  },
  {
    name: 'Lab 03 Fig. 1 Part C: Resistance Sweep RL={RVAR} (Max Power)',
    category: 'EEE 102 Lab 03',
    analyses: ['.OP', '.DC'],
    description: 'BUET EEE 102 Lab 03 Part C (Steps 7–14): Global Parameter DC sweep RVAR=1..20Ω; load power W(RL) peaks at Rth=9.0625 Ω (0.218W).',
    make: () => {
      const { b, r5 } = lab03Fig1Base({ v1: '10V', i1: '1A', title: 'Lab03_Fig1_PartC_ResSweep' });
      const rl = b.part('R', 'RL', 380, 90, 3, { VALUE: '{RVAR}' });
      b.part('PARAM', '', 0, -20, 0, { NAME1: 'RVAR', VALUE1: '10' });
      b.wire(b.pin(r5, '2'), { x: 380, y: 40 });
      b.wire({ x: 380, y: 40 }, b.pin(rl, '1'));
      b.wire(b.pin(rl, '2'), { x: 380, y: 180 });
      b.doc.profile.dc = { enabled: true, varType: 'param', source: 'RVAR', start: '1', end: '20', incr: '1' };
      b.doc.markers.push({ id: newId('m'), kind: 'W', x: 380, y: 110, partId: rl.id });
      return b.doc;
    },
  },
  {
    name: "Lab 03 Ex (1) (Fig. 2): Ohm's Law DC Sweep (V1: 0→20V)",
    category: 'EEE 102 Lab 03',
    analyses: ['.OP', '.DC'],
    description: "BUET EEE 102 Lab 03 Exercise (1): Sweep V1 from 0V to 20V in 2V steps across R=1kΩ; linear I vs V1 verifies Ohm's Law.",
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab03_Ex1_OhmsLaw';
      const v1 = b.part('VDC', 'V1', 0, 80, 0, { DC: '10V' });
      const r1 = b.part('R', 'R1', 100, 80, 3, { VALUE: '1k' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, { x: 100, y: 40 }); b.wire({ x: 100, y: 40 }, b.pin(r1, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 140 }); b.wire(b.pin(r1, '2'), { x: 100, y: 140 }); b.wire({ x: 0, y: 140 }, { x: 100, y: 140 });
      b.part('GND_EARTH', '', 50, 140, 0);
      b.doc.profile.dc = { enabled: true, varType: 'source', source: 'V1', start: '0', end: '20', incr: '2' };
      b.doc.markers.push({ id: newId('m'), kind: 'I', x: b.pin(r1, '1').x, y: b.pin(r1, '1').y, partId: r1.id, pin: '1' });
      return b.doc;
    },
  },
  {
    name: 'Lab 03 Ex (2) (Fig. 3): Max Power Transfer (Rth=5Ω, Pmax=1.62kW)',
    category: 'EEE 102 Lab 03',
    analyses: ['.OP', '.DC'],
    description: 'BUET EEE 102 Lab 03 Exercise (2c): Vs=100V, Vth=180V, Rth=5Ω; Global Parameter sweep RL={RVAR} peaks at 5Ω with Pmax=1620W.',
    make: () => {
      const b = lab03Fig3Base('100V', 'Lab03_Ex2_MaxPower');
      const rl = b.part('R', 'RL', 270, 70, 3, { VALUE: '{RVAR}' });
      b.part('PARAM', '', 0, -20, 0, { NAME1: 'RVAR', VALUE1: '5' });
      b.wire({ x: 270, y: 20 }, b.pin(rl, '1'));
      b.wire(b.pin(rl, '2'), { x: 270, y: 160 });
      b.doc.profile.dc = { enabled: true, varType: 'param', source: 'RVAR', start: '1', end: '15', incr: '0.5' };
      b.doc.markers.push({ id: newId('m'), kind: 'W', x: 270, y: 90, partId: rl.id });
      return b.doc;
    },
  },

  // ===================== EEE 102 LAB 04 =====================
  {
    name: 'Lab 04 Part 1 (Fig. 4.1): Switched RL Transient (τ=1ms)',
    category: 'EEE 102 Lab 04',
    analyses: ['.TRAN'],
    description: 'BUET EEE 102 Lab 04 Fig. 4.1: V1=10V, R1=1kΩ, Sw_tClose(0), L1=1H (IC=0) ⇒ τ=1ms, Ifinal=10mA, t90=2.303ms.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab04_Part1_RL_Tran';
      const v1 = b.part('VDC', 'V1', 0, 80, 0, { DC: '10vdc' });
      const r1 = b.part('R', 'R1', 40, 40, 0, { VALUE: '1k' });
      const u1 = b.part('Sw_tClose', 'U1', 100, 40, 0, { TCLOSE: '0', TTRAN: '1p', RCLOSED: '0.01', ROPEN: '1Meg' });
      const l1 = b.part('L', 'L1', 180, 80, 3, { VALUE: '1H', IC: '0' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(r1, '1'));
      b.wire(b.pin(r1, '2'), b.pin(u1, '1'));
      b.wire(b.pin(u1, '2'), { x: 180, y: 40 }); b.wire({ x: 180, y: 40 }, b.pin(l1, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 140 }); b.wire(b.pin(l1, '2'), { x: 180, y: 140 });
      b.wire({ x: 0, y: 140 }, { x: 180, y: 140 });
      b.part('GND_EARTH', '', 90, 140, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 20, y: 40, text: '1', kind: 'alias' },
        { id: newId('l'), x: 90, y: 40, text: '2', kind: 'alias' },
        { id: newId('l'), x: 160, y: 40, text: '3', kind: 'alias' },
      );
      b.doc.profile.tran = { enabled: true, printStep: '10u', finalTime: '5ms', noPrint: '0', stepCeiling: '10u', uic: true };
      b.doc.markers.push(
        { id: newId('m'), kind: 'I', x: b.pin(l1, '1').x, y: b.pin(l1, '1').y, partId: l1.id, pin: '1' },
        { id: newId('m'), kind: 'V', x: 180, y: 40 },
        { id: newId('m'), kind: 'W', x: 180, y: 100, partId: l1.id },
      );
      return b.doc;
    },
  },
  {
    name: 'Lab 04 Part 2 (Fig. 4.2): Switched RC Transient (τ=1ms)',
    category: 'EEE 102 Lab 04',
    analyses: ['.TRAN'],
    description: 'BUET EEE 102 Lab 04 Fig. 4.2: I1=10mA, R1=1kΩ, Sw_tClose(0), C1=1µF (IC=0V) ⇒ τ=1ms, Vfinal=10V, t90=2.303ms.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab04_Part2_RC_Tran';
      const c1 = b.part('C', 'C1', 0, 80, 3, { VALUE: '1uF', IC: '0V' });
      const u1 = b.part('Sw_tClose', 'U1', 50, 40, 0, { TCLOSE: '0', TTRAN: '1p', RCLOSED: '0.01', ROPEN: '1Meg' });
      const r1 = b.part('R', 'R1', 130, 80, 3, { VALUE: '1k' });
      const i1 = b.part('IDC', 'I1', 190, 120, 2, { DC: '10mAdc' }); // arrow UP
      b.wire(b.pin(c1, '1'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(u1, '1'));
      b.wire(b.pin(u1, '2'), { x: 190, y: 40 });
      b.wire({ x: 130, y: 40 }, b.pin(r1, '1'));
      b.wire({ x: 190, y: 40 }, b.pin(i1, '-'));
      b.wire(b.pin(c1, '2'), { x: 0, y: 140 });
      b.wire(b.pin(r1, '2'), { x: 130, y: 140 });
      b.wire(b.pin(i1, '+'), { x: 190, y: 140 });
      b.wire({ x: 0, y: 140 }, { x: 190, y: 140 });
      b.part('GND_EARTH', '', 90, 140, 0);
      b.doc.labels.push({ id: newId('l'), x: 20, y: 40, text: 'VC', kind: 'alias' });
      b.doc.profile.tran = { enabled: true, printStep: '10u', finalTime: '5ms', noPrint: '0', stepCeiling: '10u', uic: true };
      b.doc.markers.push(
        { id: newId('m'), kind: 'V', x: 20, y: 40 },
        { id: newId('m'), kind: 'I', x: b.pin(c1, '1').x, y: b.pin(c1, '1').y, partId: c1.id, pin: '1' },
      );
      return b.doc;
    },
  },
  {
    name: 'Lab 04 Part 3 (Fig. 4.3): Parallel RLC Damping (400 / 500 / 625 Ω)',
    category: 'EEE 102 Lab 04',
    analyses: ['.TRAN', 'PARAM'],
    description: 'BUET EEE 102 Lab 04 Fig. 4.3: I=24mA, C=25nF, L=25mH, R∈{400 overdamped, 500 critically damped, 625 underdamped} on one 0–220µs graph.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab04_Part3_Parallel_RLC';
      const i1 = b.part('IDC', 'I1', 0, 120, 2, { DC: '24mA' }); // arrow UP
      const u1 = b.part('Sw_tClose', 'U1', 30, 40, 0, { TCLOSE: '0', TTRAN: '1p', RCLOSED: '0.01', ROPEN: '1Meg' });
      const c1 = b.part('C', 'C1', 110, 80, 3, { VALUE: '25nF', IC: '0' });
      const l1 = b.part('L', 'L1', 170, 80, 3, { VALUE: '25mH', IC: '0' });
      const r1 = b.part('R', 'R1', 230, 80, 3, { VALUE: '{Rval}' });
      b.part('PARAM', '', 0, -20, 0, { NAME1: 'Rval', VALUE1: '500' });
      b.wire(b.pin(i1, '-'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, b.pin(u1, '1'));
      b.wire(b.pin(u1, '2'), { x: 230, y: 40 });
      b.wire({ x: 110, y: 40 }, b.pin(c1, '1'));
      b.wire({ x: 170, y: 40 }, b.pin(l1, '1'));
      b.wire({ x: 230, y: 40 }, b.pin(r1, '1'));
      b.wire(b.pin(i1, '+'), { x: 0, y: 140 });
      b.wire(b.pin(c1, '2'), { x: 110, y: 140 });
      b.wire(b.pin(l1, '2'), { x: 170, y: 140 });
      b.wire(b.pin(r1, '2'), { x: 230, y: 140 });
      b.wire({ x: 0, y: 140 }, { x: 230, y: 140 });
      b.part('GND_EARTH', '', 110, 140, 0);
      b.doc.profile.tran = { enabled: true, printStep: '0.5u', finalTime: '220u', noPrint: '0', stepCeiling: '0.5u', uic: true };
      b.doc.profile.param = { enabled: true, varType: 'global', name: 'Rval', sweep: 'list', start: '400', end: '625', incr: '100', values: '400 500 625' };
      b.doc.markers.push({ id: newId('m'), kind: 'I', x: b.pin(l1, '1').x, y: b.pin(l1, '1').y, partId: l1.id, pin: '1' });
      return b.doc;
    },
  },
  {
    name: 'Lab 04 Report Q3 (Fig. 4.4): Steady-State AC RL & RC Branches',
    category: 'EEE 102 Lab 04',
    analyses: ['.TRAN'],
    description: 'BUET EEE 102 Lab 04 Fig. 4.4: 100V AC (15.915kHz) driving R1=31.25Ω+L1=10µH and R2=30Ω+C1=10µF; V(L1) leads I(L1) by 90°, V(C1) lags I(C1) by 90°.',
    make: () => {
      const b = new Builder(); b.doc.title = 'Lab04_Fig44_AC_RL_RC';
      const v1 = b.part('VSIN', 'V1', 0, 100, 0, { VOFF: '0', VAMPL: '100', FREQ: '15.915k' });
      const r1 = b.part('R', 'R1', 120, 60, 3, { VALUE: '31.25' });
      const l1 = b.part('L', 'L1', 120, 130, 3, { VALUE: '10uH' });
      const r2 = b.part('R', 'R2', 220, 60, 3, { VALUE: '30' });
      const c1 = b.part('C', 'C1', 220, 130, 3, { VALUE: '10uf' });
      b.wire(b.pin(v1, '+'), { x: 0, y: 40 }); b.wire({ x: 0, y: 40 }, { x: 220, y: 40 });
      b.wire({ x: 120, y: 40 }, b.pin(r1, '1'));
      b.wire(b.pin(r1, '2'), b.pin(l1, '1'));
      b.wire({ x: 220, y: 40 }, b.pin(r2, '1'));
      b.wire(b.pin(r2, '2'), b.pin(c1, '1'));
      b.wire(b.pin(v1, '-'), { x: 0, y: 190 });
      b.wire(b.pin(l1, '2'), { x: 120, y: 190 });
      b.wire(b.pin(c1, '2'), { x: 220, y: 190 });
      b.wire({ x: 0, y: 190 }, { x: 220, y: 190 });
      b.part('GND_EARTH', '', 120, 190, 0);
      b.doc.labels.push(
        { id: newId('l'), x: 120, y: 40, text: '1', kind: 'alias' },
        { id: newId('l'), x: 120, y: 115, text: '2', kind: 'alias' },
        { id: newId('l'), x: 220, y: 115, text: '3', kind: 'alias' },
      );
      b.doc.profile.tran = { enabled: true, printStep: '0.5u', finalTime: '2m', noPrint: '1.75m', stepCeiling: '0.5u', uic: false };
      b.doc.markers.push(
        { id: newId('m'), kind: 'V', x: 120, y: 115 },
        { id: newId('m'), kind: 'V', x: 220, y: 115 },
        { id: newId('m'), kind: 'I', x: b.pin(r1, '1').x, y: b.pin(r1, '1').y, partId: r1.id, pin: '1' },
        { id: newId('m'), kind: 'I', x: b.pin(r2, '1').x, y: b.pin(r2, '1').y, partId: r2.id, pin: '1' },
      );
      return b.doc;
    },
  },
];
