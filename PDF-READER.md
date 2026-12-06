# Marginfolk 1.2.0

An offline Obsidian desktop PDF reader with continuous scrolling, selectable text, pressure-sensitive ink, and a writing canvas attached to each page.

## Install or update

1. Extract the ZIP.
2. Copy the **pdf-ink-studio** folder into your vault's **.obsidian/plugins/** folder. If updating, replace the plugin's files inside the existing folder.
3. Restart Obsidian. Enable **Marginfolk** under **Settings > Community plugins** if necessary.
4. Right-click a PDF and choose **Open in Marginfolk**, or click the pen ribbon icon while a PDF is active.

On Windows you can run **Install-PDF-Ink.ps1** and enter the vault folder. It installs or updates the plugin and backs up old program files under **.obsidian/pdf-ink-backups/**. It preserves settings and annotations. The script does not change Restricted mode or enable plugins automatically.

The plugin needs no build tools, account, API key, internet connection, or additional runtime downloads.

## Read continuously

Scroll down through the document normally. The page number follows your position; use it to jump to a particular page. Only nearby pages are rendered, and distant render canvases are released, so long books can stay open.

The controls are in a **left sidebar**. The sidebar button beside the file name hides or shows it. Choose **Original**, **Dark**, or **Yellow** reading colors. These affect the view rather than the original PDF or the exported paper color. Dark mode also changes pictures/diagrams; ink keeps its chosen color.

**Select text (S)** lets you drag across existing PDF text and copy it with Ctrl/Cmd+C. This works on text-based PDFs; scanned images need OCR before their words become selectable. Switch to **Pan (V)** to drag the sheet around, or use the scrollbars/trackpad. **+ / -**, **Fit**, and Ctrl/Cmd+wheel change zoom.

Zoom now moves smoothly while you hold **Ctrl/Cmd and scroll**, use a **trackpad pinch**, drag the **zoom slider**, or click **+ / -**. Wheel/pinch zoom keeps the point under your cursor in place. Pages and annotations remain visible during the gesture, then sharpen when you pause. Small trackpad movements produce proportional zoom changes. **Ctrl/Cmd + Plus/Minus** also zooms; **Ctrl/Cmd + 0** returns to Fit. Zoom ranges from 35% to 400% of the fitted page width and respects the operating system's reduced-motion preference.

## Write with a mouse or tablet

- **Pen (P)** writes directly on the PDF or its notes canvas.
- **Laser pen (L)** shows a glowing pointer. Hold and drag for a temporary trail that fades after you release. It works on PDFs and page canvases without changing saved ink, undo history, or PDF exports. The Laser fade slider sets 0.5–3 seconds; Clear trail or switching tools removes it immediately. It uses the selected color, with a red fallback for neutral black/white ink.
- **Highlighter (H)** draws translucent marker strokes.
- **Text note (T)** adds typed text where you click. Click an existing text note in Text mode to edit it, or double-click it in Select/Pan mode.
- **Eraser (E)** removes whole strokes or text notes. A pen's eraser end or secondary/barrel button also temporarily erases when the driver sends standard pen events.
- Use the color swatches/custom picker and thickness slider for ink style.
- Undo/redo uses the toolbar or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z. History is shared by open views of the same PDF and lasts while it remains open, up to 150 actions.
- Escape cancels the current stroke and returns to Select text. Ctrl/Cmd+S saves immediately.

**Pen pressure** is enabled by default. Light pressure makes thin strokes and firm pressure makes thicker strokes. **Pressure response** adjusts the curve. The small pressure indicator shows the input reported by the tablet. The setting applies to Pen strokes; the highlighter has a consistent width, and ordinary mouse input uses a fixed width.

On Windows, enable **Use Windows Ink** in your Wacom application's pen settings for Obsidian so the driver can send pressure through Chromium's standard pen events. See [Wacom's pen-pressure troubleshooting](https://support.wacom.com/hc/en-us/articles/1500006343962-Why-is-my-pen-pressure-not-working) and [Windows Ink documentation](https://101.wacom.com/userhelp/en/PenDigitalInkWindows_Full.htm). This reader uses standard Pointer Events rather than the older Wintab API. If the driver sends mouse events instead of pen events, drawing works at a fixed width and the pressure indicator stays at “Pen ready.”

Choose **Pen** to write with a stylus, **Select text** to select PDF text with your mouse or pen, and **Pan** to move the workspace. Finger input is ignored during ink gestures for palm rejection. Enable **Finger drawing** if you want to draw with touch; Select/Pan allows normal touch scrolling.

Tablet pressure has been verified with simulated pen events and rendered-pixel measurements. Physical Wacom hardware needs to be checked on your device.

## Open a canvas for a particular page

Click **Page notes** above that page, or use **Page notes** in the left sidebar for the current page. The **N** shortcut toggles the current page's canvas.

A dotted writing area opens beside the PDF. It belongs to that page and uses the same Pen, Text note, Highlighter, and Eraser tools. **More right** and **More below** add space without moving existing notes. You can pan/scroll horizontally and zoom out to see a larger workspace. The PDF page keeps its original dimensions while the attached writing space grows.

Each page has independent notes. Hiding a canvas preserves its contents; reopen it with Page notes. Canvas growth is undoable. Growth is bounded to 12,000 by 24,000 document units to avoid browser size limits.

## Save and export

The original PDF is preserved. Editable ink and page canvases autosave beside it in **Your file.pdf.pdf-ink.json**. Keep the PDF and this JSON together when copying, backing up, or syncing. The status at the bottom of the left sidebar shows when saving is complete.

Version 1.0 annotation files open automatically and keep their original coordinates. The file is upgraded to format version 2 when you next save changes. Version 1.0 cannot read the new pressure/canvas format.

**Export PDF** writes **Your file - annotated.pdf** beside the original. Existing output files are preserved by adding a number. Pages with notes become wider/taller PDF sheets containing the original page and the attached notes area. An open empty canvas is also included. A hidden canvas with content is still exported. Pages without a canvas retain their original paper dimensions.

Original PDF text remains native selectable text, including on expanded pages. Ink and typed annotations are flattened image overlays, rather than native editable PDF annotation objects. Their editable originals remain in the JSON sidecar. Export does not apply Dark/Yellow display colors. For export onto light paper, choose ink colors that remain visible on white.

If another app/device edits the JSON while you have unsaved changes, saving pauses to preserve both versions. **Export recovery JSON** copies your in-memory work to a new file; close and reopen the PDF after resolving the conflict. Unsupported or malformed sidecars are not automatically replaced. Rename PDFs/folders inside Obsidian to move sidecars along; when renaming outside Obsidian, rename the sidecar too.

## Compatibility

Obsidian desktop 1.8.7 or newer with its bundled PDF.js renderer; tested in 1.15.0. This release is desktop-only. Password-protected PDFs, OCR, PDF form editing, and native PDF links are not implemented. Interactive forms/signatures and existing PDF annotation widgets are not guaranteed to retain their behavior on expanded exported pages. Finish saving and close the reader before externally replacing a source PDF.

## Source and verification

Development: **npm ci --ignore-scripts**, **npm run build**, **npm test**. Runtime PDF-LIB dependencies are bundled in main.js; Obsidian supplies its own API and PDF.js.

The automated Obsidian verification covers continuous wheel scrolling, actual text selection, bounded rendering on long documents, mouse ink, simulated pen-pressure width changes, old annotation migration, per-page notes and growth, zoom, saving/reopening, expanded rotated/cropped PDF exports, and selectable original text after export.

Laser checks cover visible pointer/trail pixels, fade to transparency, PDF and notes-canvas input, tool cleanup, keyboard shortcuts, and unchanged annotation data, undo history, and saved sidecars. The source project also includes ROADMAP.md and CHANGELOG.md.
