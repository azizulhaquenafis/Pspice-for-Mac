// Minimal zero-dependency Chrome DevTools Protocol (CDP) controller for Node 20+.
// Launches Google Chrome in headless mode with Metal ANGLE GPU acceleration.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const KEY_DEFS = {
  Escape: { key: "Escape", code: "Escape", vk: 27 },
  Enter: { key: "Enter", code: "Enter", vk: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", vk: 9 },
  Backspace: { key: "Backspace", code: "Backspace", vk: 8 },
  Delete: { key: "Delete", code: "Delete", vk: 46 },
  F11: { key: "F11", code: "F11", vk: 122 },
  F12: { key: "F12", code: "F12", vk: 123 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", vk: 40 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", vk: 38 },
};

export async function launchChrome({ width = 1200, height = 720, scale = 2 } = {}) {
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), "openspice-cdp-"));
  const proc = spawn(
    CHROME_BIN,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-sync",
      "--mute-audio",
      "--use-gl=angle",
      "--use-angle=metal",
      `--window-size=${width},${height}`,
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const browserWsUrl = await new Promise((resolve, reject) => {
    let stderr = "";
    const timer = setTimeout(() => reject(new Error("Chrome launch timed out:\n" + stderr.slice(-800))), 15000);
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}):\n${stderr.slice(-800)}`));
    });
  });

  const port = new URL(browserWsUrl).port;
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
  const pageTarget = targets.find((t) => t.type === "page") ?? targets[0];
  if (!pageTarget?.webSocketDebuggerUrl) {
    throw new Error("Could not find page WebSocket target");
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", (e) => reject(new Error("CDP WebSocket error: " + e.message)), { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
      else resolve(msg.result);
    } else if (msg.method && listeners.has(msg.method)) {
      for (const fn of listeners.get(msg.method)) fn(msg.params);
    }
  });

  function send(method, params = {}, timeoutMs = 15000) {
    const id = nextId++;
    const t0 = Date.now();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout (${timeoutMs}ms) on ${method}`));
      }, timeoutMs);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          const dt = Date.now() - t0;
          if (dt > 400) process.stderr.write(`[cdp slow] ${method} ${params?.type || ""} took ${dt}ms\n`);
          resolve(v);
        },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  function on(method, fn) {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  }

  await send("Page.enable");
  await send("Runtime.enable");
  await send("DOM.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: scale,
    mobile: false,
  });

  on("Runtime.exceptionThrown", (p) => {
    const txt = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "";
    console.error("[pageerror]", txt);
  });

  async function goto(url) {
    const loaded = new Promise((resolve) => {
      const handler = () => resolve();
      on("Page.loadEventFired", handler);
    });
    await send("Page.navigate", { url });
    await loaded;
    await rafWait(3);
  }

  async function evalJs(expr) {
    const res = await send("Runtime.evaluate", {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error("evalJs exception: " + (res.exceptionDetails.exception?.description || res.exceptionDetails.text));
    }
    return res.result?.value;
  }

  async function rafWait(n = 2) {
    await sleep(Math.max(25, n * 18));
    await evalJs(`(() => { void document.body.offsetHeight; return true; })()`);
  }

  async function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function screenshot(format = "png", quality = 94) {
    const params = format === "jpeg"
      ? { format: "jpeg", quality, optimizeForSpeed: true }
      : { format: "png", optimizeForSpeed: true };
    const { data } = await send("Page.captureScreenshot", params);
    return Buffer.from(data, "base64");
  }

  let lastMouseX = -9999;
  let lastMouseY = -9999;

  async function mouseMove(x, y, buttons = 0) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (rx === lastMouseX && ry === lastMouseY && buttons === 0) return;
    lastMouseX = rx;
    lastMouseY = ry;
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: rx,
      y: ry,
      buttons,
    });
  }

  async function mouseClick(x, y, { button = "left", clickCount = 1 } = {}) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const buttons = button === "right" ? 2 : 1;
    await mouseMove(rx, ry, 0);
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: rx,
      y: ry,
      button,
      buttons,
      clickCount,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: rx,
      y: ry,
      button,
      buttons: 0,
      clickCount,
    });
  }

  async function mouseDblClick(x, y) {
    await mouseClick(x, y, { clickCount: 1 });
    await sleep(30);
    await mouseClick(x, y, { clickCount: 2 });
  }

  async function pressKey(keySpec) {
    // Dispatch shortcut keys directly via DOM KeyboardEvent to avoid a macOS Chrome
    // headless bug where CDP Ctrl+key + Escape stalls subsequent mouseMoved ACKs by 5s.
    if (keySpec === "Escape" || keySpec === "Delete" || keySpec === "F11" || keySpec === "F12" || keySpec.startsWith("Ctrl+")) {
      const ctrlKey = keySpec.startsWith("Ctrl+");
      const key = ctrlKey ? keySpec.slice(5).toLowerCase() : keySpec;
      const code = KEY_DEFS[key]?.code ?? (/^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key);
      await evalJs(`(() => {
        const tgt = document.activeElement && document.activeElement !== document.body ? document.activeElement : window;
        tgt.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, code: ${JSON.stringify(code)}, ctrlKey: ${ctrlKey}, bubbles: true, cancelable: true }));
        tgt.dispatchEvent(new KeyboardEvent("keyup", { key: ${JSON.stringify(key)}, code: ${JSON.stringify(code)}, ctrlKey: ${ctrlKey}, bubbles: true, cancelable: true }));
      })()`);
      return;
    }
    let modifiers = 0;
    let keyName = keySpec;
    if (keySpec.startsWith("Shift+")) {
      modifiers |= 8;
      keyName = keySpec.slice(6);
    }
    const def = KEY_DEFS[keyName] ?? {
      key: keyName,
      code: /^[A-Za-z]$/.test(keyName) ? `Key${keyName.toUpperCase()}` : /^[0-9]$/.test(keyName) ? `Digit${keyName}` : keyName,
      vk: keyName.length === 1 ? keyName.toUpperCase().charCodeAt(0) : 0,
      text: modifiers === 0 && keyName.length === 1 ? keyName : undefined,
    };

    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: def.key,
      code: def.code,
      windowsVirtualKeyCode: def.vk,
      nativeVirtualKeyCode: def.vk,
      modifiers,
      text: def.text,
      unmodifiedText: def.text,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: def.key,
      code: def.code,
      windowsVirtualKeyCode: def.vk,
      nativeVirtualKeyCode: def.vk,
      modifiers,
    });
  }

  async function insertText(text) {
    await send("Input.insertText", { text });
  }

  async function close() {
    try { ws.close(); } catch {}
    try { proc.kill("SIGTERM"); } catch {}
    await sleep(150);
    try { proc.kill("SIGKILL"); } catch {}
    try { rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }

  return {
    send,
    on,
    goto,
    evalJs,
    rafWait,
    sleep,
    screenshot,
    mouseMove,
    mouseClick,
    mouseDblClick,
    pressKey,
    insertText,
    close,
  };
}
