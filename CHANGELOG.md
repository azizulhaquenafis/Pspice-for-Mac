# Changelog

## 2026-12-05 — Full workspace release

- Publish the complete OpenSpice project, including the advanced analyses, extended library, schematic tools, and smart wiring. The Vercel build serves the same app at the standalone root and through the portfolio mount.

## 0.6.4 — 2026-12-05 (PSpice 9.2 Smart Wiring, Live Rubber-Banding, Segment-Only Wire Selection & Wire Grab Handles)
- **Single-Segment Wire Selection up to the Next Connection (`src/core/wires.ts`, `src/core/smartWiring.ts`, `src/core/examples.ts`, `src/state/store.ts`, `src/ui/Canvas.tsx`, `src/ui/theme.css`):**
  - Added canonical electrical connection splitting (`splitAtConnections`) inside `healDocWires`, `EXAMPLES`, `loadText`, and explicit junction placement so every wire segment runs strictly from one pin, corner, T-junction, or explicit junction to the very next connection (while keeping plain non-connecting crossovers intact and not chopping wires at passive aliases/markers).
  - Clicking a wire now selects **only that single segment** in crisp red with two square endpoint grab handles — no longer painting the entire net bright magenta on normal click. Full-net highlight/selection remains available via `Ctrl/Cmd+Click` or the new right-click wire context menu (`Highlight Entire Net`, `Select Entire Net`, `Add Net Alias...`, `Delete Segment`).
  - Upgraded wire hit-testing to exact minimum segment distance so clicking near corners or T-junctions always selects the exact segment under the cursor.
- **PSpice / OrCAD Smart Orthogonal Wiring, Stretching & Live Rubber-Banding (`src/core/smartWiring.ts`, `src/core/wires.ts`, `src/state/store.ts`, `src/ui/Canvas.tsx`):**
  - **Live rubber-band preview:** Dragging parts, wires, or wire grab handles renders live orthogonal wire stretching, corner sliding, and junction dots directly via the shared pure geometry engine (`applySmartMove` / `applyStretchVertex`).
  - **Single-wire orthogonal slide:** Dragging one wire segment perpendicular to itself locks parallel jitter, stretches/shortens all attached perpendicular legs (endpoints & interior T-junctions), and adds perpendicular stubs at stationary pins or collinear continuations.
  - **Interactive wire endpoint & L-corner grab handles (`.wire-handle`):** Selected wires display zoom-independent square grab handles to stretch/extend/snap free endpoints, drag 2-way L-corners orthogonally (auto-collapsing zero-length legs), or cleanly detach/re-route a single selected wire from a pin or T-junction without disturbing sibling wires.
  - **Guarded corner-sliding part drags:** Moving parts slides free adjacent 2-way L-corners cleanly without stair-step dog-legs (guarded so slid legs never cross unrelated pins or flip backwards across part bodies — fixing multi-pin `E1` moves in every direction), preserves mid-wire T-junction pins (resolving the mid-wire pin known issue), and auto-inserts orthogonal wires on pin-to-pin pull-apart.
  - **Smart wire drawing & overlap healing:** Starting a wire on a pin exits along the pin's natural outward lead axis (`pinExitAxis`), `Space` flips the L-bend (`H→V` ↔ `V→H`) live, drawing straight across an unshorted 2-pin part auto-breaks it in series (`addSmartWires`), and `mergeCollinear` eliminates partial collinear overlaps/foldbacks (`tests/smart-wiring.test.ts`).

## 0.6.3 — 2026-12-05 (Output Panel Open/Close Controls + Clamped Schematic Scroll/Zoom & Legal Drawing Bounds)
- **Output File Open & Close Controls (`src/ui/NetlistEditor.tsx`, `src/ui/App.tsx`, `src/state/store.ts`, `src/state/actions.ts`):**
  - Added a **`×` Close** button on the Netlist Mode `Output File (.out) / Messages / ngspice Log` tab bar, an **`Output (.out) ▲/▼`** toggle button in the Netlist status bar, a **`View ▸ Output Panel (.out)`** checkable menu item, and turned the **`.out` toolbar icon** into a highlighted open/close toggle in both Netlist Mode and Schematic Mode (`View ▸ Output File (.out)`).
  - Netlist simulation runs automatically re-open the Output panel cleanly, and resize height is clamped so the netlist code editor always remains usable.
