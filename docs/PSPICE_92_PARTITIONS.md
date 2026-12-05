# PSpice 9.2 Full-Clone Partition Plan (Multi-Agent / Multi-Account Parallel Work)

OpenSpice already implements the **core PSpice 9.2 foundation** (client-side ngspice-46 WebAssembly worker, exact PSpice 9.2 `.OUT` output file + `.PRINT DC/TRAN/AC` tables, `;` comments, `0.1A` unit normalization, PSpice 9.2 green/blue/crimson bias badges & component symbols, 30-part library incl. `E/F/G/H`, `Q2N2222`, `Q2N2907`, `MbreakN`, `MbreakP`, `DZ5V1`, `uA741`, `K_Linear`, PSpice `.sch`/`.txt`/`.cir` import, and resizable/dockable Probe window).

To finish every remaining PSpice 9.2 feature in parallel across multiple ChatGPT / AI accounts **without merge conflicts**, each partition below owns a **strictly disjoint set of files and clear acceptance tests**. Always include `AGENTS.md` in each prompt.

---

## Partition A — Advanced Probe (Multi-Plot Panes, Dual Y-Axes, FFT Fourier, Performance Analysis)
- **Goal:** Bring Probe to 100% PSpice 9.2 A/D feature parity.
- **Owned files:**
  - `src/ui/Probe.tsx`, `src/ui/ProbeDialogs.tsx`, `src/ui/probeModel.ts`, `src/sim/fft.ts` (new), `tests/probe-advanced.test.ts` (new)
- **Deliverables:**
  1. `Plot ▸ Add Plot to Window` & `Plot ▸ Delete Plot` (stacked independent plot panes sharing the X-axis, each with its own traces, Y-axis, and legend).
  2. `Plot ▸ Add Y Axis` (dual left/right Y-axes per plot pane so voltages and currents plot cleanly together).
  3. **Fourier / FFT toggle** (`Plot ▸ Fourier` using real Cooley-Tukey FFT on uniformly resampled transient vectors from ngspice — never fake data!).
  4. **Performance Analysis** (`Trace ▸ Performance Analysis` plotting any `measure()` goal function vs. the swept parametric variable across `.STEP` / Parametric runs).
  5. Save/load Probe `.prb` / `.dat` trace sets and persist trace styles/marks inside `.osch`.
- **Verification:** `npx tsc -p . && npm test` + verify FFT of a 1 kHz `VSIN` peaks sharply at 1 kHz, and Performance Analysis plots `Max(I(L1))` vs `Rh` on `Switched_RL`.

---

## Partition B — Full PSpice 9.2 Analysis Profiles (`.TF`, `.SENS`, `.NOISE`, Nested DC Sweep, Monte Carlo)
- **Goal:** Activate every remaining disabled analysis button inside `Analysis Setup` (`src/ui/Dialogs.tsx`).
- **Owned files:**
  - `src/core/model.ts` (extend `SimProfile`), `src/core/netlist.ts` (emit `.tf`/`.sens`/`.noise`/nested `.dc`), `src/sim/monteCarlo.ts` (new), `src/sim/pspiceOut.ts` (format `.TF`/`.SENS`/`.NOISE` sections into `.OUT`), `src/ui/Dialogs.tsx` (Analysis Setup sub-dialogs only), `tests/analyses-advanced.test.ts` (new)
- **Deliverables:**
  1. **Transfer Function (`.TF`):** Output variable + input source → prints small-signal gain, input resistance, output resistance in the `.OUT` file.
  2. **DC Sensitivity (`.SENS`):** Emits `.sens` → formats element sensitivity table in `.OUT`.
  3. **Noise Analysis (`.NOISE`):** Inside `AC Sweep and Noise Analysis`, enable output voltage + input source + interval → plot `ONOISE` & `INOISE` in Probe and `.OUT`.
  4. **DC Nested Sweep (`Nested Sweep...`):** Secondary `.DC` sweep variable (e.g., BJT `IC` vs `VCE` family of curves for stepped `IB`!).
  5. **Temperature Sweep (`Temperature...`)** and **Monte Carlo / Worst Case** (`DEV` tolerances on R/C/L across N seeded ngspice runs + histogram in Probe).
