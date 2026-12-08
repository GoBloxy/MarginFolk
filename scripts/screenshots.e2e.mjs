import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import path from "node:path";
import assert from "node:assert/strict";

export async function makeStudyPdf() {
  const pdf = await PDFDocument.create(),
    regular = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= 3; i++) {
    const page = pdf.addPage([600, 800]);
    page.drawText(
      i === 1 ? "How we learn together" : `Practice and reflection ${i}`,
      { x: 44, y: 738, size: 27, font: bold, color: rgb(0.12, 0.16, 0.24) },
    );
    page.drawText("A simple routine for focused study", {
      x: 44,
      y: 708,
      size: 14,
      font: regular,
      color: rgb(0.38, 0.4, 0.46),
    });
    page.drawLine({
      start: { x: 44, y: 690 },
      end: { x: 556, y: 690 },
      thickness: 2,
      color: rgb(0.48, 0.34, 0.8),
    });
    const sections = [
      [
        "Read with a question",
        "Mark one important idea and write a question.",
        "A short section is enough to start a useful discussion.",
      ],
      [
        "Explain it to a friend",
        "Use your own words before checking the source.",
        "Compare examples and ask what is still unclear.",
      ],
      [
        "Recall, then reflect",
        "Close the book and describe the idea from memory.",
        "Try a practice question, then revisit your notes.",
      ],
    ];
    sections.forEach(([title, a, b], n) => {
      const y = 642 - n * 126;
      page.drawText(`0${n + 1}`, {
        x: 44,
        y,
        size: 18,
        font: bold,
        color: rgb(0.48, 0.34, 0.8),
      });
      page.drawText(title, {
        x: 82,
        y,
        size: 19,
        font: bold,
        color: rgb(0.12, 0.16, 0.24),
      });
      page.drawText(a, {
        x: 82,
        y: y - 30,
        size: 15,
        font: regular,
        color: rgb(0.2, 0.24, 0.3),
      });
      page.drawText(b, {
        x: 82,
        y: y - 54,
        size: 14,
        font: regular,
        color: rgb(0.35, 0.38, 0.43),
      });
    });
    page.drawRectangle({
      x: 44,
      y: 128,
      width: 512,
      height: 100,
      color: rgb(0.95, 0.94, 0.99),
      borderColor: rgb(0.8, 0.76, 0.92),
      borderWidth: 1,
    });
    page.drawText("A question to keep in your margin", {
      x: 64,
      y: 198,
      size: 15,
      font: bold,
      color: rgb(0.36, 0.25, 0.62),
    });
    page.drawText("Why does this idea matter, and where could I use it?", {
      x: 64,
      y: 171,
      size: 15,
      font: regular,
      color: rgb(0.22, 0.25, 0.32),
    });
    page.drawText(
      `Marginfolk example document | Original sample content | Page ${i}`,
      { x: 44, y: 62, size: 10, font: regular, color: rgb(0.48, 0.49, 0.54) },
    );
  }
  return pdf.save();
}

export async function makeStudyBoard(page) {
  await page.evaluate(async () => {
    const ea = p.excalidraw().ea.getAPI();
    try {
      ea.style.fontFamily = 2;
      ea.style.fontSize = 30;
      ea.style.strokeColor = "#eee9ff";
      ea.addText(40, 40, "Native Markdown study drawing");
      const cards = [
        [
          "Read",
          "#a78bfa",
          "#28213d",
          "Read a short section.\nMark one key idea.\nWrite a question.",
        ],
        [
          "Discuss",
          "#f2b830",
          "#382f1c",
          "Explain it in your words.\nCompare notes.\nAsk a friend.",
        ],
        [
          "Recall",
          "#34d399",
          "#1d3530",
          "Close the book.\nRecall the main idea.\nTry a practice problem.",
        ],
      ];
      cards.forEach(([title, color, fill, body], i) => {
        const x = 40 + i * 270;
        ea.style.strokeColor = color;
        ea.style.backgroundColor = fill;
        ea.style.fillStyle = "solid";
        ea.style.strokeWidth = 2;
        ea.addRect(x, 150, 246, 226);
        ea.style.fontSize = 24;
        ea.addText(x + 20, 174, `${i + 1}. ${title}`);
        ea.style.fontSize = 18;
        ea.style.strokeColor = "#eee9ff";
        ea.addText(x + 20, 226, body);
      });
      ea.style.fontSize = 17;
      ea.style.strokeColor = "#b6b1c8";
      ea.addText(
        40,
        430,
        "One shared page. Independent notes. A conversation that helps it stick.",
      );
      const fp = await ea.create({
        filename: "Shared study plan",
        foldername: "Excalidraw",
        silent: true,
      });
      window.sharedPath = fp;
      await p.shareFile(app.vault.getAbstractFileByPath(fp));
      p.session.adapter.api.updateScene({
        appState: { viewBackgroundColor: "#16151e", theme: "dark" },
      });
    } finally {
      ea.destroy();
    }
  });
}

