# Feature matrix (✅ implemented & tested · 🟡 partial · ⛔ not yet available)

| Area | Feature | Status |
|---|---|---|
| Editor | Place part w/ live preview, grid snap, rotate (Ctrl+R) / flip (Ctrl+F) before placing, repeat, Esc | ✅ (GUI-tested) |
| Editor | Part Browser with search + symbol preview; part-name box on toolbar | ✅ |
| Editor | Auto reference numbering (R1, R2…) | ✅ |
| Editor | Attribute dialog (double-click / Ctrl+E) with unit validation & "M = milli" warning | ✅ |
| Editor | Orthogonal multi-segment wiring (`Space` flips bend, pin-exit axis, series auto-break across 2-pin parts), ends on pin/wire, double-click/right-click/Esc end | ✅ (smart-wiring tests + browser) |
| Editor | Junction dots (T / 3+ connections); crossing wires stay separate; explicit junction tool (splits crossing arms) | ✅ (Test G + smart-wiring) |
| Editor | Net alias labels (double-click wire), text annotations | ✅ |
| Editor | Select (single wire segment strictly up to next junction/corner/pin), shift-select, rubber-band, wire endpoint/corner grab handles, single-wire orthogonal slide, live rubber-banding part drags (corner-sliding, mid-wire T-pins, pin-to-pin pull-apart), delete | ✅ (smart-wiring tests + browser) |
| Editor | Undo/redo all edits; cut/copy/paste | ✅ |
| Editor | Net highlight & select entire net (right-click wire context menu or Ctrl/Cmd+Click) | ✅ |
| Editor | Zoom in/out/fit/selection/page, clamped wheel/drag pan & classic scrollbars locked to page bounds, strict inner-border legal drawing enforcement | ✅ (page-bounds tests + browser) |
| Editor | Find by reference, net alias or value, with selection and centering | ✅ |
| Editor | Annotate in page order, undoable as one edit | ✅ |
| Editor | Box, circle, arc and polyline graphics with undo/redo | ✅ |
| Editor | A, B, C, D, A4 and A3 page borders and editable title block | ✅ |
| Editor | Bus, blocks and multi-page | ⛔ |
| Parts | R, C (IC), L (IC), VDC (PSpice 4-plate battery), IDC, VSIN, VPULSE, VAC, VPWL, IAC, ISIN, IPULSE, D1N4148, DZ5V1, Q2N2222, Q2N2907, MbreakN, MbreakP, uA741, K_Linear, AGND, GND_EARTH | ✅ (30 parts; all-components + pspice92 tests) |
| Parts | Sw_tClose / Sw_tOpen time-controlled switches, redrawn (contacts, blade = initial state, arc arrow), all rotations/mirror | ✅ (switch tests + screenshots) |
| Parts | PARAM (PARAMETERS block, 3 name/value slots per block, multiple blocks) | ✅ |
| Netlist | {expressions} in part values ({Rh}, {2*Rh}, {Rh+10}), .param emission, undefined/circular/duplicate errors | ✅ |
| Sim | Parametric analysis: global parameter, voltage/current source value, temperature; linear/octave/decade/value list; ≤ 50 runs; progress + cancel | ✅ (GUI + tests) |
| Sim | Parametric: model parameter sweep | ⛔ |
| Probe | One trace per parametric run with value legend; per-trace x data; CSV x/y pairs | ✅ |
| Probe | PSpice run symbols + grouped legend; trace selection; right-click menus; Section Information (+ run component values) | ✅ (browser-verified) |
| Probe | Trace Property, Evaluate Measurement (11 goal functions, per run), cursor Max/Min/Peak/Trough, Mark Label | ✅ (measure tests + browser) |
| Schematic | Right-click part ▸ Information with bias V/I/P | ✅ (browser-verified) |
| Probe | Stacked plots with independent traces and legends, shared X zoom, and left/right Y axes | ✅ |
| Probe | Fourier magnitude of resampled ngspice transient traces | ✅ (1 kHz VSIN test) |
| Probe | Performance Analysis of all 11 measurement goals vs. the parametric / .STEP value | ✅ (Switched_RL and .STEP tests) |
| Probe | Save plot layout, axis assignments, trace styles and cursor marks in .osch | ✅ (version-1 round-trip test) |
| Probe | .prb / .dat trace-set files and Monte Carlo histograms | ⛔ |
| Probe | Precision-aware axis labels (1-2-5 ticks, unique labels, µs/ns switching), precise cursor/Δt readouts, Axis Settings dialog, wheel zoom/pan | ✅ (axis tests + screenshots) |
| Probe | Draggable part/value/alias/bias text; collision-avoiding bias labels | ✅ |
| Probe | Trace expressions V(a,b), V(R1:1), V(R1) across, I(R1:2), W(R1), DB/P/M/R/IMG/ABS/SQRT…, edit/delete traces | ✅ (expr tests) |
| Editor | Part dropped on a wire is inserted in series; wire drawn across a 2-pin part auto-breaks in series; pins/junctions split wires; collinear & foldback healing; live orthogonal rubber-banding | ✅ (editor + smart-wiring tests) |
| Editor | Hover tooltips with descriptions on all toolbar buttons; Zoom Area | ✅ |
| Netlist Mode | Whole-app mode switch (button, Ctrl+1/2), own menus/toolbar/status, SPICE highlighting, find/replace, undo/redo, Messages/Log, bias listing | ✅ |
| Netlist Mode | PSpice Sw_tOpen/Sw_tClose X-instances (PARAMS: tOpen/tClose, ttran, Rclosed, Ropen); .PROBE signals → Probe traces | ✅ (tran-step tests) |
| Sim | TMAX omitted/0 = automatic, invalid rejected, per-run and across-sweep workload limits with suggestions, output interpolation | ✅ (tran-step tests) |
| Netlist Mode | .STEP PARAM/TEMP (independent runs), .MEAS results, .SAVE, error line mapping, 14 examples (via Examples Library popup), .cir/.sp/.spice/.net/.txt | ✅ (netlist-mode tests) |
| Netlist Mode | Generated / edited / independent provenance; netlist saved inside .osch | ✅ |
| Netlist Mode | .LIB/.INC files, .FOUR, .TF, .SENS, .NOISE, .STEP of sources/models | ⛔ (reported as errors) |
| Parts | BUBBLE connector (connect by LABEL, '0' = ground) | ✅ (bubble tests) |
| Parts | E, F, G, H dependent sources (PSpice 9.2 square symbols with blue `+`/`−`; F/H `C+`/`C-` control markers & expressions) | ✅ (dependent + all-components + pspice92 tests) |
| Parts | EVALUE/GVALUE, EPOLY/FPOLY/GPOLY/HPOLY, and 18 analog, passive and source parts | ✅ (24 parts exercised in ngspice-46 WASM) |
| Parts | Part Browser category filters and per-instance SPICE model editing | ✅ |
| Parts | Digital 74xx | ⛔ |
| Netlist | Graph connectivity, node 0, aliases, ERC (floating pin, no ground, duplicate ref, bad values) | ✅ |
| Netlist | Netlist viewer / copy / export (.cir) | ✅ |
| Sim | Bias point + PSpice 9.2 dark-green V, royal-blue entry-pin I, and crimson W badges + Display Options | ✅ (Test A + pspice92 VCVS E1) |
| Sim | PSpice 9.2 `.OUT` output file + `.PRINT DC/TRAN/AC/OP` tables + `;` inline comments + `0.1A` unit normalization | ✅ (pspice92 tests + live browser) |
| Sim | Transient (print step, final time, no-print, step ceiling, UIC) | ✅ (Tests B, C, D) |
| Sim | C/L IC= with PSpice semantics (bias point with ICs held, also without UIC; floating caps) | ✅ (order tests) |
| Sim | Default Print Step 20ns with long Final Time (explicit max step = Final/200) | ✅ |
| Netlist editor | Write/open/save .cir, simulate directly, PSpice→ngspice notes, IC= semantics, ignores text after .END | ✅ (netlist tests) |
| Netlist editor | .LIB/.INC files, .STEP, .FOUR, .MEAS, .TF, .SENS, .NOISE | ⛔ (reported as errors) |
| Netlist | View generated + last simulated deck, Open in Netlist Editor, Probe ▸ Netlist button | ✅ |
| Sim | DC sweep (linear V/I source + Global Parameter `.DC PARAM` / resistance sweep up to 201 points) | ✅ (Test E + eee102-labs tests) |
| Sim | Client-side ngspice-46 WebAssembly in Web Worker (split `.wasm` streaming, static Vercel deploy, no backend) | ✅ (Chrome/Firefox + 239 automated tests) |
| Sim | AC sweep (lin/oct/dec) with exact R/C/L/D/G/F/S/I/V/E/H complex branch currents | ✅ (Test F + AC branch-current tests vs native) |
| Sim | Cancel simulation (queued + in-flight), 30 s timeout, worker crash recovery, lightweight diagnostics | ✅ (automated + GUI tests) |
| Sim | Transfer Function and DC Sensitivity with .OUT tables | ✅ (divider gain, impedances and element derivatives) |
| Sim | Noise with Probe input/output spectral density and .OUT spectra and integrated totals | ✅ |
| Sim | Nested .DC source sweeps with separate Probe curves per secondary value | ✅ |
| Sim | Fixed and swept temperature, seeded uniform Monte Carlo with per-part DEV | ✅ |
| Probe | Traces from V/I markers, Add Trace (incl. VM/VP/VDB/IM/IP), legend/visibility, auto-fit, drag-zoom, hover X/Y, resizable/dockable (bottom/right/minimize/maximize) | ✅ |
| Probe | AC dB / magnitude / phase, log frequency axis | ✅ |
| Probe | Cursors A1/A2 with difference readout; dark background | 🟡 (basic) |
| Probe | CSV & PNG export | ✅ ; SVG export ⛔ |
| Files | Save/Save As/Open .osch (File System Access API in Chrome; download fallback) | ✅ (Test I) |
| Files | PSpice 9.x ASCII .sch export of supported circuit records | ✅ (import, then simulate) |
| Files | Autosave to browser storage + recovery prompt | 🟡 |
| Files | Print (browser print of schematic) | 🟡 |
| Files | PSpice 9.1/9.2 ASCII `.sch` import & `.txt`/`.cir`/`.net` opening via File ▸ Open/Import; Export `.out`; categorized `Examples...` Library popup (35 schematic / 32 netlist examples incl. BUET EEE 102 Labs 01–04) | ✅ (eee102-labs + pspice92 tests + live browser) |
| Hosting | Standalone and portfolio routes serve the same OpenSpice application and WASM engine | ✅ |
| Desktop | Tauri macOS app | ⛔ (M4) |
