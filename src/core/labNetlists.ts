// BUET EEE 102 (Electrical Circuits I Laboratory) — Experiments 01, 02, 03 & 04
// Complete Netlist Mode (.cir) decks for every lab example, practice problem, and exercise.

import { NetlistExample } from './netlistExamples';

export const LAB_NETLIST_EXAMPLES: NetlistExample[] = [
  // ===================== EEE 102 LAB 01 =====================
  {
    name: 'Lab 01 Ex 1b: DC .PRINT (Exmpl01b.CIR)',
    category: 'EEE 102 Lab 01',
    analyses: ['.DC', '.PRINT'],
    description: 'BUET EEE 102 Lab 01 Example 1b: Vs=20V, Is=2mA with .PRINT DC tables for V(1,2), I(Ra), V(2), I(Rb), V(3), I(Rc).',
    text: `Example_1b Exmpl01b.CIR
Vs 1 0 DC 20.0V ; note the node placements
Ra 1 2 5.0k
Rb 2 0 4.0k
Rc 3 0 1.0k
Is 3 2 DC 2.0mA ; note the node placements
.DC Vs 20 20 1 ; this enables the .print commands
.PRINT DC V(1,2) I(Ra)
.PRINT DC V(2) I(Rb)
.PRINT DC V(3) I(Rc)
.END
`,
  },
  {
    name: 'Lab 01 Practice 1: Supernode DC Circuit (.PRINT DC)',
    category: 'EEE 102 Lab 01',
    analyses: ['.DC', '.PRINT'],
    description: 'BUET EEE 102 Lab 01 Practice Problem 1: V(1)=13.09V, V(2)=7.09V, V(3)=2.00V; I(R1)=0.7273A, I(R2)=0.1418A, I(R3)=0.1309A.',
    text: `Lab 01 Practice Problem 1 (Supernode DC Circuit)
I1 0 1 DC 1A
R3 1 0 100ohm
V1 1 2 DC 6V
R2 2 0 50ohm
R1 2 3 7ohm
V2 3 0 DC 2V
.DC V1 6 6 1
.PRINT DC V(1) V(2) V(3)
.PRINT DC I(R3) I(R2) I(R1) I(V1) I(V2)
.END
`,
  },
  {
    name: 'Lab 01 Practice 2: Multi-Branch Network (.PRINT DC)',
    category: 'EEE 102 Lab 01',
    analyses: ['.DC', '.PRINT'],
    description: 'BUET EEE 102 Lab 01 Practice Problem 2: V(1)=0V, V(2)=6.259V, V(3)=43.68V (edit V1 if needed).',
    text: `Lab 01 Practice Problem 2 (Multi-Branch Network)
V1 1 0 DC 0V
I1 1 2 DC 3A
R1 1 2 3ohm
R2 1 3 4ohm
R3 2 0 1ohm
R4 2 3 7ohm
I2 3 0 DC -25A
R5 3 0 5ohm
.DC V1 0 0 1
.PRINT DC V(1) V(2) V(3)
.PRINT DC I(R1) I(R2) I(R3) I(R4) I(R5)
.END
`,
  },

  // ===================== EEE 102 LAB 02 =====================
  {
    name: 'Lab 02 Fig. 1(b): VCVS (E1 = 0.5 Vab)',
    category: 'EEE 102 Lab 02',
    analyses: ['.DC', '.PRINT'],
    description: 'BUET EEE 102 Lab 02 Section 1.1 VCVS: V(2)=6.034V, V(3)=5.431V, V(4)=1.552V, V(5)=1.207V.',
    text: `Lab 02 Fig. 1(b) - VCVS Dependent Source
R1 1 2 8
R2 3 4 20
R3 0 4 8
R4 5 2 16
R5 0 5 4
E1 2 3 5 0 0.5
V1 1 0 10
.DC V1 10 10 1
.PRINT DC V(1) V(2) V(3) V(4) V(5)
.PRINT DC I(R1) I(R2) I(R4) I(E1)
.END
`,
  },
  {
    name: 'Lab 02 Fig. 3(b): VCCS (G1 = 0.5 Vab)',
    category: 'EEE 102 Lab 02',
    analyses: ['.DC', '.PRINT'],
    description: 'BUET EEE 102 Lab 02 Section 1.2 VCCS: V(2)=16.67V, V(5)=3.333V, V(3)=-46.67V, V(4)=-13.33V, I(G1)=1.667A.',
    text: `Lab 02 Fig. 3(b) - VCCS Dependent Source
R1 1 2 8
R2 3 4 20
R3 0 4 8
R4 5 2 16
R5 0 5 4
G1 3 2 5 0 0.5
V1 1 0 10
.DC V1 10 10 1
.PRINT DC V(2) V(3) V(4) V(5) I(G1)
.END
`,
  },
  {
    name: 'Lab 02 Fig. 4(b): CCCS (F1 = 0.5 I1)',
    category: 'EEE 102 Lab 02',
    analyses: ['.DC', '.PRINT'],
    description: 'BUET EEE 102 Lab 02 Section 1.3 CCCS with 0V ammeter sensing I1=0.2632A rightward through R1 (matches Fig. 12).',
    text: `Lab 02 Fig. 4(b) - CCCS Controlled by R1 Current I1
* Note: Vd senses I1 flowing left-to-right from node 1 through R1 (in SPICE I(V1) = -I1).
V1 1 0 10
Vd 1 1a 0
R1 1a 2 8
R2 3 4 20
R3 0 4 8
R4 5 2 16
R5 0 5 4
F1 3 2 Vd 0.5
.DC V1 10 10 1
.PRINT DC V(2) V(3) V(4) V(5) I(Vd) I(F1)
.END
`,
  },
  {
    name: 'Lab 02 Ex 2 (Fig. 5b): CCCS + 0V Dummy Ammeters',
    category: 'EEE 102 Lab 02',
    analyses: ['.DC', '.PRINT'],
    description: 'BUET EEE 102 Lab 02 Exercise 2: V(2,3)=14.17V across F1, I1=I(Vd)=0.4167A, controlled current I(Vmeas)=0.2083A (= 0.5*I1).',
    text: `Lab 02 Exercise 2 (Fig. 5b) - CCCS with 0V Sense & Measure Sources
V1 1 0 10
R1 1 2 8
R2 3 4 20
R3 4 0 8
R4 2 5 16
Vd 5 6 DC 0V ; 0V dummy source sensing I1 through 16 ohm resistor
R5 6 0 4
* Ex 2(b): Vmeas = 0V ammeter in series with F1 to read controlled current
F1 3 3a Vd 0.5
Vmeas 3a 2 DC 0V
.DC V1 10 10 1
.PRINT DC V(2) V(3) V(2,3) I(Vd) I(Vmeas)
.END
`,
  },
  {
    name: 'Lab 02 Ex 3 (Fig. 6b): VCCS (10v1) + CCVS (10I1)',
    category: 'EEE 102 Lab 02',
    analyses: ['.DC', '.PRINT'],
    description: 'BUET EEE 102 Lab 02 Exercise 3: V(2)=2.857V, V(3)=1.905V, I1=0.1905A, I(G1)=9.524A; power delivered = absorbed = 1851.25W.',
    text: `Lab 02 Exercise 3 (Fig. 6b) - VCCS + CCVS Conservation of Energy
V1 1 0 DC 100V
R1 1 2 10
R2 2 3 5 ; + v1 - across R2: v1 = V(2,3)
R3 2 4 10
G1 4 0 2 3 10 ; VCCS 10*v1 downward
R5 3 5 5
Vd 3 6 DC 0V ; 0V ammeter sensing downward current I1 in far-right 10 ohm branch
R4 6 0 10
H1 5 0 Vd 10 ; CCVS 10*I1
.DC V1 100 100 1
.PRINT DC V(2) V(3) V(2,3) V(4) V(5)
.PRINT DC I(V1) I(G1) I(Vd) I(H1)
.PRINT DC W(V1) W(G1) W(H1) W(R1) W(R2) W(R3) W(R4) W(R5)
.END
`,
  },

  // ===================== EEE 102 LAB 03 =====================
  {
    name: 'Lab 03 Fig. 1 Part A: Equivalent Resistance Rth (IL=1A)',
    category: 'EEE 102 Lab 03',
    analyses: ['.OP', '.PRINT'],
    description: 'BUET EEE 102 Lab 03 Part A: V1=0, I1=0, IL=1A at node 5 ⇒ V(5)=Rth=9.0625 Ω.',
    text: `Lab 03 Part A - Equivalent Resistance between Node 5 and 0
V1 1 0 DC 0V
R1 1 3 5
R2 3 2 5
R3 2 0 10
G1 0 3 2 0 2 ; 2*Vx pointing UP into node 3
R4 4 3 20
I1 0 4 DC 0A
R5 3 5 10
IL 0 5 DC 1A ; 1A test source: V(5) = Rth = 9.0625 ohm
.OP
.PRINT OP V(5) V(3) V(2)
.END
`,
  },
  {
    name: 'Lab 03 Fig. 1 Part B: Source Sweep (.DC LIN V1 0 20 1)',
    category: 'EEE 102 Lab 03',
    analyses: ['.DC'],
    description: 'BUET EEE 102 Lab 03 Part B: Sweeps V1 from 0V to 20V with RL=10Ω; at V1=10V: V(3)=-2.951V, V(5)=-1.475V, I(R5)=-147.5mA.',
    text: `Lab 03 Part B - Source Sweeping (.DC LIN V1)
V1 1 0 DC 10V
R1 1 3 5
R2 3 2 5
R3 2 0 10
G1 0 3 2 0 2
R4 4 3 20
I1 0 4 DC 1A
R5 3 5 10
RL 5 0 10
.DC LIN V1 0 20 1
.PROBE V(3) V(5) I(R5)
.END
`,
  },
  {
    name: 'Lab 03 Fig. 1 Part C: Resistance Sweep (.DC PARAM R 1 20 1)',
    category: 'EEE 102 Lab 03',
    analyses: ['.DC'],
    description: 'BUET EEE 102 Lab 03 Part C: Sweeps RL={R} from 1Ω to 20Ω; plot V(5)*I(R5) to verify Maximum Power Transfer at R=Rth=9.0625Ω.',
    text: `Lab 03 Part C - Resistance Sweeping (Maximum Power Transfer)
V1 1 0 DC 10V
R1 1 3 5
R2 3 2 5
R3 2 0 10
G1 0 3 2 0 2
R4 4 3 20
I1 0 4 DC 1A
R5 3 5 10
RL 5 0 {R} ; Make R variable
.param R=10 ; R has an arbitrary nominal value
.dc param R 1 20 1 ; R sweeps 1 ohm to 20 ohm in 1 ohm increments
.probe V(5)*I(R5) V(3) V(5) I(R5)
.END
`,
  },
  {
    name: "Lab 03 Ex (1) (Fig. 2): Ohm's Law DC Sweep (.DC LIN V1)",
    category: 'EEE 102 Lab 03',
    analyses: ['.DC'],
    description: "BUET EEE 102 Lab 03 Exercise (1): Sweeps V1 0→20V (2V step) across 1kΩ; linear I(R1) verifies Ohm's Law.",
    text: `Lab 03 Exercise 1 (Fig. 2) - Ohm's Law Verification
V1 1 0 DC 10V
R1 1 0 1k
.DC LIN V1 0 20 2
.PROBE I(R1)
.END
`,
  },
  {
    name: 'Lab 03 Ex (2a-b) (Fig. 3): Rth Sweep (Vs=0, I: 0→2A)',
    category: 'EEE 102 Lab 03',
    analyses: ['.DC'],
    description: 'BUET EEE 102 Lab 03 Exercise (2a-b): Vs=0, sweep I from 0A to 2A (0.2A step); Vo=V(a,b)=5*I ⇒ exact Rth=5.000 Ω.',
    text: `Lab 03 Exercise 2(a-b) - Find Rth from Vo vs I (Vs = 0V)
Vs 1 2 DC 0V
R1 2 3 1
R2 2 4 4 ; + Vx - across R2: Vx = V(2,4)
Vd 1 1a DC 0V ; senses Ix downward through R4
R4 1a 4 5
R3 4 0 5
F1 3 0 Vd 4 ; 4*Ix pointing right into ground
E1 1 a 2 4 3 ; 3*Vx (+ at node 1, - at terminal a)
R5 0 b 4.8
I b a DC 0A ; swept from 0A to 2A in 0.2A increments
.DC LIN I 0 2 0.2
.PROBE V(a,b)
.END
`,
  },
  {
    name: 'Lab 03 Ex (2c) (Fig. 3): Max Power Sweep (.DC PARAM R)',
    category: 'EEE 102 Lab 03',
    analyses: ['.DC'],
    description: 'BUET EEE 102 Lab 03 Exercise (2c): Vs=100V, RL={R} swept 1..15Ω; W(RL) peaks at R=5.00Ω with Pmax=1620W.',
    text: `Lab 03 Exercise 2(c) - Maximum Power Transfer (Vs = 100V)
Vs 1 2 DC 100V
R1 2 3 1
R2 2 4 4
Vd 1 1a DC 0V
R4 1a 4 5
R3 4 0 5
F1 3 0 Vd 4
E1 1 a 2 4 3
R5 0 b 4.8
RL a b {R}
.param R=5
.dc param R 1 15 0.5
.probe W(RL) V(a,b)
.END
`,
  },

  // ===================== EEE 102 LAB 04 =====================
  {
    name: 'Lab 04 Part 1 (Fig. 4.1): Switched RL Transient (.TRAN + .MEAS)',
    category: 'EEE 102 Lab 04',
    analyses: ['.TRAN', '.MEAS'],
    description: 'BUET EEE 102 Lab 04 Fig. 4.1: V1=10V, R1=1kΩ, Sw_tClose, L1=1H (IC=0); τ=1ms, Ifinal=10mA, .MEAS finds exact t90=2.303ms.',
    text: `Lab 04 Part 1 (Problem_1.CIR) - Switched RL Transient
* Note: Sw_tClose is built-in in OpenSpice (no .LIB "nom.lib" required).
V1 1 0 DC 10.0V
R1 1 2 1.0k
X_U1 2 3 Sw_tClose PARAMS: tClose=0
+ ttran=1p Rclosed=0.01 Ropen=1MEG
L1 3 0 1H IC=0
.TRAN 10us 5ms 0 10us UIC
.PROBE I(R1) V(L1) W(L1)
.MEAS TRAN i_final FIND I(L1) AT=5ms
.MEAS TRAN t90 WHEN I(L1)=9m
.END
`,
  },
  {
    name: 'Lab 04 Part 2 (Fig. 4.2): Switched RC Transient (.TRAN + .MEAS)',
    category: 'EEE 102 Lab 04',
    analyses: ['.TRAN', '.MEAS'],
    description: 'BUET EEE 102 Lab 04 Fig. 4.2: I1=10mA, R1=1kΩ, Sw_tClose, C1=1µF (IC=0V); τ=1ms, Vfinal=10V, .MEAS finds t90=2.303ms.',
    text: `Lab 04 Part 2 (Fig. 4.2) - Switched RC Transient
C1 vc 0 1uF IC=0V
X_U1 vc src Sw_tClose PARAMS: tClose=0 ttran=1p Rclosed=0.01 Ropen=1MEG
R1 src 0 1k
I1 0 src DC 10mAdc
.TRAN 10us 5ms 0 10us UIC
.PROBE V(vc) I(C1) W(C1)
.MEAS TRAN v_final FIND V(vc) AT=5ms
.MEAS TRAN t90 WHEN V(vc)=9
.END
`,
  },
  {
    name: 'Lab 04 Part 3 (Fig. 4.3): Parallel RLC Damping (.STEP PARAM)',
    category: 'EEE 102 Lab 04',
    analyses: ['.TRAN', '.STEP', '.MEAS'],
    description: 'BUET EEE 102 Lab 04 Fig. 4.3: .STEP PARAM Rval LIST 400 500 625 plots overdamped, critically damped, and underdamped iL(t) on 0–220µs.',
    text: `Lab 04 Part 3 (Fig. 4.3) - Parallel RLC Damping Comparison
.PARAM Rval=500
I1 0 src DC 24mA
X_U1 src out Sw_tClose PARAMS: tClose=0 ttran=1p Rclosed=0.01 Ropen=1MEG
C1 out 0 25nF IC=0
L1 out 0 25mH IC=0
R1 out 0 {Rval}
.STEP PARAM Rval LIST 400 500 625
.TRAN 0.5us 220us 0 0.5us UIC
.PROBE I(L1)
.MEAS TRAN t90 WHEN I(L1)=21.6m
.MEAS TRAN i_peak MAX I(L1)
.END
`,
  },
  {
    name: 'Lab 04 Report Q3 (Fig. 4.4): Steady-State AC RL & RC',
    category: 'EEE 102 Lab 04',
    analyses: ['.TRAN'],
    description: 'BUET EEE 102 Lab 04 Fig. 4.4: 100V 15.915kHz steady-state AC showing V(L1) leading I(L1) by 90° and V(C1) lagging I(C1) by 90°.',
    text: `Lab 04 Report Q3 (Fig. 4.4) - Steady-State AC Parallel RL & RC
V1 1 0 SIN(0 100 15.915k)
R1 1 2 31.25
L1 2 0 10uH
R2 1 3 30
C1 3 0 10uf
.TRAN 0.5us 2ms 1.75ms 0.5us
.PROBE V(2) V(3) I(R1) I(R2)
.END
`,
  },
];
