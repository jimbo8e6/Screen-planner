// Lays a PDF of A4 portrait pages out two-up: each page is printed twice,
// side by side, on an A4 landscape sheet. Both halves of every sheet are the
// same, so a double-sided print lines up however the printer flips the paper,
// and cutting the sheet in half gives two A5 leaflets.

const A4_LONG = 841.89; // pt
const A4_SHORT = 595.28;
const MARGIN = 4 * 2.8346; // 4mm of white round each leaflet, inside printer margins

export async function twoUpA4(source: ArrayBuffer): Promise<Uint8Array> {
  const { PDFDocument, rgb } = await import('pdf-lib');
  const src = await PDFDocument.load(source);
  const out = await PDFDocument.create();
  const embedded = await out.embedPages(src.getPages());

  const halfW = A4_LONG / 2;
  embedded.forEach((ep, i) => {
    const scale = Math.min((halfW - 2 * MARGIN) / ep.width, (A4_SHORT - 2 * MARGIN) / ep.height);
    const w = ep.width * scale;
    const h = ep.height * scale;
    const y = (A4_SHORT - h) / 2;
    const page = out.addPage([A4_LONG, A4_SHORT]);
    for (const half of [0, 1]) {
      page.drawPage(ep, { x: half * halfW + (halfW - w) / 2, y, width: w, height: h });
    }
    // Cut marks at the top and bottom of the centre line, front side only.
    if (i === 0) {
      const tick = 4 * 2.8346;
      const grey = rgb(0.55, 0.55, 0.55);
      page.drawLine({ start: { x: halfW, y: 0 }, end: { x: halfW, y: tick }, thickness: 0.5, color: grey });
      page.drawLine({ start: { x: halfW, y: A4_SHORT }, end: { x: halfW, y: A4_SHORT - tick }, thickness: 0.5, color: grey });
    }
  });
  out.setTitle(src.getTitle() ?? 'Leaflet');
  return out.save();
}
