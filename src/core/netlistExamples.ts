// Example decks for Netlist Mode (each is covered by tests/netlist-mode.test.ts).
import { LAB_NETLIST_EXAMPLES } from './labNetlists';

export type NetlistExampleCategory =
  | 'EEE 102 Lab 01'
  | 'EEE 102 Lab 02'
  | 'EEE 102 Lab 03'
  | 'EEE 102 Lab 04'
  | 'PSpice 9.2 .PRINT'
  | 'DC & Bias'
  | 'Transients & Switching'
  | 'AC & Filters'
  | 'Semiconductors & Op-Amps'
  | 'Parametric & .STEP';

export interface NetlistExample {
  name: string;
  category: NetlistExampleCategory;
  analyses: string[];
  description: string;
  text: string;
}

const GENERAL_NETLIST_EXAMPLES: NetlistExample[] = [
  {
    name: 'Lab 01 Ex 1 (ex1 circuit1.CIR — .PRINT DC)',
    category: 'EEE 102 Lab 01',
    analyses: ['.DC', '.PRINT'],
    description: 'BUET EEE 102 Lab 01 Circuit 1 with ; comments and two .PRINT DC tables into .OUT.',
    text: `ex1 circuit1.CIR

Vs 1 0 DC 20V;
Ra 1 2 5k;
Rb 2 0 4k;
Rc 0 3 1k;
Is 3 2 DC 2mA;

.DC Vs 20 20 1;
.PRINT DC V(2,3) V(1,3) V(3,0) V(2)
.PRINT DC I(Ra) I(Rb) I(Rc)
.END
`,
  },
  {
    name: 'Lab 02 Ex 1 (Fig. 2): VCVS .PRINT DC (ex1 vcvs.CIR)',
    category: 'EEE 102 Lab 02',
    analyses: ['.DC', '.PRINT'],
    description: 'BUET EEE 102 Lab 02 Exercise 1 (Fig. 2): Dependent VCVS (E1, GAIN=3) with 0.1A current source and three .PRINT DC tables.',
    text: `ex1 vcvs.CIR

V1 1 0 DC 20V;
R1 2 3 3;
R2 1 2 3;
R3 1 3 10;
R4 4 0 2;
I1 0 2 DC 0.1A;
E1 3 4 2 1 3;

.DC V1 20 20 1;
.PRINT DC V(2,1) V(3,4) V(1)
.PRINT DC V(2) V(3) V(4)
.PRINT DC I(R1) I(R2) I(R3) I(R4)
.END
`,
  },
  {
    name: 'PSpice 9.2 AC Bode .PRINT AC (VM / VP / VDB / IM)',
    category: 'PSpice 9.2 .PRINT',
    analyses: ['.AC', '.PRINT'],
    description: 'RC low-pass filter printing AC magnitude, phase, dB, and branch current into .OUT.',
    text: `RC Low-Pass AC Print Example
V1 IN 0 AC 1
R1 IN OUT 1k
C1 OUT 0 1u
.AC DEC 5 10 100k
.PRINT AC VM(OUT) VP(OUT) VDB(OUT) IM(R1)
.END
`,
  },
  {
    name: 'Voltage divider (.OP)',
    category: 'DC & Bias',
    analyses: ['.OP'],
    description: '10 V across 2 kΩ / 3 kΩ: V(OUT) = 6 V, I(R1) = 2 mA.',
    text: `Voltage divider
* V(OUT) should be 6 V and the current 2 mA
V1 IN 0 DC 10
R1 IN OUT 2k
R2 OUT 0 3k
.OP
.END
`,
  },
  {
    name: 'RC charging (.TRAN + .MEAS)',
    category: 'Transients & Switching',
    analyses: ['.TRAN', '.MEAS'],
    description: '10 V step through 1 kΩ into 100 µF with .MEAS vtau at t = 0.1 s.',
    text: `RC charging, tau = 0.1 s
V1 IN 0 PULSE(0 10 0 1u 1u 10 20)
R1 IN OUT 1k
C1 OUT 0 100u
.TRAN 1ms 0.5s
.MEAS TRAN vtau FIND V(OUT) AT=0.1
.END
`,
  },
  {
    name: 'RL transient with initial current',
    category: 'Transients & Switching',
    analyses: ['.TRAN'],
    description: 'Source-free RL decay with L1 IC = 1 A (PSpice two-pass IC semantics).',
    text: `Source-free RL: iL(0) = 1 A, tau = 0.1 s
L1 A 0 1H IC=1
R1 A 0 10
.TRAN 1ms 0.5s
.END
`,
  },
  {
    name: 'Series RLC with capacitor IC',
    category: 'Transients & Switching',
    analyses: ['.TRAN'],
    description: 'Underdamped series RLC oscillation from C1 IC = 10 V.',
    text: `Source-free series RLC (underdamped)
C1 A 0 0.04 IC=10
L1 A B 1 IC=0
R1 B 0 2
.TRAN 1ms 5s
.END
`,
  },
  {
    name: 'DC sweep',
    category: 'DC & Bias',
    analyses: ['.DC'],
    description: 'Divider DC transfer curve sweeping V1 from −10 V to +10 V.',
    text: `Divider DC sweep: Vout = 0.6 Vin
V1 IN 0 DC 0
R1 IN OUT 2k
R2 OUT 0 3k
.DC V1 -10 10 1
.END
`,
  },
  {
    name: 'AC sweep (RC low-pass)',
    category: 'AC & Filters',
    analyses: ['.AC'],
    description: 'Log-frequency AC Bode sweep (1 Hz to 100 kHz, fc = 159.15 Hz).',
    text: `RC low-pass, fc = 159.15 Hz
V1 IN 0 AC 1
R1 IN OUT 1k
C1 OUT 0 1u
.AC DEC 50 1 100k
.END
`,
  },
  {
    name: 'Parameter sweep (.STEP PARAM)',
    category: 'Parametric & .STEP',
    analyses: ['.OP', '.DC', '.STEP'],
    description: 'Stepped load resistor RL = 1 kΩ, 3 kΩ, 9 kΩ across DC sweeps.',
    text: `Divider with stepped load resistor
.PARAM RL=3k
V1 IN 0 DC 10
R1 IN OUT 2k
R2 OUT 0 {RL}
.OP
.DC V1 0 10 1
.STEP PARAM RL LIST 1k 3k 9k
.END
`,
  },
  {
    name: 'Time-controlled switch (S + PWL)',
    category: 'Transients & Switching',
    analyses: ['.TRAN'],
    description: 'Voltage-controlled switch driven by PWL closing at 1 ms into RC load.',
    text: `Switch closes at 1 ms, charging C through R
* A voltage-controlled switch driven by a PWL control source acts as a timed switch
V1 IN 0 DC 10
S1 IN A CTL 0 SWMOD
VCTL CTL 0 PWL(0 0 1m 0 1.001m 1)
.MODEL SWMOD SW(Ron=0.01 Roff=1Meg Vt=0.5 Vh=0)
R1 A OUT 1k
C1 OUT 0 100u IC=0
.TRAN 10us 0.5s
.END
`,
  },
  {
    name: 'Zener regulator (.DC + .PRINT DC)',
    category: 'Semiconductors & Op-Amps',
    analyses: ['.DC', '.PRINT'],
    description: '5.1 V Zener diode regulator swept 0..12 V with .PRINT DC table and Probe curve.',
    text: `Zener 5.1V Regulator
V1 IN 0 DC 12
R1 IN OUT 470
D1 0 OUT DZ5V1
R2 OUT 0 2k
.MODEL DZ5V1 D(Is=1e-14 N=1 Rs=8 Bv=5.1 Ibv=5m)
.DC V1 0 12 1
.PRINT DC V(IN) V(OUT) I(R1) I(D1)
.END
`,
  },
  {
    name: 'BJT 2N2222 temperature sweep (.STEP TEMP)',
    category: 'Semiconductors & Op-Amps',
    analyses: ['.OP', '.STEP'],
    description: 'Common-emitter 2N2222 bias point stepped across 0°C, 27°C, and 85°C.',
    text: `BJT 2N2222 Temperature Sensitivity
VCC CC 0 DC 12
RB CC B 220k
RC CC C 1k
Q1 C B 0 Q2N2222
.MODEL Q2N2222 NPN(BF=200 IS=14.34f VAF=74)
.STEP TEMP LIST 0 27 85
.OP
.END
`,
  },
  {
    name: 'Op-amp inverting amplifier (.SUBCKT uA741, AC)',
    category: 'Semiconductors & Op-Amps',
    analyses: ['.OP', '.AC'],
    description: 'Macromodel uA741 inverting amplifier (gain −10 / +20 dB) using .SUBCKT.',
    text: `Inverting Op-Amp (.SUBCKT uA741)
.SUBCKT uA741 inp inn out
Rin inp inn 2Meg
Egain int 0 inp inn 100k
Rp int p1 1k
Cp p1 0 15.915u
Ebuf b1 0 p1 0 1
Rout b1 out 75
.ENDS
V1 IN 0 DC 1 AC 1
R1 IN INV 1k
R2 INV OUT 10k
X1 0 INV OUT uA741
.OP
.AC DEC 30 100 10Meg
.END
`,
  },
];

export const NETLIST_EXAMPLES: NetlistExample[] = [...LAB_NETLIST_EXAMPLES, ...GENERAL_NETLIST_EXAMPLES];
