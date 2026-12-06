import {
  PDFDocument,
  PDFName,
  degrees,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  drawObject,
  rgb,
} from "pdf-lib";
import { paintAnnotations, overlayMatrix } from "./model.js";

function imageCanvas(
  doc,
  items,
  width,
  height,
  space = { width: 1, height: 1 },
) {
  const ratio = Math.min(2.5, Math.sqrt(12000000 / (width * height)));
  const canvas = doc.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width * ratio));
  canvas.height = Math.max(1, Math.ceil(height * ratio));
  paintAnnotations(
    canvas.getContext("2d"),
    items,
    canvas.width,
    canvas.height,
    space,
  );
  return canvas;
}
async function overlay(pdf, target, canvas, matrix) {
  const image = await pdf.embedPng(canvas.toDataURL("image/png"));
  const name = target.node.newXObject("PdfInkOverlay", image.ref);
  target.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...matrix),
    drawObject(name),
    popGraphicsState(),
  );
  canvas.width = canvas.height = 1;
}

export async function makeAnnotatedPdf(
  bytes,
  renderer,
  snapshot,
  doc,
  progress,
) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const numbers = [
    ...new Set([
      ...Object.keys(snapshot.pages),
      ...Object.keys(snapshot.notes || {}),
    ]),
  ]
    .map(Number)
    .sort((a, b) => a - b);
  for (const number of numbers) {
    const items = snapshot.pages[number] || [],
      notes = snapshot.notes?.[number];
    const expanded = notes && (notes.open || notes.items.length);
    if (!items.length && !expanded) continue;
    const index = number - 1;
    if (index >= pdf.getPageCount())
      throw Error(
        "The PDF page count changed. Export recovery JSON and reopen the source PDF.",
      );
    progress(`Exporting page ${number}…`);
    const sourcePage = await renderer.getPage(number),
      viewport = sourcePage.getViewport({ scale: 1 });
    const target = pdf.getPage(index);
    if (expanded) {
      const width = viewport.width + notes.width,
        height = Math.max(viewport.height, notes.height);
      const [left, bottom, right, top] = sourcePage.view;
      // Embed the original content before replacing its stream. Text stays native
      // PDF text, while its rotation/crop is normalized to the expanded sheet.
      const original = await pdf.embedPage(
        target,
        { left, bottom, right, top },
        [1, 0, 0, 1, 0, 0],
      );
      await original.embed();
      target.node.set(PDFName.of("Contents"), pdf.context.obj([]));
      target.setRotation(degrees(0));
      target.setMediaBox(0, 0, width, height);
      target.setCropBox(0, 0, width, height);
      const name = target.node.newXObject("PdfInkOriginal", original.ref);
      const [a, b, c, d, e, f] = viewport.transform;
      target.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(a, -b, c, -d, e, height - f),
        drawObject(name),
        popGraphicsState(),
      );
      target.drawRectangle({
        x: viewport.width,
        y: 0,
        width: notes.width,
        height,
        color: rgb(1, 0.995, 0.98),
      });
      if (items.length)
        await overlay(
          pdf,
          target,
          imageCanvas(doc, items, viewport.width, viewport.height),
          [viewport.width, 0, 0, viewport.height, 0, height - viewport.height],
        );
      if (notes.items.length)
        await overlay(
          pdf,
          target,
          imageCanvas(doc, notes.items, notes.width, notes.height, notes),
          [
            notes.width,
            0,
            0,
            notes.height,
            viewport.width,
            height - notes.height,
          ],
        );
    } else if (items.length)
      await overlay(
        pdf,
        target,
        imageCanvas(doc, items, viewport.width, viewport.height),
        overlayMatrix(viewport),
      );
  }
  return pdf.save();
}