- **Verification:** `npx tsc -p . && npm test` + verify `.TF V(OUT) V1` on the 2k/3k divider returns gain = `0.600`, Rin = `5.00k`, Rout = `1.20k`.

---

## Partition C — Expanded PSpice 9.2 Component Library & Model Editor
- **Goal:** Expand `Part Browser` to cover full university analog/power/signal PSpice 9.2 libraries (`EVAL.slb`, `ANALOG.slb`, `SOURCE.slb`, `BREAKOUT.slb`).
- **Owned files:**
  - `src/core/library.ts` (append new `PartDef` entries only), `src/ui/ModelEditorDialog.tsx` (new, wired to `Edit ▸ Model...`), `tests/library-extended.test.ts` (new)
- **Deliverables:**
  1. **Semiconductors:** `D1N4002` (rectifier), `D1N5819` (Schottky), `LED` (`DLED`), `Q2N3904`, `Q2N3906`, `J2N3819` (NJFET), `J2N5460` (PJFET), `IRF150` (power NMOS), `LM324` / `TL081` op-amps, `OPAMP` (ideal 3-pin).
  2. **Passives & Sources:** `R_var` (potentiometer with `SET` wiper 0..1), `XFRM_LINEAR` (4-pin transformer with `L1`, `L2`, `COUPLING`), `VEXP`, `VSFFM`, `IEXP`, `IPWL`, `C_elect` (polarized capacitor), `FUSE` / `LAMP` behavioral models.
  3. **`Edit ▸ Model...` dialog:** Inspect and customize `.MODEL` parameters per part (saved inside `Part.props.MODEL_OVERRIDE` and emitted into the netlist).
  4. **Category tabs & search filter** in `Part Browser Basic` (e.g., All / Passive / Sources / Semiconductors / Controlled / Switches / Analog IC / Connectors).
- **Verification:** Every new part has original SVG drawing, passes ERC, simulates cleanly in ngspice-46 WASM, and matches textbook operating values.

---

## Partition D — Classic PSpice 9.2 Schematic Drawing, Navigation & Productivity Tools
- **Goal:** Activate the remaining classic PSpice Schematics editor menu & toolbar items.
- **Owned files:**
  - `src/ui/Canvas.tsx`, `src/state/store.ts` (annotations/graphics state), `src/ui/GraphicsTools.tsx` (new), `tests/schematic-tools.test.ts` (new)
- **Deliverables:**
  1. **Graphics tools (`Draw ▸ Arc / Circle / Box / Polyline`):** Non-electrical annotation primitives stored in `doc.graphics` with undo/redo via `useStore.commit`.
  2. **`Edit ▸ Find...` (Ctrl+F in Schematic Mode):** Search by `REFDES`, net alias, or part value and auto-center/select the match.
  3. **`Tools ▸ Annotate...`:** Re-number all schematic parts cleanly (`R1..Rn`, `C1..Cn`, left-to-right / top-to-bottom) in one undoable commit.
  4. **`Options ▸ Page Size...` (A, B, C, D, A4, A3)** & editable Title Block (`Title`, `Document Number`, `Rev`).
  5. **`.sch` Export (`File ▸ Export PSpice .sch...`)** complementing `src/core/schImport.ts` so schematics round-trip both ways between OpenSpice and legacy PSpice 9.1/9.2.
- **Verification:** `npx tsc -p . && npm test` + round-trip `.osch` & `.sch` export/import tests.

---

## Handoff Prompt Template for Any Partition
Paste this at the top of your prompt to another AI session:
> Read `AGENTS.md`, `ARCHITECTURE.md`, `FEATURE_MATRIX.md`, `KNOWN_ISSUES.md`, and `docs/PSPICE_92_PARTITIONS.md`. Implement **Partition [A/B/C/D]** ONLY, touching only its owned files (plus minimal wiring in `App.tsx` if needed). Never fake simulation numbers — every value must come from ngspice-46 WASM vectors. Keep all existing tests passing, add new Vitest tests for your partition, run `npx tsc -p . && npm test && npm run build`, and update `FEATURE_MATRIX.md`, `CHANGELOG.md`, `TEST_RESULTS.md`, and `KNOWN_ISSUES.md`.