- **Clamped Schematic Scrolling, Zooming & Legal Drawing Area (`src/core/pageBounds.ts`, `src/ui/Canvas.tsx`, `src/state/store.ts`, `src/state/actions.ts`, `src/ui/theme.css`):**
  - Strictly clamped panning, wheel/trackpad scrolling, zooming, window/Probe resizes, and page size changes (`A/B/C/D/A4/A3`) to the schematic sheet bounds (`clampView`), preventing infinite off-page scrolling or shrinking the sheet into a corner stamp, and automatically centering the sheet whenever it fits inside the viewport.
  - Added classic Windows-style horizontal & vertical scrollbars synced to the exact clamped page bounds, a subtle CAD desk grey mat (`--outside: #c8c5bc`) framing the crisp white sheet, and grid dots restricted strictly inside the inner blue drawing border.
  - Enforced the legal drawing area (`[30, W-30] × [30, H-30]`) across part placement, wiring, graphics (`Box`/`Circle`/`Arc`/`Polyline`), junctions, aliases, text, markers, move drags, rotate/flip nudging, and paste clamping — showing a red invalid preview + `not-allowed` cursor and blocking illegal out-of-border placement (`tests/page-bounds.test.ts`).

## 2026-12-05 — Analysis profiles, extended library and schematic tools

- **Analysis profiles.** Run native TF, DC Sensitivity and Noise analyses in ngspice-46 WASM. Probe plots both noise spectra and separates nested DC families. Analysis Setup also supports fixed and swept temperature and reproducible Monte Carlo trials with passive DEV tolerances.
- **Part library.** Add 24 analog, behavioral, passive and source parts with original SVG symbols. Part Browser filters by category. Edit ▸ Model saves per-instance parameter overrides in the project.
- **Schematic tools.** Draw four non-electrical shapes, find and center schematic objects, annotate references in page order, and edit the page size and title block. Export supported circuit records as PSpice ASCII `.sch`.

