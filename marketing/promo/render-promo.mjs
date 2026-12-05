// Renders the 1920x1080 @ 60fps OpenSpice promo video using headless Chrome CDP
// + studio.html piped directly into ffmpeg (H.264 High, +faststart).
import http from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchChrome } from "./cdp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(__dirname, "_work");
const SCENES_DIR = path.join(WORK, "scenes");
const PREVIEW_DIR = path.join(WORK, "previews");
mkdirSync(PREVIEW_DIR, { recursive: true });

const FPS = 60;

const CHAPTERS = [
  {
    sceneId: "scene1_schematic",
    num: "01",
    tag: "SCHEMATIC CAPTURE",
    title: "Place parts, rotate & wire on the grid",
    detail: "Live ghost preview · Snap wires · SPICE unit check",
  },
  {
    sceneId: "scene2_bias",
    num: "02",
    tag: "REAL NGSPICE-46 ENGINE",
    title: "Instant DC bias voltages, currents & power",
    detail: "Runs locally in WebAssembly · Zero backend",
  },
  {
    sceneId: "scene3_transient",
    num: "03",
    tag: "TRANSIENT & PROBE",
    title: "Underdamped RLC waveforms, cursors & measurements",
    detail: "A1/A2 deltas · Peak/Min snap · Goal functions",
  },
  {
    sceneId: "scene4_parametric",
    num: "04",
    tag: "PARAMETRIC SWEEP",
    title: "Timed switches, {expressions} & multi-run Probe",
    detail: "5 stepped Rh runs · PSpice run symbols & details",
  },
  {
    sceneId: "scene5_ac",
    num: "05",
    tag: "AC FREQUENCY RESPONSE",
    title: "Log-frequency Bode plots: magnitude & phase",
    detail: "RC low-pass fc = 159.15 Hz · −45° verified",
  },
  {
    sceneId: "scene6_netlist",
    num: "06",
    tag: "SPICE NETLIST MODE",
    title: "Write .cir decks with .MEAS & .STEP sweeps",
    detail: "Syntax highlighting · Live .MEAS & Bias output",
  },
];

function buildManifest(scenesMeta) {
  const acts = [];
  let cursor = 0;

  // Act 1: Intro
  const introDur = 5.0;
  acts.push({ kind: "intro", start: cursor, end: cursor + introDur, dur: introDur });
  cursor += introDur;

  const liveStart = cursor;
  for (const ch of CHAPTERS) {
    const sm = scenesMeta.scenes[ch.sceneId];
    if (!sm) throw new Error(`Missing captured scene: ${ch.sceneId}`);
    const dur = sm.durationSec;
    acts.push({ kind: "scene", ...ch, start: Number(cursor.toFixed(4)), end: Number((cursor + dur).toFixed(4)), dur });
    cursor += dur;
  }
  const liveEnd = cursor;

  // Act 8: Capability Summary + Quiet Outro
  const outroDur = 9.0;
  acts.push({ kind: "outro", start: Number(cursor.toFixed(4)), end: Number((cursor + outroDur).toFixed(4)), dur: outroDur });
  cursor += outroDur;

  const durationSec = Number(cursor.toFixed(4));

  // Build calm, strictly Halal SFX timeline synced 1:1 to real captured actions
  const cues = [
    { t: 0.08, kind: "silk_open", gain: 0.24 },
  ];
  for (let i = 1; i < acts.length; i++) {
    cues.push({
      t: Number(Math.max(0, acts[i].start - 0.22).toFixed(4)),
      kind: "silk_transition",
      panDir: i % 2 === 1 ? 1 : -1,
      gain: 0.20,
    });
  }
  // Subtle transition inside Act 8 from Capability Grid -> Closing Mark
  cues.push({
    t: Number((liveEnd + 5.0).toFixed(4)),
    kind: "silk_transition",
    panDir: 1,
    gain: 0.18,
  });

  const uiEvents = [];
  for (const act of acts) {
    if (act.kind !== "scene") continue;
    const sm = scenesMeta.scenes[act.sceneId];
    for (const ev of sm.sfx || []) {
      const gt = Number((act.start + ev.t).toFixed(4));
      // Keep quiet buffer away from chapter transition air glides
      if (ev.t >= 0.28 && ev.t <= act.dur - 0.30) {
        uiEvents.push({ t: gt, kind: ev.kind, gain: ev.gain ?? 0.45, scene: act.sceneId });
      }
    }
  }

  writeFileSync(
    path.join(WORK, "timeline.json"),
    JSON.stringify({ durationSec, fps: FPS, cues, uiEvents }, null, 2),
  );

  return {
    width: scenesMeta.width,
    height: scenesMeta.height,
    durationSec,
    liveStart,
    liveEnd,
    acts,
    scenes: scenesMeta.scenes,
  };
}