async function capture(page, run, name) {
  await page.bringToFront();
  for (const notice of await page
    .locator(".notice")
    .filter({ hasText: "compatibility mode" })
    .elementHandles())
    if (await notice.isVisible()) {
      await notice.click();
      await page.waitForFunction(
        (node) =>
          !node.isConnected || getComputedStyle(node).display === "none",
        notice,
      );
    }
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.screenshot({ path: path.join(run, name) });
}
async function zoom(page, value) {
  await page.evaluate((value) => p.session.adapter.view.zoomTo(value), value);
  await page.waitForFunction(
    (value) =>
      Math.abs(p.session.adapter.view.zoom - value) < 0.001 &&
      p.session.adapter.view.records[0]?.ready,
    value,
  );
}
async function thickness(page, value) {
  await page
    .getByRole("slider", { name: "Ink thickness", exact: true })
    .evaluate((input, value) => {
      input.value = String(value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
}

export async function captureBoard(page, host, run) {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.evaluate(() => app.workspace.leftSplit.collapse());
  await host.evaluate(() =>
    p.session.sendChat(
      "I marked the key idea. Shall we explain it to each other?",
    ),
  );
  await page.evaluate(() => {
    p.session.sendChat("Yes. I will take the first section.");
    const api = p.session.adapter.api;
    api.updateScene({ appState: { theme: "dark" } });
    const elements = api.getSceneElements(),
      state = api.getAppState();
    const minX = Math.min(...elements.map((e) => e.x)),
      minY = Math.min(...elements.map((e) => e.y)),
      maxX = Math.max(...elements.map((e) => e.x + (e.width || 0))),
      maxY = Math.max(...elements.map((e) => e.y + (e.height || 0)));
    const width = state.width || p.session.adapter.view.contentEl.clientWidth,
      height = state.height || p.session.adapter.view.contentEl.clientHeight;
    const value = Math.min(
      1,
      (width - 64) / (maxX - minX),
      (height - 100) / (maxY - minY),
    );
    api.updateScene({
      appState: {
        zoom: { value },
        scrollX: width / (2 * value) - (minX + maxX) / 2,
        scrollY: height / (2 * value) - (minY + maxY) / 2,
      },
    });
  });
  await page
    .getByText("I marked the key idea. Shall we explain it to each other?", {
      exact: true,
    })
    .waitFor();
  await capture(page, run, "05-shared-drawing-voice.png");
}

export async function capturePdfExamples(page, run) {
  await page.getByRole("button", { name: "Ink #f2b830", exact: true }).click();
  await page
    .getByRole("button", { name: "Highlighter (H)", exact: true })
    .click();
  let box = await page
    .locator('.pis-sheet[data-page="1"] .pis-paper')
    .boundingBox();
  await page.mouse.move(box.x + box.width * 0.14, box.y + box.height * 0.236);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.236, {
    steps: 18,
  });
  await page.mouse.up();
  await capture(page, run, "01-pdf-yellow.png");
  await page.evaluate(() => app.workspace.rightSplit.collapse());
  await page
    .getByRole("button", { name: "Dark reading mode", exact: true })
    .click();
  await zoom(page, 0.7);
  await capture(page, run, "02-pdf-dark.png");

  await page
    .getByRole("button", { name: "Original reading mode", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Select text (S)", exact: true })
    .click();
  await page.evaluate(() => {
    const theme = document.createElement("style");
    theme.id = "fixture-selection-theme";
    theme.textContent =
      ".theme-dark ::selection, .theme-light ::selection { background-color: #007899; color: #007899; }";
    document.head.appendChild(theme);
  });
  const text = page
    .locator('.pis-sheet[data-page="1"] .pis-text-layer span')
    .filter({ hasText: "Mark one important idea and write a question." })
    .first();
  await text.waitFor();
  box = await text.boundingBox();
  await page.mouse.move(box.x + 2, box.y + box.height * 0.55);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.55, {
    steps: 20,
  });
  await page.mouse.up();
  assert.match(
    await page.evaluate(() => getSelection().toString()),
    /Mark one/,
  );
  const selectionPaint = await text.evaluate((node) => {
    const style = getComputedStyle(node, "::selection");
    return { background: style.backgroundColor, color: style.color };
  });
  const canvasState = await page.evaluate(() => {
    const rec = p.session.adapter.view.records[0],
      canvas = rec.canvas;
    const pixels = canvas
      .getContext("2d")
      .getImageData(0, 0, canvas.width, canvas.height).data;
    let darkPixels = 0;
    for (let i = 0; i < pixels.length; i += 16)
      if (pixels[i] < 220 && pixels[i + 1] < 220 && pixels[i + 2] < 220)
        darkPixels++;
    return {
      darkPixels,
      width: canvas.width,
      height: canvas.height,
      ready: rec.ready,
      scale: rec.scale,
      renderScale: rec.renderScale,
      children: [...rec.paper.querySelectorAll("canvas")].map((c) => ({
        cls: c.className,
        w: c.width,
        h: c.height,
      })),
      style: getComputedStyle(canvas).visibility,
    };
  });
  console.log("Selection canvas", JSON.stringify(canvasState));
  assert.ok(
    canvasState.width > 100 && canvasState.height > 100,
    "Selection must preserve the rendered PDF canvas",
  );
  assert.ok(
    canvasState.darkPixels > 100,
    "The PDF underneath the selection must still contain rendered text",
  );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  assert.ok(
    await page
      .locator('.pis-root .pit-feedback a[data-feedback="bug"]')
      .count(),
  );
  assert.match(
    selectionPaint.background,
    /rgba\(.+, 0\.[0-9]+\)/,
    "PDF selection must stay translucent under a theme's opaque global selection rule",
  );
  assert.equal(
    selectionPaint.color,
    "rgba(0, 0, 0, 0)",
    "The invisible PDF text layer must stay transparent while selected",
  );
  await capture(page, run, "04-selectable-text.png");
  for (const mode of ["Dark", "Yellow"]) {
    await page
      .getByRole("button", { name: `${mode} reading mode`, exact: true })
      .click();
    assert.match(
      await page.evaluate(() => getSelection().toString()),
      /Mark one/,
    );
    const paint = await text.evaluate(
      (node) => getComputedStyle(node, "::selection").backgroundColor,
    );
    assert.match(paint, /rgba\(.+, 0\.[0-9]+\)/);
    await capture(page, run, `selection-${mode.toLowerCase()}.png`);
  }
  await page.evaluate(() =>
    document.getElementById("fixture-selection-theme").remove(),
  );
  await page.evaluate(() => getSelection().removeAllRanges());

  await page
    .getByRole("button", { name: "Dark reading mode", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Notes for page 1", exact: true })
    .click();
  await zoom(page, 0.9);
  await page.waitForFunction(() => p.session.adapter.view.records[0]?.noteInk);
  const notes = page.locator('.pis-sheet[data-page="1"] .pis-note-ink');
  await page.getByRole("button", { name: "Ink #ffffff", exact: true }).click();
  await thickness(page, 12);
  await page
    .getByRole("button", { name: "Text note (T)", exact: true })
    .click();
  await notes.click({ position: { x: 22, y: 35 } });
  await page
    .getByRole("textbox", { name: "Text note", exact: true })
    .fill("Key questions");
  await page.getByRole("button", { name: "Save note", exact: true }).click();
  await thickness(page, 6);
  await notes.click({ position: { x: 22, y: 95 } });
  await page
    .getByRole("textbox", { name: "Text note", exact: true })
    .fill(
      "What is the main idea?\nExplain it in your words.\nAsk a friend to challenge it.",
    );
  await page.getByRole("button", { name: "Save note", exact: true }).click();
  await page.getByRole("button", { name: "Ink #b076e8", exact: true }).click();
  await thickness(page, 3);
  await page.getByRole("button", { name: "Pen (P)", exact: true }).click();
  box = await notes.boundingBox();
  await page.mouse.move(box.x + 22, box.y + 190);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + 190, { steps: 16 });
  await page.mouse.up();
  await capture(page, run, "03-page-notes.png");
  assert.ok(
    await page.evaluate(
      () => p.session.adapter.view.store.items(1, "notes").length >= 3,
    ),
  );
}
