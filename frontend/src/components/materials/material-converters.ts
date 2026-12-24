const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

export function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildViewerHtmlDocument(bodyHtml: string, title: string, zoom: number): string {
  const fontSizePx = Math.round(16 * zoom);
  const pageMaxWidthPx = Math.round(920 * zoom);
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtmlText(title)}</title>
    <style>
      :root { color-scheme: light; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        padding: 24px 16px;
        background: #f5f5f5;
        color: #1f2937;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-size: ${fontSizePx}px;
        line-height: 1.6;
      }
      .doc-page {
        max-width: ${pageMaxWidthPx}px;
        margin: 0 auto;
        padding: 32px 36px;
        background: #ffffff;
        border-radius: 6px;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
        overflow-wrap: anywhere;
      }
      h1, h2, h3, h4, h5, h6 {
        margin: 1.1em 0 0.5em;
        line-height: 1.3;
        color: #111827;
      }
      h1:first-child, h2:first-child, h3:first-child, p:first-child { margin-top: 0; }
      p { margin: 0 0 0.85em; }
      ul, ol { margin: 0 0 0.85em; padding-left: 1.5em; }
      li { margin-bottom: 0.25em; }
      table {
        width: 100%;
        border-collapse: collapse;
        margin: 1em 0;
        font-size: 0.92em;
      }
      th, td {
        border: 1px solid #d1d5db;
        padding: 6px 10px;
        text-align: left;
        vertical-align: top;
      }
      th { background: #f9fafb; font-weight: 600; }
      img { max-width: 100%; height: auto; }
      blockquote {
        margin: 1em 0;
        padding: 0.5em 1em;
        border-left: 4px solid #d1d5db;
        color: #4b5563;
      }
      pre, code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        background: #f3f4f6;
        border-radius: 4px;
      }
      code { padding: 0.1em 0.35em; font-size: 0.9em; }
      pre { padding: 0.85em 1em; overflow-x: auto; }
      .sheet-section { margin-bottom: 2em; }
      .sheet-section:last-child { margin-bottom: 0; }
      .sheet-title {
        margin: 0 0 0.6em;
        font-size: 1.05em;
        font-weight: 700;
        color: #1e3a8a;
        border-bottom: 2px solid #e5e7eb;
        padding-bottom: 0.35em;
      }
      .table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
      .table-scroll table { width: auto; min-width: 100%; margin: 0; }
      .slide-card {
        border: 1px solid #e5e7eb;
        border-radius: 8px;
        padding: 24px 28px;
        margin-bottom: 20px;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
      }
      .slide-card:last-child { margin-bottom: 0; }
      .slide-header {
        font-size: 0.78em;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: #6b7280;
        margin-bottom: 12px;
        padding-bottom: 6px;
        border-bottom: 1px solid #f3f4f6;
      }
      .slide-images {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        margin-top: 12px;
      }
      .slide-images img {
        max-height: 360px;
        border-radius: 4px;
        border: 1px solid #e5e7eb;
      }
      @media (max-width: 600px) {
        body { padding: 12px 8px; }
        .doc-page { padding: 18px 14px; }
        .slide-card { padding: 16px; }
      }
    </style>
  </head>
  <body>
    <main class="doc-page">${bodyHtml || "<p>(Empty document)</p>"}</main>
  </body>
</html>`;
}

export async function convertDocxToHtml(arrayBuffer: ArrayBuffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.convertToHtml({ arrayBuffer });
  return result.value;
}

export async function convertSpreadsheetToHtml(arrayBuffer: ArrayBuffer): Promise<string> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(arrayBuffer, { type: "array" });

  if (!workbook.SheetNames.length) {
    return "<p>(Empty workbook)</p>";
  }

  return workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const tableHtml = sheet
      ? XLSX.utils.sheet_to_html(sheet, { editable: false })
      : "<p>(Empty sheet)</p>";
    return `<section class="sheet-section">
      <h2 class="sheet-title">${escapeHtmlText(sheetName)}</h2>
      <div class="table-scroll">${tableHtml}</div>
    </section>`;
  }).join("");
}

function arrayBufferToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function convertPptxToHtml(arrayBuffer: ArrayBuffer): Promise<string> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(arrayBuffer);

  const slideEntries = Object.keys(zip.files)
    .map((path) => {
      const match = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(path);
      return match ? { path, num: Number(match[1]) } : null;
    })
    .filter((item): item is { path: string; num: number } => item !== null)
    .sort((a, b) => a.num - b.num);

  if (!slideEntries.length) {
    return "<p>(No slides found in this presentation)</p>";
  }

  const parser = new DOMParser();
  const slidesHtml: string[] = [];

  for (const [index, entry] of slideEntries.entries()) {
    const xmlText = await zip.file(entry.path)?.async("text");
    if (!xmlText) continue;

    const doc = parser.parseFromString(xmlText, "application/xml");
    const paragraphs = Array.from(doc.getElementsByTagNameNS("*", "p"))
      .map((pNode) => {
        const textRuns = Array.from(pNode.getElementsByTagNameNS("*", "t"))
          .map((tNode) => tNode.textContent ?? "")
          .join("");
        return textRuns.trim();
      })
      .filter(Boolean);

    const imageDataUrls: string[] = [];
    const relsPath = entry.path.replace(
      /ppt\/slides\/(slide\d+\.xml)$/i,
      "ppt/slides/_rels/$1.rels",
    );
    const relsXml = await zip.file(relsPath)?.async("text");
    if (relsXml) {
      const relsDoc = parser.parseFromString(relsXml, "application/xml");
      const relationships = Array.from(relsDoc.getElementsByTagName("Relationship"));
      for (const rel of relationships) {
        const type = rel.getAttribute("Type") ?? "";
        const target = rel.getAttribute("Target") ?? "";
        if (!type.endsWith("/image") || !target) continue;
        const normalizedTarget = target.replace(/^(\.\.\/)+/, "ppt/").replace(/^\/+/, "");
        const mediaFile = zip.file(normalizedTarget);
        if (!mediaFile) continue;
        const ext = normalizedTarget.split(".").pop()?.toLowerCase() ?? "";
        const mime = IMAGE_MIME_BY_EXTENSION[ext];
        if (!mime) continue;
        const bytes = await mediaFile.async("uint8array");
        imageDataUrls.push(`data:${mime};base64,${arrayBufferToBase64(bytes)}`);
      }
    }

    const paragraphsHtml = paragraphs.length
      ? paragraphs.map((line) => `<p>${escapeHtmlText(line)}</p>`).join("")
      : "<p><em>(No text on this slide)</em></p>";

    const imagesHtml = imageDataUrls.length
      ? `<div class="slide-images">${imageDataUrls
          .map((src) => `<img src="${src}" alt="Slide ${index + 1} visual" />`)
          .join("")}</div>`
      : "";

    slidesHtml.push(`<section class="slide-card">
      <div class="slide-header">Slide ${index + 1} of ${slideEntries.length}</div>
      ${paragraphsHtml}
      ${imagesHtml}
    </section>`);
  }

  return slidesHtml.join("") || "<p>(Empty presentation)</p>";
}