async function main() {
  const mode = process.argv[2] || "preview";
  const scenesMeta = JSON.parse(readFileSync(path.join(WORK, "scenes-meta.json"), "utf8"));
  const manifest = buildManifest(scenesMeta);
  const totalFrames = Math.round(manifest.durationSec * FPS);
  console.log(`[promo] Mode=${mode}, duration=${manifest.durationSec.toFixed(2)}s, frames=${totalFrames}`);

  const fontMap = {
    "/fonts/SFNS.ttf": "/System/Library/Fonts/SFNS.ttf",
    "/fonts/SFNSMono.ttf": "/System/Library/Fonts/SFNSMono.ttf",
  };

  let ffmpeg = null;
  let receivedFrames = 0;
  const videoOut = path.join(WORK, "video-silent.mp4");

  if (mode === "full") {
    ffmpeg = spawn(
      "ffmpeg",
      [
        "-y",
        "-loglevel",
        "error",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-framerate",
        String(FPS),
        "-i",
        "-",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "15",
        "-pix_fmt",
        "yuv420p",
        "-r",
        String(FPS),
        "-movflags",
        "+faststart",
        videoOut,
      ],
      { stdio: ["pipe", "inherit", "inherit"] },
    );
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "POST" && url.pathname === "/frame") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const buf = Buffer.concat(chunks);
        receivedFrames++;
        if (receivedFrames % 500 === 0 || receivedFrames === totalFrames) {
          console.log(`[render] ${receivedFrames}/${totalFrames} frames (${((receivedFrames / totalFrames) * 100).toFixed(0)}%)`);
        }
        const ok = ffmpeg.stdin.write(buf);
        if (ok) {
          res.writeHead(200);
          res.end("ok");
        } else {
          ffmpeg.stdin.once("drain", () => {
            res.writeHead(200);
            res.end("ok");
          });
        }
      });
      return;
    }

    if (url.pathname === "/" || url.pathname === "/studio.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(readFileSync(path.join(__dirname, "studio.html")));
      return;
    }
    if (fontMap[url.pathname] && existsSync(fontMap[url.pathname])) {
      res.writeHead(200, { "Content-Type": "font/ttf" });
      res.end(readFileSync(fontMap[url.pathname]));
      return;
    }
    if (url.pathname.startsWith("/scenes/")) {
      const rel = url.pathname.slice(8);
      const fp = path.join(SCENES_DIR, rel);
      if (existsSync(fp)) {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(readFileSync(fp));
        return;
      }
    }
    res.writeHead(404);
    res.end("not found");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const cdp = await launchChrome({ width: 1920, height: 1080, scale: 1 });

  try {
    await cdp.goto(baseUrl);
    await cdp.evalJs(`window.__INIT_STUDIO__(${JSON.stringify(manifest)})`);

    if (mode === "preview") {
      // 16 representative frames covering Intro, every live chapter (early + climax), Summary Grid, and Outro
      const a = manifest.acts;
      const sampleTimes = [
        2.5,
        a[1].start + 2.2, a[1].start + 8.5, a[1].start + 13.0,
        a[2].start + 2.8, a[2].start + 6.5,
        a[3].start + 3.0, a[3].start + 12.2,
        a[4].start + 3.0, a[4].start + 11.8,
        a[5].start + 4.5, a[5].start + 8.5,
        a[6].start + 5.2, a[6].start + 11.0,
        a[7].start + 2.8, a[7].start + 6.8,
      ];
      for (let i = 0; i < sampleTimes.length; i++) {
        const f = Math.min(totalFrames - 1, Math.round(sampleTimes[i] * FPS));
        const dataUrl = await cdp.evalJs(`window.__RENDER_SINGLE__(${f})`);
        const b64 = String(dataUrl).split(",")[1];
        writeFileSync(path.join(PREVIEW_DIR, `s${String(i + 1).padStart(2, "0")}.jpg`), Buffer.from(b64, "base64"));
      }
      execFileSync(
        "python3",
        [
          "-c",
          `
import os
from PIL import Image, ImageDraw
pdir = ${JSON.stringify(PREVIEW_DIR)}
times = ${JSON.stringify(sampleTimes)}
tw, th = 480, 270
sheet = Image.new("RGB", (tw * 4, th * 4), (24, 28, 34))
draw = ImageDraw.Draw(sheet)
for i, ts in enumerate(times):
    im = Image.open(os.path.join(pdir, f"s{i+1:02d}.jpg")).resize((tw, th), Image.Resampling.LANCZOS)
    x = (i % 4) * tw
    y = (i // 4) * th
    sheet.paste(im, (x, y))
    draw.rectangle([x+6, y+6, x+98, y+28], fill=(15, 23, 42))
    draw.text((x+12, y+11), f"t={ts:.1f}s", fill=(248, 250, 252))
out = os.path.join(${JSON.stringify(WORK)}, "promo-preview-sheet.jpg")
sheet.save(out, quality=92)
print("Saved preview sheet:", out)
`,
        ],
        { stdio: "inherit" },
      );
    } else {
      const t0 = Date.now();
      const chunk = 240;
      for (let f = 0; f < totalFrames; f += chunk) {
        const end = Math.min(totalFrames, f + chunk);
        await cdp.evalJs(`window.__RENDER_AND_UPLOAD__(${f}, ${end})`);
      }
      ffmpeg.stdin.end();
      await new Promise((resolve, reject) => {
        ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`))));
      });
      console.log(`[done] Rendered ${totalFrames} frames (1080p60) in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${videoOut}`);
    }
  } finally {
    await cdp.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
