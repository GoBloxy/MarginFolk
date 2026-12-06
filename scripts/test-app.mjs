import { chromium } from "playwright";
import fs from "node:fs/promises";
import { watch } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
const root = path.resolve("."),
  run = path.join(root, "test-results", `app-${Date.now()}`);
const obsidian =
  process.env.OBSIDIAN_EXE ||
  (process.platform === "win32"
    ? path.join(process.env.LOCALAPPDATA, "Obsidian/Obsidian.exe")
    : null);
const appDir =
  process.env.OBSIDIAN_APP_DIR ||
  (process.platform === "win32"
    ? path.join(process.env.APPDATA, "obsidian")
    : null);
const exDir = process.env.EXCALIDRAW_PLUGIN_DIR;
if (!obsidian || !appDir || !exDir)
  throw Error(
    "Set OBSIDIAN_EXE, OBSIDIAN_APP_DIR, and EXCALIDRAW_PLUGIN_DIR to local program paths before running this integration test.",
  );
const asar = (await fs.readdir(appDir))
  .filter((n) => /^obsidian-.*\.asar$/.test(n))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  .at(-1);
const running = [];
const findings = [];
async function prepare(label) {
  const vault = path.join(run, `vault-${label}`),
    profile = path.join(run, `profile-${label}`),
    plugins = path.join(vault, ".obsidian/plugins");
  await fs.mkdir(plugins, { recursive: true });
  await fs.mkdir(profile, { recursive: true });
  await fs.cp(
    path.join(root, "dist/marginfolk"),
    path.join(plugins, "marginfolk"),
    { recursive: true },
  );
  await fs.mkdir(path.join(plugins, "obsidian-excalidraw-plugin"));
  for (const f of ["main.js", "manifest.json", "styles.css"])
    await fs.copyFile(
      path.join(exDir, f),
      path.join(plugins, "obsidian-excalidraw-plugin", f),
    );
  await fs.writeFile(
    path.join(plugins, "obsidian-excalidraw-plugin/data.json"),
    JSON.stringify({
      previousRelease: "2.29.0",
      showReleaseNotes: false,
      showNewVersionNotification: false,
      showSplashscreen: false,
    }),
  );
  await fs.writeFile(
    path.join(vault, ".obsidian/community-plugins.json"),
    JSON.stringify(["obsidian-excalidraw-plugin", "marginfolk"]),
  );
  await fs.writeFile(
    path.join(vault, ".obsidian/app.json"),
    JSON.stringify({ alwaysUpdateLinks: true, showReleaseNotes: false }),
  );
  await fs.writeFile(
    path.join(profile, "obsidian.json"),
    JSON.stringify({
      vaults: {
        [label === "host" ? "1a2b3c4d5e6f7890" : "2a2b3c4d5e6f7890"]: {
          path: vault,
          ts: Date.now(),
          open: true,
        },
      },
      updateDisabled: true,
    }),
  );
  await fs.copyFile(path.join(appDir, asar), path.join(profile, asar));
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++)
    pdf.addPage([600, 800]).drawText(`Together selectable PDF page ${i}`, {
      x: 50,
      y: 700,
      size: 22,
      font,
    });
  await fs.writeFile(path.join(vault, "Test.pdf"), await pdf.save());
  return { label, vault, profile };
}
async function launch(fixtures) {
  const profile = fixtures[0].profile;
  await fs.writeFile(
    path.join(profile, "obsidian.json"),
    JSON.stringify({
      vaults: Object.fromEntries(
        fixtures.map((f, i) => [
          `${i + 1}a2b3c4d5e6f7890`,
          { path: f.vault, ts: Date.now(), open: true },
        ]),
      ),
      updateDisabled: true,
    }),
  );
  const portFile = path.join(profile, "DevToolsActivePort");
  const ready = new Promise((resolve, reject) => {
    const watcher = watch(profile, (_event, name) => {
      if (name === "DevToolsActivePort") {
        watcher.close();
        clearTimeout(timer);
        resolve();
      }
    });
    const timer = setTimeout(() => {
      watcher.close();
      reject(Error("Isolated Obsidian did not start"));
    }, 30000);
  });
  const child = spawn(
    obsidian,
    [
      `--user-data-dir=${profile}`,
      "--remote-debugging-port=0",
      "--disable-gpu",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
    ],
    { windowsHide: true, stdio: "ignore" },
  );
  running.push({ child });
  await ready;
  const [port] = (await fs.readFile(portFile, "utf8")).split("\n");
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
    timeout: 15000,
  });
  running.at(-1).browser = browser;
  const context = browser.contexts()[0];
  for (const fixture of fixtures) {
    const { label } = fixture;
    let win;
    const deadline = Date.now() + 45000;
    while (!win && Date.now() < deadline) {
      for (const page of context.pages()) {
        if (
          page.url().includes("app://obsidian.md/") &&
          (await page
            .evaluate(() => window.app?.vault?.getName())
            .catch(() => null)) === `vault-${label}`
        ) {
          win = page;
          break;
        }
      }
      if (!win) await new Promise((r) => setTimeout(r, 150));
    }
    if (!win) throw Error(`No window for ${label}`);
    win.on("pageerror", (e) =>
      console.log(label, "APP ERROR", e.message.slice(0, 350)),
    );
    win.on("console", (m) => {
      if (m.type() === "error")
        console.log(label, "CONSOLE", m.text().slice(0, 350));
    });
    try {
      await win.waitForFunction(
        () => window.app?.workspace?.layoutReady,
        {},
        { timeout: 45000 },
      );
    } catch (error) {
      console.log(
        label,
        "WINDOWS",
        context.pages().map((p) => p.url()),
      );
      console.log(
        label,
        "BODY",
        (await win.locator("body").innerText()).slice(0, 1200),
      );
      await win.screenshot({
        path: path.join(run, `${label}-startup-error.png`),
      });
      throw error;
    }
    assert.equal(
      await win.evaluate(() => app.vault.getName()),
      `vault-${label}`,
    );
    await win.evaluate(() =>
      localStorage.setItem("enable-plugin-" + app.appId, "true"),
    );
    await win.reload();
    await win.waitForFunction(
      () =>
        window.app?.workspace?.layoutReady &&
        app.plugins.plugins["marginfolk"] &&
        app.plugins.plugins["obsidian-excalidraw-plugin"]?.ea?.getAPI,
      {},
      { timeout: 45000 },
    );
    await win.evaluate(async (label) => {
      window.p = app.plugins.plugins["marginfolk"];
      p.settings.togetherAutoResume = false;
      p.setName(label === "host" ? "Alex" : "Sam");
      await p.openTogether();
    }, label);
    await win.setViewportSize({ width: 1500, height: 1050 });
    for (let i = 0; i < 4; i++) {
      const close = win.locator(".modal-close-button").last();
      if (await close.isVisible().catch(() => false)) await close.click();
      else break;
    }
    fixture.win = win;
    console.log(label, "ready");
  }
  return fixtures;
}
try {
  const [host, guest] = await launch([
      await prepare("host"),
      await prepare("guest"),
    ]),
    h = host.win,
    g = guest.win;
  await h.evaluate(async () => {
    const ea = p.excalidraw().ea.getAPI();
    try {
      ea.style.fontFamily = 2;
      ea.addText(50, 50, "Native Markdown study drawing");
      const fp = await ea.create({
        filename: "Shared test",
        foldername: "Excalidraw",
        silent: true,
      });
      window.sharedPath = fp;
      await p.shareFile(app.vault.getAbstractFileByPath(fp));
    } finally {
      ea.destroy();
    }
  });
  assert.match(await h.evaluate(() => sharedPath), /\.md$/);
  const invite = await h.evaluate(() => p.session.getInvite("127.0.0.1"));
  await g.evaluate((text) => p.joinSession(text), invite);
  await g.waitForFunction(
    () =>
      p.session?.status === "connected" &&
      p.session.adapter?.view?.excalidrawAPI,
    {},
    { timeout: 45000 },
  );
  assert.ok(
    await g.evaluate(() =>
      p.session.adapter.api
        .getSceneElements()
        .some((e) => e.text === "Native Markdown study drawing"),
    ),
  );
  findings.push(
    "Native Excalidraw Markdown shared by host opens automatically on guest join.",
  );
  console.log("Native Markdown auto-open passed");
  // Draw a real scene change and check that the receiving editor sees it.
  await h.evaluate(() => {
    const a = p.session.adapter,
      e = a.api.getSceneElements().find((e) => e.type === "text");
    a.api.updateScene({
      elements: [
        {
          ...e,
          text: "Synchronized study drawing",
          originalText: "Synchronized study drawing",
          version: e.version + 1,
          versionNonce: 12345,
          updated: Date.now(),
        },
      ],
    });
  });
  await g.waitForFunction(() =>
    p.session.adapter.api
      .getSceneElements()
      .some((e) => e.text === "Synchronized study drawing"),
  );
  assert.equal(await g.evaluate(() => !!p.voice.stream), false); // no microphone acquired by room join
  assert.equal(await g.evaluate(() => p.voice.error || ""), "");
  for (const win of [h, g]) {
    for (let i = 0; i < 4; i++) {
      const close = win.locator(".modal-close-button").last();
      if (await close.isVisible().catch(() => false)) await close.click();
      else break;
    }
    await win.getByRole("button", { name: "Join voice", exact: true }).click();
  }
  for (const win of [h, g])
    await win.waitForFunction(
      () =>
        p.voice.joined &&
        p.voice.connections.size === 1 &&
        [...p.voice.connections.values()].every(
          (c) => c.pc.connectionState === "connected",
        ),
      {},
      { timeout: 30000 },
    );
  for (const win of [h, g])
    await win.waitForFunction(
      async () => {
        const c = [...p.voice.connections.values()][0];
        const stats = await c.pc.getStats();
        return [...stats.values()].some(
          (s) =>
            s.type === "inbound-rtp" &&
            s.kind === "audio" &&
            s.packetsReceived > 5,
        );
      },
      {},
      { timeout: 15000 },
    );
  findings.push(
    "Two actual Obsidian vault windows connect WebRTC audio and receive RTP packets using simulated microphones.",
  );
  console.log("Bidirectional WebRTC audio passed");
  await g.setViewportSize({ width: 1200, height: 800 });
  await g.evaluate(() => app.workspace.leftSplit.collapse());
  // Dismiss Excalidraw's expected raw-file compatibility notice through its UI.
  for (const notice of await g
    .locator(".notice")
    .filter({ hasText: "compatibility mode" })
    .all()) {
    if (await notice.isVisible()) {
      await notice.click();
      await notice.waitFor({ state: "hidden" });
    }
  }
  await g.screenshot({ path: path.join(run, "drawing-voice.png") });
  await g.getByRole("button", { name: "Mute microphone", exact: true }).click();
  assert.equal(
    await g.evaluate(() => p.voice.stream.getAudioTracks()[0].enabled),
    false,
  );
  await h.waitForFunction(() => [...p.session.peers.values()][0].voice.muted);
  await g
    .getByRole("button", { name: "Unmute microphone", exact: true })
    .click();
  await g.evaluate(() => {
    window.oldTrack = p.voice.stream.getAudioTracks()[0];
  });
  await g.getByRole("button", { name: "Leave voice", exact: true }).click();
  assert.equal(await g.evaluate(() => oldTrack.readyState), "ended");
  await h.waitForFunction(() => p.voice.connections.size === 0);
  await g.getByRole("button", { name: "Join voice", exact: true }).click();
  for (const win of [h, g])
    await win.waitForFunction(
      () =>
        [...p.voice.connections.values()][0]?.pc.connectionState ===
        "connected",
      {},
      { timeout: 30000 },
    );
  findings.push(
    "Microphone mute/unmute, leave cleanup, and voice rejoin work.",
  );
  const guestPath = await g.evaluate(() => p.session.adapter.file.path);
  await g.evaluate(async () => {
    await p.session.adapter.view.leaf.setViewState({ type: "empty" });
  });
  await g.waitForFunction(() => !p.session.adapter);
  assert.equal(await g.evaluate(() => p.session.status), "connected");
  await g.evaluate(() => p.session.channel.destroy());
  await g.waitForFunction(
    () =>
      p.session.status === "connected" && p.session.adapter?.view.excalidrawAPI,
    {},
    { timeout: 30000 },
  );
  assert.equal(await g.evaluate(() => p.session.adapter.file.path), guestPath);
  assert.equal(await g.evaluate(() => p.voice.joined), false);
  findings.push(
    "Closing a drawing retains the room; reconnect reopens the same local file and leaves the microphone off.",
  );
  // Join while a PDF is selected, exercising live download and reader initialization.
  await h.evaluate(() =>
    p.shareFile(app.vault.getAbstractFileByPath("Test.pdf")),
  );
  await g.evaluate((text) => p.joinSession(text), invite);
  await g.waitForFunction(
    () =>
      p.session.status === "connected" &&
      p.session.adapter?.kind === "pdf" &&
      p.session.adapter.view.records[0]?.ready,
    {},
    { timeout: 45000 },
  );
  assert.equal(
    await g.evaluate(() => p.session.adapter.view.records.length),
    3,
  );
  assert.ok(await g.locator(".pis-text-layer").first().textContent());
  await g
    .getByRole("button", { name: "Yellow reading mode", exact: true })
    .click();
  assert.equal(
    await g.locator(".pis-root").getAttribute("data-mode"),
    "yellow",
  );
  await g.getByRole("button", { name: "Pen (P)", exact: true }).click();
  const paper = g.locator('.pis-sheet[data-page="1"] .pis-paper');
  const b = await paper.boundingBox();
  await g.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.25);
  await g.mouse.down();
  await g.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.32, { steps: 12 });
  await g.mouse.up();
  await h.waitForFunction(
    () => p.session.adapter.view.store.items(1).length === 1,
  );
  findings.push(
    "PDF auto-download/open, selectable text layer, reading mode, and synchronized ink work.",
  );
  for (const notice of await g
    .locator(".notice")
    .filter({ hasText: "compatibility mode" })
    .all()) {
    if (await notice.isVisible()) {
      await notice.click();
      await notice.waitFor({ state: "hidden" });
    }
  }
  await g.screenshot({ path: path.join(run, "guest-pdf-and-room.png") });
  await h.evaluate(() => p.rotateInvite());
  await g.waitForFunction(() => p.session.status !== "connected");
  const newInvite = await h.evaluate(() => p.session.getInvite("127.0.0.1"));
  assert.notEqual(newInvite, invite);
  await g.evaluate((text) => p.joinSession(text), newInvite);
  await g.waitForFunction(() => p.session.status === "connected");
  findings.push(
    "Replacing the invite disconnects members; the new invite reconnects to the preserved room.",
  );
  for (const win of [h, g]) await win.evaluate(() => p.endSession());
  await fs.writeFile(
    path.join(run, "results.json"),
    JSON.stringify({ app: asar, findings }, null, 2),
  );
  console.log(JSON.stringify({ run, findings }, null, 2));
} finally {
  for (const r of running) {
    await r.browser?.close().catch(() => {});
    r.child.kill();
  }
}
