// Captures 100% genuine, live interactive OpenSpice sessions from the built
// production bundle (`dist/`, running real ngspice-46 WebAssembly in a Web Worker)
// at 1200x720 @ 2x Retina (2400x1440 PNG) via headless Chrome CDP.
import http from "node:http";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchChrome } from "./cdp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const DIST = path.join(ROOT, "dist");
const WORK = path.join(__dirname, "_work");
const SCENES_DIR = path.join(WORK, "scenes");

const VIEW_W = 1200;
const VIEW_H = 720;
const SCALE = 2;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = new URL(req.url, "http://127.0.0.1").pathname;
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const fp = path.join(DIST, rel);
      if (existsSync(fp)) {
        const ext = path.extname(fp);
        res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
        res.end(readFileSync(fp));
      } else {
        res.writeHead(404);
        res.end("not found");
      }
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

const easeInOut = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);

class SceneRecorder {
  constructor(cdp, id) {
    this.cdp = cdp;
    this.id = id;
    this.dir = path.join(SCENES_DIR, id);
    rmSync(this.dir, { recursive: true, force: true });
    mkdirSync(this.dir, { recursive: true });
    this.t = 0;
    this.cx = 600;
    this.cy = 360;
    this.frameIdx = 0;
    this.frames = [];
    this.cursor = [];
    this.sfx = [];
    this.ripples = [];
  }

  async snap(tag = "") {
    const s0 = Date.now();
    await this.cdp.rafWait(2);
    this.frameIdx++;
    const name = `f${String(this.frameIdx).padStart(4, "0")}.png`;
    const buf = await this.cdp.screenshot("png");
    writeFileSync(path.join(this.dir, name), buf);
    this.frames.push({ t: Number(this.t.toFixed(4)), file: `${this.id}/${name}`, tag });
    const dt = Date.now() - s0;
    if (dt > 500) console.log(`  [slow snap] ${this.id}/${name} (${tag}) took ${dt}ms`);
  }

  markCursor(x = this.cx, y = this.cy, visible = true) {
    this.cursor.push({ t: Number(this.t.toFixed(4)), x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), visible });
  }

  logSfx(kind, gain = 0.5) {
    this.sfx.push({ t: Number(this.t.toFixed(4)), kind, gain });
  }

  async hold(sec) {
    this.t += sec;
    this.markCursor();
  }

  async moveTo(x, y, dur = 0.48, { liveSteps = 0, snapEnd = true } = {}) {
    const x0 = this.cx;
    const y0 = this.cy;
    const t0 = this.t;
    this.markCursor(x0, y0);
    if (liveSteps > 0) {
      for (let i = 1; i <= liveSteps; i++) {
        const u = i / liveSteps;
        const e = easeInOut(u);
        const nx = x0 + (x - x0) * e;
        const ny = y0 + (y - y0) * e;
        this.t = t0 + dur * u;
        this.cx = nx;
        this.cy = ny;
        this.markCursor(nx, ny);
        await this.cdp.mouseMove(nx, ny);
        await this.snap("move");
      }
    } else {
      // Smooth 60fps interpolated cursor path without extra screenshot spam; real hover captured on arrival
      const samples = Math.max(6, Math.round(dur * 24));
      for (let i = 1; i <= samples; i++) {
        const u = i / samples;
        const e = easeInOut(u);
        this.t = t0 + dur * u;
        this.cx = x0 + (x - x0) * e;
        this.cy = y0 + (y - y0) * e;
        this.markCursor(this.cx, this.cy);
      }
      await this.cdp.mouseMove(x, y);
      if (snapEnd) await this.snap("hover");
    }
    this.cx = x;
    this.cy = y;
    this.t = t0 + dur;
  }

  async click(x, y, { button = "left", sfx = "click", pauseAfter = 0.25, moveDur = 0.45, liveSteps = 0, ripple = true } = {}) {
    if (Math.hypot(x - this.cx, y - this.cy) > 1.5) {
      await this.moveTo(x, y, moveDur, { liveSteps, snapEnd: false });
    }
    await this.cdp.mouseClick(x, y, { button });
    if (sfx) this.logSfx(sfx);
    if (ripple) this.ripples.push({ t: Number(this.t.toFixed(4)), x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), button });
    await this.snap("click");
    if (pauseAfter > 0) await this.hold(pauseAfter);
  }

  async dblClick(x, y, { sfx = "click", pauseAfter = 0.35, moveDur = 0.45 } = {}) {
    if (Math.hypot(x - this.cx, y - this.cy) > 1.5) {
      await this.moveTo(x, y, moveDur, { snapEnd: false });
    }
    await this.cdp.mouseDblClick(x, y);
    if (sfx) this.logSfx(sfx);
    this.ripples.push({ t: Number(this.t.toFixed(4)), x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), button: "left" });
    await this.snap("dblclick");
    if (pauseAfter > 0) await this.hold(pauseAfter);
  }

  async pressKey(spec, { sfx = "key", pauseAfter = 0.20 } = {}) {
    await this.cdp.pressKey(spec);
    if (sfx) this.logSfx(sfx);
    await this.snap(`key_${spec}`);
    if (pauseAfter > 0) await this.hold(pauseAfter);
  }

  async typeChars(str, { perChar = 0.14, pauseAfter = 0.25 } = {}) {
    for (const ch of str) {
      await this.cdp.insertText(ch);
      this.logSfx("key_soft", 0.35);
      await this.snap(`type_${ch}`);
      await this.hold(perChar);
    }
    if (pauseAfter > 0) await this.hold(pauseAfter);
  }

  async waitForSimComplete({ maxMs = 15000, logDone = true } = {}) {
    const start = Date.now();
    await this.cdp.sleep(80);
    while (Date.now() - start < maxMs) {
      const done = await this.cdp.evalJs(`(() => {
        const sb = document.querySelector('.statusbar')?.textContent || '';
        const running = sb.includes('⏳') || sb.includes('Simulating') || sb.includes('Parametric run') || sb.includes('.STEP run') || sb.includes('Loading ngspice');
        return !running;
      })()`);
      if (done) break;
      await this.cdp.sleep(60);
    }
    await this.cdp.sleep(120);
    await this.cdp.rafWait(4);
    if (logDone) this.logSfx("sim_done", 0.55);
    await this.snap("sim_done");
  }

  meta() {
    return {
      id: this.id,
      durationSec: Number(this.t.toFixed(4)),
      frameCount: this.frames.length,
      frames: this.frames,
      cursor: this.cursor,
      sfx: this.sfx,
      ripples: this.ripples,
    };
  }
}