## 0.6.2 — 2026-12-05 (BUET EEE 102 Labs 01–04 Complete Library + `.DC PARAM` / Global Parameter DC Sweep)
- **Complete BUET EEE 102 Lab 01–04 Examples & Practice Problems (`src/core/labExamples.ts`, `src/core/labNetlists.ts`, `src/core/examples.ts`, `src/core/netlistExamples.ts`, `tests/eee102-labs.test.ts`):**
  - Added every example, practice problem, and exercise from all 4 BUET EEE 102 simulation lab sheets across both **Schematic Circuits** (18 new circuits → **35 total**) and **Netlist Decks (.cir)** (18 new decks → **32 total**), grouped under dedicated **`EEE 102 Lab 01`**, **`EEE 102 Lab 02`**, **`EEE 102 Lab 03`**, and **`EEE 102 Lab 04`** category chips at the front of `OpenSpice Examples Library`:
    - **Lab 01:** Ex 1/1b/2 (`Vs=20V, Is=2mA`), Practice Problem 1 (supernode `13.09V / 7.09V / 2.00V`), Practice Problem 2 (`3A, -25A` multi-branch network).
    - **Lab 02:** Fig. 1(b)/Fig. 8 VCVS (`0.5 Vab`), Fig. 11 VCVS with `BUBBLE`s (`a, b`), Ex 1/Fig. 2 VCVS (`GAIN=3`), Fig. 3(b)/Fig. 10 VCCS (`0.5 Vab`), Fig. 4(b)/Fig. 12 CCCS (`0.5 I1` via `BUBBLE`s), Ex 2 & 4(a)/Fig. 5 CCCS + 0V ammeters (`ΣP=5.035W`), Ex 3 & 4(b)/Fig. 6(b) VCCS (`10v1`) + CCVS (`10I1`) (`ΣP=1851.25W`).
    - **Lab 03:** Fig. 1 Part A (`Rth=9.0625 Ω`), Part B (`.DC LIN V1` & schematic `I1` sweep), Part C (`.DC PARAM R 1 20 1` & schematic Global Parameter `RVAR` Maximum Power Transfer sweep), Ex 1/Fig. 2 (Ohm's Law), Ex 2/Fig. 3 (`Rth=5.000 Ω` & Maximum Power Transfer `Pmax=1620 W` at `RL=5 Ω`).
    - **Lab 04:** Part 1/Fig. 4.1 (Switched RL `τ=1ms, t90=2.303ms`), Part 2/Fig. 4.2 (Switched RC `τ=1ms, t90=2.303ms`), Part 3/Fig. 4.3 (Parallel RLC damping `R∈{400, 500, 625} Ω` plotted together over `0–220 µs`), Report Q3/Fig. 4.4 (100 V steady-state AC RL/RC phase relationships).
- **PSpice `.DC PARAM` & Schematic `DC Sweep ▸ Global Parameter` (`src/core/deckTranslate.ts`, `src/sim/netlistSim.ts`, `src/core/model.ts`, `src/core/netlist.ts`, `src/sim/schematicSim.ts`, `src/ui/Dialogs.tsx`, `src/ui/Probe.tsx`):**
  - Added full PSpice **`.DC [LIN|OCT|DEC] PARAM <name> <start> <stop> <incr>`** (and `LIST`) in Netlist Mode and enabled **`Global Parameter`** in Schematic Mode's `DC Sweep` dialog, assembling genuine ngspice operating points across the swept parameter into a continuous `dc` Plot with clean unitless parameter / Ampere current / Volt voltage X-axis units in Probe.
  - Added optional PSpice `LIN` stripping on `.DC LIN <src> ...`, `+` continuation joining on `X ... Sw_tOpen/Sw_tClose`, expression-preserving `.PROBE` parsing (e.g. `.PROBE V(5)*I(R5)`), and `vdc`/`adc` unit suffixes (`10vdc`, `10mAdc`).

## 0.6.1 — 2026-12-05 (Examples Library popup, 17 schematic / 14 netlist examples, UI polish)
- **Clean `Examples...` Library Popup (`src/ui/Dialogs.tsx`, `src/ui/App.tsx`, `src/ui/icons.tsx`, `src/ui/theme.css`):**
  - Replaced the long inline `Open Example: ...` lists in both Schematic Mode and Netlist Mode `File` menus with a single neat **`Examples...`** menu item and an **`Examples`** open-book toolbar icon.
  - Built **`OpenSpice Examples Library`** modal featuring **Schematic Circuits (17)** and **Netlist Decks (.cir) (14)** tabs, instant search, category filter chips, analysis badges (`.OP`, `.DC`, `.AC`, `.TRAN`, `.STEP`, `.PRINT`, `.MEAS`), live miniature SVG schematic preview / SPICE source preview, double-click open, **`Open`**, and **`Open & Simulate`**.
- **Expanded Example Circuits & Netlist Decks (`src/core/examples.ts`, `src/core/netlistExamples.ts`, `tests/pspice92.test.ts`):**
  - Added 7 new schematic examples (10 → **17**): `CCCS & CCVS dependent sources (F1 & H1)`, `Diode half-wave rectifier with filter (D1N4148)`, `Zener voltage regulator (DZ5V1, DC sweep)`, `Common-emitter BJT amplifier (Q2N2222, OP + AC)`, `NMOS common-source inverter (MbreakN, DC sweep)`, `Inverting op-amp amplifier (uA741, gain = −10)`, and `Coupled-inductor transformer (K_Linear, 1:2 step-up)`.
  - Added 4 new netlist decks (10 → **14**): `PSpice 9.2 AC Bode .PRINT AC (VM / VP / VDB / IM)`, `Zener regulator (.DC + .PRINT DC)`, `BJT 2N2222 temperature sweep (.STEP TEMP)`, and `Op-amp inverting amplifier (.SUBCKT uA741, AC)`.
  - Added full automated ngspice-46 WASM regression check verifying all 17 schematic examples and all 14 netlist decks simulate with zero ERC/runtime errors.
- **UI & Bias Badge Polish (`src/ui/Canvas.tsx`, `src/ui/theme.css`):**
  - Positioned royal-blue PSpice 9.2 current badges outward along the entry-pin wire away from resistor bodies and value text (`58.35A`, `97.30A`, `97.20A`, `155.65A` sit completely clear of `10`, `3`, `3`, `2`).
  - Compacted schematic toolbar controls so all icons (`V`, `I`, `W`, `.out`, and `Netlist Mode`) fit cleanly on a single `25 px` row down to ~815 px viewport width.

## 2026-12-05 — Advanced Probe

- Add and delete stacked plots with a shared X scale. Each plot has its own traces, legend and left/right Y scaling. Add Y Axis routes current traces to the right by default, and the trace context menu can move a trace to either side.
- Fourier shows the one-sided peak-amplitude spectrum from genuine ngspice transient data using linear resampling and a radix-2 FFT.
- Performance Analysis plots any of the 11 goal functions against the parameter, source or temperature value for each sweep run.
- Save plot layouts, axis assignments, trace styles and cursor marks in version-1 `.osch` projects. Mark values are recomputed from the current simulation.

## 0.6.0 — 2026-12-05 (PSpice 9.2 parity: `.OUT` / `.PRINT`, exact bias badges & symbols, 30-part library, `.sch`/`.txt` import, Probe resizing/docking)
- **PSpice 9.2 `.OUT` Output File & `.PRINT` Support (`src/sim/pspiceOut.ts`, `src/core/deckTranslate.ts`, `src/sim/expr.ts`):**
  - Implemented full `.PRINT DC/TRAN/AC/OP` parsing (including continuation lines) and genuine PSpice 9.2 `.OUT` file generation (`CIRCUIT DESCRIPTION`, `SMALL SIGNAL BIAS SOLUTION`, `VOLTAGE SOURCE CURRENTS`, `TOTAL POWER DISSIPATION`, `BRANCH CURRENTS`, `DC TRANSFER CURVES` / `TRANSIENT ANALYSIS` / `AC ANALYSIS` scientific-notation tables, `.MEAS`, `JOB CONCLUDED`).
  - Fixed PSpice inline `;` comments (e.g., `5k;`, `.DC Vs 20 20 1;`) and critical PSpice standalone `A` current unit normalization (`0.1A` → `0.1`, preventing ngspice from reading `A` as `atto = 1e-18`!).
  - Added PSpice complex shorthand expressions `VM()`, `VP()`, `VDB()`, `VR()`, `VI()`, `IM()`, `IP()`, `IDB()`, `IR()`, `II()`.
  - Surfaced `.OUT` output in both Netlist Mode (`Output File (.out)` tab, auto-focused on `.PRINT`/single-point `.DC`/`.OP` runs, with resizable bottom splitter + `Save .out…`) and Schematic Mode (`Analysis ▸ Examine Output` / `File ▸ Export Output (.out)...`).
- **PSpice 9.2 Visual Fidelity, Bias Badges & Symbols (`src/ui/theme.css`, `src/ui/Canvas.tsx`, `src/core/library.ts`, `src/ui/Symbol.tsx`):**
  - Updated schematic palette to match PSpice 9.2: crisp dark green parts/wires, royal-blue junction dots, blue labels & `+`/`−` polarity glyphs, terracotta `GND_EARTH`, dark green/white **V** badges (2 decimals), royal blue/white **I** badges (PSpice entry-pin positive magnitude by default), and crimson/white **W** bias power badges (`Enable Bias Power Display`).
  - Redrew `E, F, G, H` controlled sources (square PSpice box, clear blue `+`/`−`, large output circle), `VDC` (PSpice 4-plate DC battery), and `IDC`.
  - Expanded library from 20 to **30 components**: added `DZ5V1`, `Q2N2222`, `Q2N2907`, `MbreakN`, `MbreakP`, `uA741`, `IAC`, `ISIN`, `IPULSE`, and `K_Linear`.
  - Added `Options ▸ Display Options...` (grid toggle, PSpice current badge style, decimal places) and `(stale)` titlebar indicator.
- **PSpice `.sch` & `.txt`/`.cir` File Opening/Importing (`src/core/schImport.ts`, `src/state/actions.ts`):** Enabled `File ▸ Import (.sch / .txt / .cir)...` and unified `File ▸ Open...` to open `.osch`, MicroSim/OrCAD PSpice 9.1/9.2 ASCII `.sch` schematics, and `.txt`/`.cir`/`.net` SPICE netlists cleanly.
- **Probe Window Resizing & Docking (`src/ui/App.tsx`, `src/ui/theme.css`):** Added draggable splitter bar (`.probe-splitter`) for smooth vertical/horizontal resizing plus Dock Right (side-by-side) / Dock Bottom, Minimize, Maximize, Restore, and Close controls.
- **Reference Examples, Partition Plan & Tests (`tests/pspice92.test.ts`, `docs/PSPICE_92_PARTITIONS.md`):** Added the exact PSpice 9.2 VCVS (`E1`, `GAIN=3`) schematic example, `ex1 circuit1.CIR` & `ex1 vcvs.CIR` netlist examples, 6 new PSpice 9.2 parity tests (**20 suites, 191 tests passing**), and a clean 4-partition roadmap for parallel follow-up work.
## 0.5.2 — 2026-11-26 (Exhaustive component & UI function audit fixes)
- **Fix `View Simulated Deck` & React render-phase `setState` (`src/ui/Dialogs.tsx`):** Replaced render-time `createNetlist()` calls in `NetlistViewer`, `Diagnostics`, and `PartInfoDialog` with pure `useMemo(() => generateNetlist(doc), [doc])`, eliminating the React dev `setState`-during-render warning and fixing a bug where opening `View Simulated Deck` in Netlist Mode (or after parametric/IC runs) overwrote `sim.netlist` with the schematic netlist.
- **Fix `F`/`H` control-pin (`C+`/`C-`) current markers & Probe expressions (`src/ui/probeModel.ts`, `src/sim/expr.ts`):** `markerExprs()` now preserves `currentVector().label` (`I(F1:C+)` / `-I(F1:C+)`), `parseDeckDevices()` tracks `E/G` and `V__SENSE_*` control nodes, `evaluateExpr()` resolves `C+`/`C-` voltage & current pins (in OP/DC/TRAN/AC), and `Add Trace` lists `I(F*:C+)` / `I(H*:C+)`.
- **Fix `ParamDialog` Current Source radio button (`src/ui/Dialogs.tsx`):** Clicking `Current Source` now stays selected and filters the source datalist to current sources (`I*`) instead of snapping back to `Voltage Source`.
- **Fix stale bias labels on `Undo`/`Redo` (`src/state/store.ts`):** `undo()` and `redo()` now set `sim.stale = true` so outdated bias voltages/currents are cleared until re-simulated.
- **Added `tests/all-components.test.ts` (13 tests; 19 suites / 183 tests total):** End-to-end verification of all 20 schematic library components (`R, C, L, VDC, IDC, VSIN, VPULSE, VAC, VPWL, D1N4148, E, F, G, H, Sw_tClose, Sw_tOpen, PARAM, BUBBLE, AGND, GND_EARTH`), all 4 marker types (`V, VD, I, W`), Netlist Mode `.SUBCKT`/`Q`/`M`/`K`/`.STEP TEMP`, all 11 Probe measurement functions, all math operators, and undo/redo stale state.
## 0.5.1 — 2026-11-25 (Production audit, split-WASM streaming, AC branch currents, security & diagnostics)
- **Split `.wasm` binary & streaming compilation (`vite.config.ts`, `src/sim/wasmCore.ts`):** Extracted the 5.10 MB ngspice-46 WASM binary into a standalone content-hashed `dist/assets/ngspice-46-<hash>.wasm` asset loaded lazily via `WebAssembly.compileStreaming(fetch(wasmUrl))`, shrinking the worker JS from 7.19 MB to 64.25 kB (−99.1%), reducing compressed transfer by 26% gzip (2.36 MB → 1.74 MB) / 28.5% brotli (1.65 MB → 1.18 MB), and eliminating browser base64 decoding overhead and Rollup `module` externalization warnings.
- **Resolved AC branch-current limitation (`src/sim/deckBuilder.ts`):** Instrumented top-level `R/C/D/G/F/S/I` devices during AC passes with ideal `0 V` DC sensing sources and aliased native AC inductor currents `i(l*)` → `i(@l*[i])`, restoring exact complex magnitude, phase, and SPICE sign-convention currents (`I(R1)`, `I(C1)`, `I(L1)`, `I(D1)`, `W(R1)`, etc.) in AC analysis (verified to ≤ 3.3e-18 vs native ngspice-47, including nonlinear biased diode small-signal models).
- **Security & reliability hardening:** Fixed `src/core/serialize.ts` crashes on `props: null`/`[]`, added 10 MB project cap, prototype-pollution-safe JSON reviver, finite coordinate/view validation; enforced netlist size (1 MB / 50k lines), DC/AC sweep point bounds (250k pts), log cap (512 KB), and rawfile cap (64 MB); fixed queued `AbortSignal` requests to cancel immediately without waiting on an active run; broadened `vercel.json` SPA rewrite exclusion to all file extensions.
- **Lightweight production diagnostics:** Added local-only `getEngineDiagnostics()` (engine version, init state, WASM compile time, run duration, restart count, WebAssembly/Worker/Streaming capability flags) displayed unobtrusively in `Simulation Output` and `About` dialogs.
- **Audit & stress testing (`tests/production-audit.test.ts`):** Added 10 new automated tests (18 suites, 170 tests total), verified 500–750 consecutive runs in Chrome with flat RSS plateau, 100/500/1000-component scaling, 4x CPU + Fast 3G throttling, immutable reload caching, all 9 schematic + 8 netlist GUI examples, and Firefox 150 split-WASM streaming.
## 0.5.0 — 2026-11-25 (Client-side WebAssembly simulation & Vercel deployment)
- Migrated simulation engine from local native `ngspice` + Vite dev middleware (`/api/simulate`) to genuine **ngspice-46** compiled to WebAssembly (`@o.z/ngspice-wasm@0.0.0`, BSD-3-Clause) running inside a dedicated ES module Web Worker (`src/sim/ngspiceWorker.ts` + `src/sim/wasmCore.ts` + `src/sim/wasmEngine.ts`).
- Removed `/api/simulate` Vite server middleware (`server/ngspicePlugin.ts`) and HTTP engine (`src/sim/httpEngine.ts`) so dev, preview, and Vercel static production builds work identically with zero backend server and zero native binary dependencies.
- Extracted shared deck validation, `.control` wrapping, two-pass AC handling, and ngspice error classification into pure TypeScript `src/sim/deckBuilder.ts`.
- Added lazy WASM compilation caching (`WebAssembly.Module`), clean per-pass MEMFS isolation (preventing `.option interp`, `.temp`, `.param`, and stale rawfile leaks), zero-copy `Float64Array` worker transfer, stale-request filtering, 30 s timeout / `AbortSignal` cancellation via worker termination, and automatic worker crash/OOM recovery.
- Added `vercel.json`, `DEPLOYMENT.md`, `THIRD_PARTY_LICENSES.md`, `"preview": "vite preview"` script, and comprehensive accuracy/recovery suite (`tests/wasm-accuracy.test.ts`).
- Retained optional Node-only `server/ngspiceRunner.ts` and `src/sim/nodeEngine.ts` strictly for automated WASM-vs-native numerical accuracy cross-checking.
## 0.4.3 — 2026-10-11
- New BUBBLE part (Part Browser, left toolbar): a named connector; every BUBBLE / net alias with the same LABEL
  is one net ("0" = ground), so circuits can be connected without wires. Unlabelled or unattached bubbles are reported.
- Probe markers resized to sit in proportion with parts (bubble 3 grid steps from the node); marker tools snap to
  the nearest pin (current) or pin/wire point (voltage) within 1.5 grid and show a live preview while placing.
- Toolbar marker icons redrawn in the PSpice marker style (bubble + arrow).
- E/F/G/H resized to normal part size; output pins are back at x = 40 (same as 0.4.0 and earlier).
## 0.4.2 — 2026-10-11
- Probe markers redrawn like PSpice Schematics: scalloped bubble with the letter (V, I, W, V+/V−) up-right of the
  node, diagonal lead and open arrowhead touching the node; markers take their Probe trace colour after a valid
  simulation. Hit-testing and bias-label avoidance follow the new shape.
## 0.4.1 — 2026-10-11
- New parts F (CCCS) and H (CCVS). Their control current flows through the left pins (C+ → C−) via a hidden
  0 V sense source "V__SENSE_<name>", as PSpice netlists them.
- E (VCVS) and G (VCCS) redrawn in the PSpice Schematics style: box, left control terminals (+/−),
  right source circle (± for E/H, ↓ for F/G); value shown as GAIN=…
- Note: the E/G output pins moved from x=40 to x=60 (pin names unchanged); E/G parts in older .osch files need
  their output wires reconnected.
## 0.4.0 — 2026-10-11 (Probe interaction, PSpice-style)
- Parametric runs drawn with PSpice run symbols (□ ◇ ▽ △ ○ + × ⅄ Y *) and a grouped legend "□◇▽… -I(L1)".
- Click a trace (plot or legend symbol) to select it (white squares); right-click for a context menu.
- Trace ▸ Information = PSpice "Section Information": step parameter (e.g. Step param Rh = 54), temperature,
  simulation time, data points; "Details >>" lists the component values of that run (R4 = 54 Ω ({Rh}) …).
- Trace Property (colour, width, pattern, run symbols), hide/delete, copy values.
- Trace ▸ Evaluate Measurement: Max, Min, Peak_to_Peak, Average, RMS, YatX, XatNthY, Risetime/Falltime_NoOvershoot,
  Overshoot, Period — evaluated for every parametric run.
- Tools ▸ Cursor: Max / Min / Peak / Trough on the selected trace; Tools ▸ Label ▸ Mark; cursor readouts in the bottom pane.
- Y-axis labels carry units (73.46mA); dashed major and dotted minor grid.
- Schematic: right-click a part ▸ Information (values, nodes, bias V across / I / P), Edit Attributes, Rotate, Flip, markers.
- Fixes: `.PROBE -I(L1)` kept its sign; context-menu items no longer fire on the right-button release;
  symbols/selection never drawn beyond a trace's data; panning stays within the simulated range; Escape closes menus.
## 0.3.1 — 2026-10-11
- Fix: `.tran 1us 4ms 0ms 0 UIC` failed with "step ceiling too small": TMAX = 0 was divided by. TMAX omitted or 0 now
  means automatic (TSTOP/200) in both Netlist Mode and the Transient dialog; negative/invalid TMAX is rejected with an explanation.
- New shared transient planner (src/core/tranPlan.ts): per-run limit (2M internal steps) and across-sweep output limit
  (200k stored points); errors say "per run" or "across the sweep (N runs × M points)" and suggest a valid setting.
  Large workloads store output at the Print Step (.option interp) while the solver keeps the requested step ceiling.
- New: PSpice `Xn a b Sw_tOpen/Sw_tClose PARAMS: …` instances in netlists are expanded to ngspice timed switches.
- New: `.PROBE I(L1) …` signals become the initial Probe traces.
- Probe: transient axis starts at 0 s; legend scrolls so many parametric traces never hide the plot.
## 0.3.0 — 2026-10-10
- Fix: Probe x-axis labels lost precision when zoomed (showed "2 2 2 2"); new adaptive axis formatter.
- Fix: Sw_tOpen/Sw_tClose symbols redrawn from canonical geometry; labels avoid the arrow in every orientation.
- New: PARAMETERS block, {expressions} in values, Parametric analysis (independent ngspice runs), multi-run Probe.
- New: Netlist Mode workspace (mode button), .STEP/.MEAS, syntax highlighting, find/replace, provenance tracking.
- New: Probe menus, black background (PSpice), Axis Settings, message log; trace expressions incl. V across and W power.
- New: draggable labels, wire insertion/merging, floating tooltips, Zoom Area, PSpice-order toolbar and page frame, XP colours.
- New example: switched RL with parametric Rh (topology assumed, see docs/REFERENCE_CIRCUITS.md).
## 0.2.0 — 2026-10-10
- Fix: transient with PSpice's default 20ns Print Step and a long Final Time produced tens of millions of
  points (no graph / hang). An explicit max step (Step Ceiling, default Final/200) is now always passed.
- Fix: capacitor/inductor IC= now follows PSpice: bias point computed with ICs held, transient starts from it
  (works without UIC, for inductors, and for capacitors with no grounded pin). Bias display shows that state.
- New parts: Sw_tClose, Sw_tOpen (time-controlled switches) for first/second-order switching labs.
- New Netlist Editor (toolbar .cir button, Ctrl+2, File ▸ New/Open/Save Netlist): write or open .cir decks and
  simulate them; PSpice-isms translated with notes; unsupported statements reported.
- Netlist viewer shows the last simulated deck(s); "Open in Netlist Editor"; Netlist button in Probe.
- New examples: source-free RC, switched RC, source-free underdamped RLC.
- Tests: 12 new (57 total).
## 0.1.0 — 2026-10-10 (Milestone 1)
- Initial PSpice-style browser editor: menus, toolbar, status bar, page border, dotted grid.
- Part library (14 parts), Part Browser, attribute editing with SPICE unit parsing.
- Orthogonal wiring, connectivity extraction, junction rules, net aliases, ERC.
- ngspice-backed bias point, transient, DC sweep, AC sweep; Probe viewer with markers, cursors, export.
- .osch save/load, autosave, examples (File ▸ Open Example).
- Reference tests A–I.