// DOM query helpers inside OpenSpice
async function rectOf(cdp, selector) {
  const r = await cdp.evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2, left: b.left, top: b.top, w: b.width, h: b.height };
  })()`);
  if (!r) throw new Error(`Element not found: ${selector}`);
  return r;
}

async function rectByText(cdp, selector, textMatch, { exact = false } = {}) {
  const r = await cdp.evalJs(`(() => {
    const els = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
    const el = els.find(e => {
      const t = (e.textContent || '').trim();
      return ${exact} ? t === ${JSON.stringify(textMatch)} : t.includes(${JSON.stringify(textMatch)});
    });
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2, left: b.left, top: b.top, w: b.width, h: b.height };
  })()`);
  if (!r) throw new Error(`Element with text "${textMatch}" not found for ${selector}`);
  return r;
}

async function worldToScreen(cdp, wx, wy) {
  const pt = await cdp.evalJs(`(() => {
    const svg = document.getElementById('schematic-canvas');
    const g = svg?.querySelector('g[transform]');
    if (!svg || !g) return null;
    const b = svg.getBoundingClientRect();
    const tr = g.getAttribute('transform') || '';
    const ms = tr.match(/scale\\(([-0-9.]+)\\)/);
    const mt = tr.match(/translate\\(([-0-9.]+)\\s+([-0-9.]+)\\)/);
    const z = ms ? parseFloat(ms[1]) : 1;
    const vx = mt ? -parseFloat(mt[1]) : 0;
    const vy = mt ? -parseFloat(mt[2]) : 0;
    return {
      x: b.left + (${wx} - vx) * z,
      y: b.top + (${wy} - vy) * z,
      zoom: z, vx, vy
    };
  })()`);
  if (!pt) throw new Error("Could not compute worldToScreen");
  return pt;
}

async function openMenuAndClick(cdp, menuBarSel, menuName, itemSubstring) {
  const m = await rectByText(cdp, `${menuBarSel} .mlabel`, menuName, { exact: true });
  await cdp.mouseClick(m.x, m.y);
  await cdp.rafWait(2);
  const it = await rectByText(cdp, `${menuBarSel} .mitem`, itemSubstring);
  await cdp.mouseClick(it.x, it.y);
  await cdp.rafWait(3);
}

async function recMenuClick(rec, menuBarSel, menuName, itemSubstring, { moveDur = 0.42, pauseAfter = 0.3 } = {}) {
  const m = await rectByText(rec.cdp, `${menuBarSel} .mlabel`, menuName, { exact: true });
  await rec.click(m.x, m.y, { moveDur, pauseAfter: 0.30, sfx: "click_soft" });
  const it = await rectByText(rec.cdp, `${menuBarSel} .mitem`, itemSubstring);
  await rec.click(it.x, it.y, { moveDur: 0.32, pauseAfter, sfx: "click" });
}

async function setupZoomForBounds(cdp, minX, minY, maxX, maxY, pad = 45) {
  // Zoom and pan cleanly using View -> In/Out or direct wheel/canvas fit;
  // OpenSpice stores view in zustand, or we can trigger Fit + Zoom In via real View menu!
  // Let's click Zoom to Fit first so everything is centered cleanly.
  const fitBtn = await rectOf(cdp, 'button[aria-label="Zoom to Fit (Ctrl+N)"]');
  await cdp.mouseClick(fitBtn.x, fitBtn.y);
  await cdp.rafWait(3);
  void minX; void minY; void maxX; void maxY; void pad;
}

async function main() {
  rmSync(SCENES_DIR, { recursive: true, force: true });
  mkdirSync(SCENES_DIR, { recursive: true });

  const { server, url } = await startStaticServer();
  console.log(`[capture] Serving dist/ at ${url}`);
  const cdp = await launchChrome({ width: VIEW_W, height: VIEW_H, scale: SCALE });

  try {
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.confirm = () => true; window.alert = () => {};`,
    });
    await cdp.goto(url);
    await cdp.rafWait(4);

    const allMeta = { width: VIEW_W, height: VIEW_H, scale: SCALE, scenes: {} };

    // =========================================================================
    // SETUP & SCENE 1: SCHEMATIC CAPTURE (Build Voltage Divider Live!)
    // Start with Voltage Divider example, delete R2 + its 2 wires + OUT alias,
    // zoom nicely so the circuit fills the canvas cleanly, then build R2 live!
    // =========================================================================
    console.log("[capture] Preparing Scene 1 (Schematic Capture)...");
    await openMenuAndClick(cdp, ".app > .menubar", "File", "Open Example: Voltage divider");
    await cdp.sleep(120);
    await cdp.rafWait(3);

    // Wait: let's inspect world coords of the Voltage divider example:
    // divider() translated by (+200, +200):
    // V1 at (200,300), R1 at (240,260)..(280,260), R2 at (320,260)..(320,300),
    // AGND at (200,360) and (320,360), OUT alias at (300,260).
    // Delete R2, wire (280,260)-(320,260), wire (320,300)-(320,360), and label OUT using real UI clicks + Del!
    const pR2 = await worldToScreen(cdp, 320, 280);
    await cdp.mouseClick(pR2.x, pR2.y);
    await cdp.pressKey("Delete");
    const pW1 = await worldToScreen(cdp, 295, 260);
    await cdp.mouseClick(pW1.x, pW1.y);
    await cdp.pressKey("Delete");
    const pW2 = await worldToScreen(cdp, 320, 330);
    await cdp.mouseClick(pW2.x, pW2.y);
    await cdp.pressKey("Delete");
    const pOut = await worldToScreen(cdp, 306, 256);
    await cdp.mouseClick(pOut.x, pOut.y);
    await cdp.pressKey("Delete");
    await cdp.mouseClick(80, 140); // deselect
    await openMenuAndClick(cdp, ".app > .menubar", "View", "Redraw");
    await cdp.rafWait(3);

    {
      const rec = new SceneRecorder(cdp, "scene1_schematic");
      rec.cx = 420;
      rec.cy = 340;
      await rec.snap("start");
      await rec.hold(0.65);

      // 1. Open Part Browser (Get New Part)
      const getPartBtn = await rectOf(cdp, 'button[aria-label="Get New Part (Ctrl+G)"]');
      await rec.click(getPartBtn.x, getPartBtn.y, { moveDur: 0.55, pauseAfter: 0.65 });

      // Highlight D1N4148 briefly to show live symbol preview in Part Browser, then select R
      const liDiode = await rectByText(cdp, ".dialog .listbox .li", "D1N4148", { exact: true });
      await rec.click(liDiode.x, liDiode.y, { moveDur: 0.42, pauseAfter: 0.55, sfx: "click_soft" });
      const liR = await rectByText(cdp, ".dialog .listbox .li", "R", { exact: true });
      await rec.click(liR.x, liR.y, { moveDur: 0.36, pauseAfter: 0.35, sfx: "click_soft" });
      const placeClose = await rectByText(cdp, ".dialog .dlg-buttons button", "Place & Close", { exact: true });
      await rec.click(placeClose.x, placeClose.y, { moveDur: 0.38, pauseAfter: 0.20 });

      // 2. Glide ghost resistor onto canvas -> Ctrl+R x3 (vertical, pin 1 at top) -> place R2 at (320, 260)
      const ptApproach = await worldToScreen(cdp, 300, 240);
      const ptPlaceR2 = await worldToScreen(cdp, 320, 260);
      await rec.moveTo(ptApproach.x, ptApproach.y, 0.55, { liveSteps: 10 });
      await rec.moveTo(ptPlaceR2.x, ptPlaceR2.y, 0.38, { liveSteps: 8 });
      // Rotate live with Ctrl+R (3x CCW = 270 deg so pin 1 is top, pin 2 bottom)
      await rec.pressKey("Ctrl+R", { sfx: "key_soft", pauseAfter: 0.16 });
      await rec.pressKey("Ctrl+R", { sfx: "key_soft", pauseAfter: 0.16 });
      await rec.pressKey("Ctrl+R", { sfx: "key", pauseAfter: 0.28 });
      // Click to place R2
      await rec.click(ptPlaceR2.x, ptPlaceR2.y, { moveDur: 0.0, sfx: "place", pauseAfter: 0.25 });
      await rec.pressKey("Escape", { sfx: "key_soft", pauseAfter: 0.25 });

      // 3. Double-click R2 -> Attributes dialog -> set VALUE = 3k (live SPICE validation!)
      const ptR2Mid = await worldToScreen(cdp, 320, 280);
      await rec.dblClick(ptR2Mid.x, ptR2Mid.y, { moveDur: 0.35, pauseAfter: 0.45 });
      const valInput = await rectOf(cdp, '.dialog table.attr .numfield input');
      await rec.click(valInput.x, valInput.y, { moveDur: 0.35, pauseAfter: 0.15, sfx: "click_soft" });
      await cdp.evalJs(`(() => { const el = document.querySelector('.dialog table.attr .numfield input'); if (el) { el.focus(); el.select(); } })()`);
      await cdp.pressKey("Backspace");
      await rec.snap("cleared");
      await rec.typeChars("3k", { perChar: 0.20, pauseAfter: 0.45 });
      const okBtn = await rectByText(cdp, ".dialog .dlg-buttons button", "OK", { exact: true });
      await rec.click(okBtn.x, okBtn.y, { moveDur: 0.36, pauseAfter: 0.35 });

      // 4. Orthogonal Wiring: R1:2 (280,260) -> R2:1 (320,260), and R2:2 (320,300) -> AGND (320,360)
      const wireBtn = await rectOf(cdp, 'button[aria-label="Draw Wire (Ctrl+W)"]');
      await rec.click(wireBtn.x, wireBtn.y, { moveDur: 0.48, pauseAfter: 0.20 });

      const pR1p2 = await worldToScreen(cdp, 280, 260);
      const pR2p1 = await worldToScreen(cdp, 320, 260);
      await rec.click(pR1p2.x, pR1p2.y, { moveDur: 0.45, sfx: "click_soft", pauseAfter: 0.15 });
      await rec.moveTo(pR2p1.x, pR2p1.y, 0.42, { liveSteps: 7 });
      await rec.click(pR2p1.x, pR2p1.y, { moveDur: 0.0, sfx: "wire", pauseAfter: 0.22 });

      const pR2p2 = await worldToScreen(cdp, 320, 300);
      const pGnd2 = await worldToScreen(cdp, 320, 360);
      await rec.click(pR2p2.x, pR2p2.y, { moveDur: 0.36, sfx: "click_soft", pauseAfter: 0.15 });
      await rec.moveTo(pGnd2.x, pGnd2.y, 0.46, { liveSteps: 7 });
      await rec.click(pGnd2.x, pGnd2.y, { moveDur: 0.0, sfx: "wire", pauseAfter: 0.25 });
      await rec.pressKey("Escape", { sfx: "key_soft", pauseAfter: 0.22 });

      // 5. Net Alias OUT on wire (300, 260)
      const aliasBtn = await rectOf(cdp, 'button[aria-label="Net Alias / Label"]');
      await rec.click(aliasBtn.x, aliasBtn.y, { moveDur: 0.45, pauseAfter: 0.20 });
      const pAlias = await worldToScreen(cdp, 300, 260);
      await rec.click(pAlias.x, pAlias.y, { moveDur: 0.45, pauseAfter: 0.25 });
      await rec.typeChars("OUT", { perChar: 0.16, pauseAfter: 0.35 });
      const okAlias = await rectByText(cdp, ".dialog .dlg-buttons button", "OK", { exact: true });
      await rec.click(okAlias.x, okAlias.y, { moveDur: 0.34, pauseAfter: 0.25 });
      await rec.pressKey("Escape", { sfx: null, pauseAfter: 0.70 });

      allMeta.scenes[rec.id] = rec.meta();
      console.log(`[capture] ${rec.id}: ${rec.t.toFixed(2)}s (${rec.frameIdx} frames)`);
    }

    // =========================================================================
    // SCENE 2: REAL NGSPICE-46 BIAS POINT (Simulate + V/I Display + Part Info)
    // Continues straight from the voltage divider we just built!
    // =========================================================================
    console.log("[capture] Recording Scene 2 (Bias Point Simulation)...");
    {
      const rec = new SceneRecorder(cdp, "scene2_bias");
      const ptStart = await worldToScreen(cdp, 300, 260);
      rec.cx = ptStart.x;
      rec.cy = ptStart.y;
      await rec.snap("start");
      await rec.hold(0.45);

      // 1. Click Simulate (F11) — runs real ngspice-46 WASM!
      const simBtn = await rectOf(cdp, 'button[aria-label="Simulate (F11)"]');
      await rec.click(simBtn.x, simBtn.y, { moveDur: 0.55, sfx: "click", pauseAfter: 0.10 });
      await rec.waitForSimComplete();
      await rec.hold(1.10);

      // 2. Click Bias Current Display (I) to show both 10V / 6V AND 2mA arrows
      const biasIBtn = await rectOf(cdp, 'button[aria-label="Enable Bias Current Display"]');
      await rec.click(biasIBtn.x, biasIBtn.y, { moveDur: 0.48, sfx: "click", pauseAfter: 1.20 });

      // 3. Right-click R2 -> Information... (shows exact V=6V, I=2mA, P=12mW!)
      const ptR2 = await worldToScreen(cdp, 320, 280);
      await rec.click(ptR2.x, ptR2.y, { button: "right", moveDur: 0.55, sfx: "click_soft", pauseAfter: 0.50 });
      const infoItem = await rectByText(cdp, ".ctxmenu .mitem", "Information...");
      await rec.click(infoItem.x, infoItem.y, { moveDur: 0.30, sfx: "click", pauseAfter: 3.10 });

      // Close Part Info cleanly for next scene setup
      await cdp.evalJs(`document.querySelector('.dialog .dlg-x, .dialog .dlg-buttons button.default')?.click()`);
      await cdp.rafWait(2);

      allMeta.scenes[rec.id] = rec.meta();
      console.log(`[capture] ${rec.id}: ${rec.t.toFixed(2)}s (${rec.frameIdx} frames)`);
    }

    // =========================================================================
    // SCENE 3: TRANSIENT ANALYSIS & PROBE (Underdamped RLC + Cursors + Measure)
    // =========================================================================
    console.log("[capture] Recording Scene 3 (Transient & Probe)...");
    await cdp.evalJs(`document.querySelector('.pt-btns button[title="Close"]')?.click()`);
    await openMenuAndClick(cdp, ".app > .menubar", "File", "Source-free series RLC with ICs, underdamped");
    await cdp.sleep(150);
    await cdp.rafWait(3);

    {
      const rec = new SceneRecorder(cdp, "scene3_transient");
      rec.cx = 560;
      rec.cy = 320;
      await rec.snap("start");
      await rec.hold(1.10);

      // 1. Click Simulate (F11)
      const simBtn = await rectOf(cdp, 'button[aria-label="Simulate (F11)"]');
      await rec.click(simBtn.x, simBtn.y, { moveDur: 0.55, pauseAfter: 0.10 });
      await rec.waitForSimComplete();
      // Fit schematic neatly inside upper split pane so the whole RLC circuit stays cleanly framed above Probe
      await cdp.evalJs(`document.querySelector('button[aria-label="Zoom to Fit (Ctrl+N)"]')?.click()`);
      await rec.snap("fit_upper");
      await rec.hold(1.40);

      // 2. Click Cursor button in Probe toolbar
      const cursorBtn = await rectByText(cdp, ".probe-toolbar button", "Cursor", { exact: true });
      await rec.click(cursorBtn.x, cursorBtn.y, { moveDur: 0.55, pauseAfter: 0.35 });

      // 3. Place A1 and A2 (right-click) for exact delta readout!
      const plotBox = await rectOf(cdp, ".probe-plot canvas");
      const px1 = plotBox.left + 70 + (plotBox.w - 86) * 0.14;
      const px2 = plotBox.left + 70 + (plotBox.w - 86) * 0.32;
      const pyMid = plotBox.top + plotBox.h * 0.45;
      await rec.click(px1, pyMid, { moveDur: 0.48, sfx: "click_soft", pauseAfter: 0.45 });
      await rec.click(px2, pyMid, { button: "right", moveDur: 0.52, sfx: "click_soft", pauseAfter: 0.90 });

      // 4. Probe Tools ▸ Cursor: Min -> Tools ▸ Label: Mark (at cursor A1)
      await recMenuClick(rec, ".probe-menubar", "Tools", "Cursor: Min", { moveDur: 0.48, pauseAfter: 0.55 });
      await recMenuClick(rec, ".probe-menubar", "Tools", "Label: Mark", { moveDur: 0.44, pauseAfter: 0.95 });

      // 5. Probe Trace ▸ Evaluate Measurement... (shows real Max, switch to RMS)
      await recMenuClick(rec, ".probe-menubar", "Trace", "Evaluate Measurement", { moveDur: 0.48, pauseAfter: 1.35 });
      await cdp.evalJs(`(() => {
        const sel = document.querySelector('.dialog select');
        if (sel) {
          const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
          setter.call(sel, 'RMS');
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`);
      rec.logSfx("click_soft", 0.35);
      await rec.snap("meas_rms");
      await rec.hold(1.65);

      // Clean close dialog
      await cdp.evalJs(`document.querySelector('.dialog .dlg-x, .dialog .dlg-buttons button.default')?.click()`);
      await cdp.rafWait(2);

      allMeta.scenes[rec.id] = rec.meta();
      console.log(`[capture] ${rec.id}: ${rec.t.toFixed(2)}s (${rec.frameIdx} frames)`);
    }

    // =========================================================================
    // SCENE 4: PARAMETRIC SWEEP & TIMED SWITCHES (Switched RL, 5 runs of Rh)
    // =========================================================================
    console.log("[capture] Recording Scene 4 (Parametric Sweep)...");
    await cdp.evalJs(`document.querySelector('.pt-btns button[title="Close"]')?.click()`);
    await cdp.rafWait(2);
    await openMenuAndClick(cdp, ".app > .menubar", "File", "Switched RL with parametric sweep");
    await cdp.sleep(150);
    await cdp.rafWait(3);

    {
      const rec = new SceneRecorder(cdp, "scene4_parametric");
      rec.cx = 560;
      rec.cy = 290;
      await rec.snap("start");
      await rec.hold(1.30);

      // 1. Open Setup Analysis -> Parametric... to show Rh list 1 10 50 100 220
      const setupBtn = await rectOf(cdp, 'button[aria-label="Setup Analysis"]');
      await rec.click(setupBtn.x, setupBtn.y, { moveDur: 0.50, pauseAfter: 0.55 });
      const paramBtn = await rectByText(cdp, ".dialog .as-row button", "Parametric...", { exact: true });
      await rec.click(paramBtn.x, paramBtn.y, { moveDur: 0.40, pauseAfter: 1.55 });
      const cancelBtn = await rectByText(cdp, ".dialog .dlg-buttons button", "Cancel", { exact: true });
      await rec.click(cancelBtn.x, cancelBtn.y, { moveDur: 0.38, pauseAfter: 0.25 });
      // Close Analysis Setup dialog cleanly if still open
      const hasClose = await cdp.evalJs(`!!document.querySelector('.dialog')`);
      if (hasClose) {
        const asClose = await rectByText(cdp, ".dialog button", "Close", { exact: true });
        await rec.click(asClose.x, asClose.y, { moveDur: 0.32, sfx: "click_soft", pauseAfter: 0.20 });
      }

      // 2. Click Simulate (F11) — runs all 5 real ngspice-46 sweeps!
      const simBtn = await rectOf(cdp, 'button[aria-label="Simulate (F11)"]');
      await rec.click(simBtn.x, simBtn.y, { moveDur: 0.45, pauseAfter: 0.10 });
      await rec.waitForSimComplete({ maxMs: 25000 });
      await cdp.evalJs(`document.querySelector('button[aria-label="Zoom to Fit (Ctrl+N)"]')?.click()`);
      await rec.snap("fit_upper");
      await rec.hold(1.65);

      // 3. Click 3rd parametric run symbol in legend (Rh=50) -> Trace ▸ Information -> Details >>
      const sym3 = await cdp.evalJs(`(() => {
        const syms = document.querySelectorAll('.probe-legend .lg-sym');
        const el = syms[2] || syms[0];
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      })()`);
      if (sym3) {
        await rec.click(sym3.x, sym3.y, { moveDur: 0.52, pauseAfter: 0.55 });
      }
      await recMenuClick(rec, ".probe-menubar", "Trace", "Information...", { moveDur: 0.48, pauseAfter: 1.05 });
      const detailsBtn = await rectByText(cdp, ".dialog .dlg-buttons button", "Details >>", { exact: true });
      await rec.click(detailsBtn.x, detailsBtn.y, { moveDur: 0.42, pauseAfter: 2.35 });

      await cdp.evalJs(`document.querySelector('.dialog .dlg-x, .dialog .dlg-buttons button.default')?.click()`);
      await cdp.rafWait(2);

      allMeta.scenes[rec.id] = rec.meta();
      console.log(`[capture] ${rec.id}: ${rec.t.toFixed(2)}s (${rec.frameIdx} frames)`);
    }

    // =========================================================================
    // SCENE 5: AC FREQUENCY SWEEP & BODE PLOT (RC Low-Pass fc = 159.15 Hz)
    // =========================================================================
    console.log("[capture] Recording Scene 5 (AC Frequency Response)...");
    await cdp.evalJs(`document.querySelector('.pt-btns button[title="Close"]')?.click()`);
    await cdp.rafWait(2);
    await openMenuAndClick(cdp, ".app > .menubar", "File", "RC low-pass (AC sweep)");
    await cdp.sleep(150);
    await cdp.rafWait(3);

    {
      const rec = new SceneRecorder(cdp, "scene5_ac");
      rec.cx = 560;
      rec.cy = 290;
      await rec.snap("start");
      await rec.hold(1.00);

      // 1. Click Simulate -> real AC sweep 1 Hz .. 100 kHz
      const simBtn = await rectOf(cdp, 'button[aria-label="Simulate (F11)"]');
      await rec.click(simBtn.x, simBtn.y, { moveDur: 0.50, pauseAfter: 0.10 });
      await rec.waitForSimComplete();
      await cdp.evalJs(`document.querySelector('button[aria-label="Zoom to Fit (Ctrl+N)"]')?.click()`);
      await rec.snap("fit_upper");
      await rec.hold(1.40);

      // 2. Enable Cursor and click right near fc = 159.15 Hz (log10(159.15)/5 = 0.4404 of plot width)
      const cursorBtn = await rectByText(cdp, ".probe-toolbar button", "Cursor", { exact: true });
      await rec.click(cursorBtn.x, cursorBtn.y, { moveDur: 0.50, pauseAfter: 0.30 });
      const plotBox = await rectOf(cdp, ".probe-plot canvas");
      const xFc = plotBox.left + 70 + (plotBox.w - 86) * (Math.log10(159.15) / 5.0);
      const yMid = plotBox.top + plotBox.h * 0.42;
      await rec.click(xFc, yMid, { moveDur: 0.55, sfx: "click_soft", pauseAfter: 1.65 });

      // 3. Switch AC mode dropdown to Phase (deg) to show -45 deg phase roll-off!
      const acSel = await rectOf(cdp, ".probe-toolbar select");
      await rec.moveTo(acSel.x, acSel.y, 0.50);
      await cdp.evalJs(`(() => {
        const sel = document.querySelector('.probe-toolbar select');
        if (sel) {
          const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
          setter.call(sel, 'phase');
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`);
      rec.logSfx("click", 0.45);
      await rec.snap("ac_phase");
      await rec.hold(0.45);
      // Place cursor at fc on phase plot too (~ -45 deg!)
      await rec.click(xFc, yMid, { moveDur: 0.48, sfx: "click_soft", pauseAfter: 2.25 });

      allMeta.scenes[rec.id] = rec.meta();
      console.log(`[capture] ${rec.id}: ${rec.t.toFixed(2)}s (${rec.frameIdx} frames)`);
    }

    // =========================================================================
    // SCENE 6: FULL SPICE NETLIST MODE (.TRAN + .MEAS + Syntax Highlighting)
    // =========================================================================
    console.log("[capture] Recording Scene 6 (SPICE Netlist Mode)...");
    // Keep Probe closed initially when switching to Netlist Mode for clean entrance
    await cdp.evalJs(`(() => {
      const btn = document.querySelector('.pt-btns button[title="Close"]');
      if (btn) btn.click();
    })()`);
    await cdp.rafWait(2);

    {
      const rec = new SceneRecorder(cdp, "scene6_netlist");
      rec.cx = 800;
      rec.cy = 240;
      await rec.snap("start");
      await rec.hold(0.55);

      // 1. Click "▤ Netlist Mode" button on toolbar!
      const modeBtn = await rectOf(cdp, "button.modebtn");
      await rec.click(modeBtn.x, modeBtn.y, { moveDur: 0.55, pauseAfter: 0.80 });

      // 2. Load "Example: RC charging (.TRAN)" (has .MEAS TRAN vtau FIND V(OUT) AT=0.1)
      await recMenuClick(rec, ".app > .menubar", "File", "Example: RC charging", { moveDur: 0.52, pauseAfter: 1.35 });

      // 3. Click Run Simulation (F11) — executes real ngspice-46 + .MEAS + Probe!
      const runBtn = await rectOf(cdp, 'button[aria-label="Run Simulation (F11)"]');
      await rec.click(runBtn.x, runBtn.y, { moveDur: 0.48, pauseAfter: 0.10 });
      await rec.waitForSimComplete();
      await rec.hold(2.20);

      // 4. Also show .STEP PARAM example quickly to prove multi-run .STEP works natively in Netlist Mode!
      await recMenuClick(rec, ".app > .menubar", "File", "Parameter sweep (.STEP PARAM)", { moveDur: 0.52, pauseAfter: 0.90 });
      const runBtn2 = await rectOf(cdp, 'button[aria-label="Run Simulation (F11)"]');
      await rec.click(runBtn2.x, runBtn2.y, { moveDur: 0.45, pauseAfter: 0.10 });
      await rec.waitForSimComplete();
      await rec.hold(2.60);

      allMeta.scenes[rec.id] = rec.meta();
      console.log(`[capture] ${rec.id}: ${rec.t.toFixed(2)}s (${rec.frameIdx} frames)`);
    }

    writeFileSync(path.join(WORK, "scenes-meta.json"), JSON.stringify(allMeta, null, 2));

    // Generate a 3x4 verification contact sheet across all 6 scenes so we can inspect visually right now!
    execFileSync(
      "python3",
      [
        "-c",
        `
import json, os
from pathlib import Path
from PIL import Image, ImageDraw

work = Path(${JSON.stringify(WORK)})
meta = json.loads((work / "scenes-meta.json").read_text())
picks = []
for sid, s in meta["scenes"].items():
    fr = s["frames"]
    if len(fr) >= 2:
        picks.append((f"{sid} (mid)", work / "scenes" / fr[len(fr)//2]["file"]))
        picks.append((f"{sid} (end)", work / "scenes" / fr[-1]["file"]))
tw, th = 600, 360
cols = 3
rows = (len(picks) + cols - 1) // cols
sheet = Image.new("RGB", (tw * cols, th * rows), (24, 28, 34))
draw = ImageDraw.Draw(sheet)
for i, (lbl, fp) in enumerate(picks):
    im = Image.open(fp).resize((tw, th), Image.Resampling.LANCZOS)
    x = (i % cols) * tw
    y = (i // cols) * th
    sheet.paste(im, (x, y))
    draw.rectangle([x+6, y+6, x+240, y+28], fill=(20, 26, 36))
    draw.text((x+12, y+11), lbl, fill=(248, 250, 252))
out = work / "capture-verify.jpg"
sheet.save(out, quality=90)
print("Saved capture verification sheet:", out)
`,
      ],
      { stdio: "inherit" },
    );
  } finally {
    await cdp.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
